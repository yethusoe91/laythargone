import type { Team } from '../../shared/config.ts';
import type { ServerMsg, VoiceChannel } from '../../shared/protocol.ts';
import type { Vec3 } from '../../shared/sim.ts';
import { nearGain, shouldInitiate } from '../../shared/voice.ts';
import type { Net } from './net.ts';

interface Peer {
  pc: RTCPeerConnection;
  sender: RTCRtpSender | null;
  gain: GainNode | null;
  audio: HTMLAudioElement;
  pendingIce: RTCIceCandidateInit[];
  talking: boolean;
  channel: VoiceChannel;
}

interface Signal {
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

const FALLBACK_ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const ICE_WAIT_MS = 2500;

export type VoiceStatus = 'off' | 'starting' | 'on' | 'blocked' | 'unsupported';

export interface VoiceHooks {
  me: () => string;
  teamOf: (id: string) => Team | undefined;
  positionOf: (id: string) => Vec3 | null;
  onChange: () => void;
}

export class Voice {
  status: VoiceStatus;
  talking = false;
  openMic = localStorage.getItem('openMic') === '1';
  muted = localStorage.getItem('voiceMuted') === '1';
  micBlocked = false;
  channel: VoiceChannel = 'team';
  private inMatch = false;
  readonly speaking = new Set<string>();
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private peers = new Map<string, Peer>();
  private iceServers: RTCIceServer[] = FALLBACK_ICE;
  private iceReady: (() => void) | null = null;

  constructor(private net: Net, private hooks: VoiceHooks) {
    this.status = Voice.supported() ? 'off' : 'unsupported';
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.wake();
    });
  }

  static supported(): boolean {
    return window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && 'RTCPeerConnection' in window;
  }

  get hasMic(): boolean {
    return !!this.stream;
  }

  async enable(): Promise<void> {
    if (this.status === 'starting' || this.status === 'unsupported' || this.stream) return;
    const listening = this.status === 'on';
    if (!listening) {
      this.status = 'starting';
      this.hooks.onChange();
    }
    const stream = await navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .catch(() => null);
    if (!stream) {
      this.micBlocked = true;
      if (!listening) this.status = 'blocked';
      this.hooks.onChange();
      return;
    }
    this.micBlocked = false;
    if (this.status !== 'on' && this.status !== 'starting') {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    this.keepAwake();
    if (listening) {
      this.applySenders();
      if (this.openMic) this.setTalking(true);
      this.hooks.onChange();
      return;
    }
    await this.connect();
  }

  async listen(): Promise<void> {
    if (this.status !== 'off' && this.status !== 'blocked') return;
    this.status = 'starting';
    this.hooks.onChange();
    await this.connect();
  }

  setMuted(on: boolean): void {
    this.muted = on;
    localStorage.setItem('voiceMuted', on ? '1' : '0');
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.05);
    if (!on) void this.ctx?.resume().catch(() => undefined);
    this.hooks.onChange();
  }

  private async connect(): Promise<void> {
    this.ctx = new AudioContext();
    this.out = this.ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 1;
    this.out.connect(this.ctx.destination);
    this.ctx.onstatechange = () => this.keepAwake();
    this.keepAwake();
    await new Promise<void>((done) => {
      const timer = setTimeout(done, ICE_WAIT_MS);
      this.iceReady = () => {
        clearTimeout(timer);
        done();
      };
      this.net.send({ t: 'ice' });
    });
    this.iceReady = null;
    if (this.status !== 'starting') return;
    this.status = 'on';
    this.net.send({ t: 'voice', on: true });
    this.hooks.onChange();
    if (this.openMic && this.stream) this.setTalking(true);
  }

  private readonly wake = () => {
    if (!this.ctx || this.ctx.state === 'running' || this.ctx.state === 'closed') return;
    void this.ctx.resume().catch(() => undefined);
    for (const peer of this.peers.values()) if (peer.audio.paused && peer.audio.srcObject) void peer.audio.play().catch(() => undefined);
  };

  private keepAwake(): void {
    const asleep = !!this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed';
    for (const type of ['pointerdown', 'touchend', 'keydown'] as const) {
      if (asleep) addEventListener(type, this.wake, { capture: true, passive: true });
      else removeEventListener(type, this.wake, { capture: true });
    }
    if (asleep) void this.ctx!.resume().catch(() => undefined);
  }

  disable(): void {
    if (this.status === 'on') this.net.send({ t: 'voice', on: false });
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.ctx) this.ctx.onstatechange = null;
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.keepAwake();
    this.out = null;
    this.talking = false;
    this.speaking.clear();
    if (this.status !== 'unsupported') this.status = 'off';
    this.hooks.onChange();
  }

  setOpenMic(on: boolean): void {
    if (on && !this.stream) {
      this.openMic = true;
      localStorage.setItem('openMic', '1');
      void this.enable();
      this.hooks.onChange();
      return;
    }
    this.openMic = on;
    localStorage.setItem('openMic', on ? '1' : '0');
    if (on) this.setTalking(true);
    else this.setTalking(false);
    this.hooks.onChange();
  }

  setTalking(on: boolean): void {
    if (!on && this.openMic) return;
    if (on && this.status === 'on' && !this.stream) {
      void this.enable();
      return;
    }
    if (this.status !== 'on' || on === this.talking) return;
    this.talking = on;
    this.applySenders();
    this.net.send({ t: 'talk', on, channel: this.channel });
    this.hooks.onChange();
  }

  setChannel(channel: VoiceChannel): void {
    if (channel === this.channel) return;
    this.channel = channel;
    if (this.talking) {
      this.applySenders();
      this.net.send({ t: 'talk', on: true, channel });
    }
    this.hooks.onChange();
  }

  refreshTeams(): void {
    if (this.talking) this.applySenders();
  }

  handle(msg: ServerMsg): void {
    if (msg.t === 'ice') {
      this.iceServers = msg.servers;
      this.iceReady?.();
      return;
    }
    if (this.status !== 'on') return;
    switch (msg.t) {
      case 'voice-peers':
        for (const id of msg.ids) if (shouldInitiate(this.hooks.me(), id)) void this.call(id);
        break;
      case 'voice-join':
        if (shouldInitiate(this.hooks.me(), msg.id)) void this.call(msg.id);
        break;
      case 'voice-leave':
        this.closePeer(msg.id);
        this.speaking.delete(msg.id);
        this.hooks.onChange();
        break;
      case 'rtc':
        void this.onSignal(msg.from, msg.data as Signal);
        break;
      case 'talk': {
        const peer = this.peers.get(msg.id);
        if (peer) {
          peer.talking = msg.on;
          peer.channel = msg.channel;
        }
        if (msg.on) this.speaking.add(msg.id);
        else this.speaking.delete(msg.id);
        this.hooks.onChange();
        break;
      }
    }
  }

  get teamless(): boolean {
    const mine = this.hooks.teamOf(this.hooks.me());
    return ![...this.peers.keys()].some((id) => this.hooks.teamOf(id) === mine);
  }

  updateGains(inMatch: boolean): void {
    if (inMatch !== this.inMatch) {
      this.inMatch = inMatch;
      if (this.talking) this.applySenders();
    }
    if (!this.ctx) return;
    const me = this.hooks.me();
    const myPos = this.hooks.positionOf(me);
    for (const [id, peer] of this.peers) {
      if (!peer.gain) continue;
      let target = 1;
      if (inMatch && peer.channel === 'near' && myPos) {
        const p = this.hooks.positionOf(id);
        target = p ? nearGain(Math.hypot(p.x - myPos.x, p.y - myPos.y, p.z - myPos.z)) : 0;
      }
      peer.gain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.15);
    }
  }

  private allowed(id: string): boolean {
    if (!this.inMatch || this.channel === 'near' || this.teamless) return true;
    return this.hooks.teamOf(id) === this.hooks.teamOf(this.hooks.me());
  }

  private applySenders(): void {
    const track = this.stream?.getAudioTracks()[0] ?? null;
    for (const [id, peer] of this.peers) {
      void peer.sender?.replaceTrack(this.talking && this.allowed(id) ? track : null).catch(() => undefined);
    }
  }

  private makePeer(id: string): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audio = new Audio();
    audio.muted = true;
    const peer: Peer = { pc, sender: null, gain: null, audio, pendingIce: [], talking: false, channel: 'team' };
    pc.onicecandidate = (e) => {
      if (e.candidate) this.net.send({ t: 'rtc', to: id, data: { candidate: e.candidate.toJSON() } });
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      audio.srcObject = stream;
      void audio.play().catch(() => undefined);
      if (this.ctx && !peer.gain) {
        const source = this.ctx.createMediaStreamSource(stream);
        peer.gain = this.ctx.createGain();
        source.connect(peer.gain).connect(this.out ?? this.ctx.destination);
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.closePeer(id);
    };
    this.peers.set(id, peer);
    this.peersChanged();
    return peer;
  }

  private attachTrack(id: string, peer: Peer): void {
    const track = this.stream?.getAudioTracks()[0] ?? null;
    let transceiver = peer.pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio');
    if (transceiver) transceiver.direction = 'sendrecv';
    else transceiver = peer.pc.addTransceiver('audio', { direction: 'sendrecv' });
    peer.sender = transceiver.sender;
    void peer.sender.replaceTrack(this.talking && this.allowed(id) ? track : null).catch(() => undefined);
  }

  private async call(id: string): Promise<void> {
    if (this.peers.has(id)) return;
    const peer = this.makePeer(id);
    this.attachTrack(id, peer);
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(offer);
    this.net.send({ t: 'rtc', to: id, data: { sdp: peer.pc.localDescription!.toJSON() } });
  }

  private async onSignal(from: string, data: Signal): Promise<void> {
    if (data.sdp?.type === 'offer') {
      if (this.peers.has(from)) this.closePeer(from);
      const peer = this.makePeer(from);
      await peer.pc.setRemoteDescription(data.sdp);
      this.attachTrack(from, peer);
      const answer = await peer.pc.createAnswer();
      await peer.pc.setLocalDescription(answer);
      this.net.send({ t: 'rtc', to: from, data: { sdp: peer.pc.localDescription!.toJSON() } });
      await this.flushIce(peer);
      return;
    }
    const peer = this.peers.get(from);
    if (!peer) return;
    if (data.sdp?.type === 'answer') {
      await peer.pc.setRemoteDescription(data.sdp);
      await this.flushIce(peer);
    } else if (data.candidate) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => undefined);
      else peer.pendingIce.push(data.candidate);
    }
  }

  private async flushIce(peer: Peer): Promise<void> {
    for (const c of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(c).catch(() => undefined);
  }

  private closePeer(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.pc.close();
    peer.gain?.disconnect();
    peer.audio.srcObject = null;
    this.peers.delete(id);
    this.peersChanged();
  }

  private peersChanged(): void {
    if (this.talking) this.applySenders();
    this.hooks.onChange();
  }
}
