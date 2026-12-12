import type { ClientMsg, ScoreLine, ServerMsg } from '../../shared/protocol.ts';
import { decodeSnapshot } from '../../shared/snapcodec.ts';

type Handler = (msg: ServerMsg) => void;

export class Net {
  private ws: WebSocket | null = null;
  private queue: ClientMsg[] = [];
  private handlers = new Set<Handler>();
  slot: number | null = null;
  onClose: (() => void) | null = null;
  onOpen: (() => void) | null = null;
  lastMessageAt = 0;
  bytesIn = 0;
  private slots = new Map<number, string>();
  private board: ScoreLine[] | null = null;

  connect(): void {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws?bin=1${this.slot ? `&slot=${this.slot}` : ''}`);
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      this.lastMessageAt = performance.now();
      this.onOpen?.();
      for (const m of this.queue.splice(0)) ws.send(JSON.stringify(m));
    };
    ws.onmessage = (e) => {
      this.lastMessageAt = performance.now();
      const msg = this.parse(e.data);
      if (!msg) return;
      for (const h of this.handlers) h(msg);
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.onClose?.();
    };
  }

  private parse(data: unknown): ServerMsg | null {
    if (data instanceof ArrayBuffer) {
      this.bytesIn += data.byteLength;
      const snap = decodeSnapshot(data, (slot) => this.slots.get(slot));
      if (snap && this.board) {
        snap.board = this.board;
        this.board = null;
      }
      return snap;
    }
    const text = String(data);
    this.bytesIn += text.length;
    const msg = JSON.parse(text) as ServerMsg;
    if (msg.t === 'room') this.slots = new Map(msg.room.players.map((p) => [p.slot, p.id]));
    if (msg.t === 'board') {
      this.board = msg.board;
      return null;
    }
    return msg;
  }

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  sendNow(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  drop(): void {
    const ws = this.ws;
    this.queue = [];
    if (!ws) return;
    this.ws = null;
    ws.onclose = null;
    ws.onmessage = null;
    ws.close();
    this.onClose?.();
  }

  send(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    else {
      this.queue.push(msg);
      this.connect();
    }
  }

  on(h: Handler): () => void {
    this.handlers.add(h);
    return () => this.handlers.delete(h);
  }
}
