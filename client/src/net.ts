import type { ClientMsg, ServerMsg } from '../../shared/protocol.ts';

type Handler = (msg: ServerMsg) => void;

export class Net {
  private ws: WebSocket | null = null;
  private queue: ClientMsg[] = [];
  private handlers = new Set<Handler>();
  onClose: (() => void) | null = null;
  onOpen: (() => void) | null = null;
  lastMessageAt = 0;

  connect(): void {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.lastMessageAt = performance.now();
      this.onOpen?.();
      for (const m of this.queue.splice(0)) ws.send(JSON.stringify(m));
    };
    ws.onmessage = (e) => {
      this.lastMessageAt = performance.now();
      const msg = JSON.parse(e.data) as ServerMsg;
      for (const h of this.handlers) h(msg);
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.onClose?.();
    };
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
