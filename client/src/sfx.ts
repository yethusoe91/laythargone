let ctx: AudioContext | null = null;
let scrape: { stop: (at: number) => void; level: (x: number, at: number) => void } | null = null;
const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function audio(): AudioContext | null {
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

function noise(c: BaseAudioContext): AudioBuffer {
  let buf = noiseCache.get(c);
  if (buf) return buf;
  buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = buf.getChannelData(0);
  let grit = 0;
  for (let i = 0; i < d.length; i++) {
    if (Math.random() < 0.004) grit = 1;
    grit *= 0.97;
    d[i] = (Math.random() * 2 - 1) * (0.55 + grit * 0.45);
  }
  noiseCache.set(c, buf);
  return buf;
}

export function buildScrape(c: BaseAudioContext, dest: AudioNode, t0: number): { stop: (at: number) => void; level: (x: number, at: number) => void } {
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 2600;
  band.Q.value = 0.9;
  const air = c.createBiquadFilter();
  air.type = 'highpass';
  air.frequency.value = 900;
  const flutter = c.createGain();
  flutter.gain.value = 0.55;
  const lfo = c.createOscillator();
  lfo.type = 'triangle';
  lfo.frequency.value = 17;
  const lfoDepth = c.createGain();
  lfoDepth.gain.value = 0.45;
  lfo.connect(lfoDepth).connect(flutter.gain);
  const sweep = c.createOscillator();
  sweep.frequency.value = 0.9;
  const sweepDepth = c.createGain();
  sweepDepth.gain.value = 700;
  sweep.connect(sweepDepth).connect(band.frequency);
  const out = c.createGain();
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(0.16, t0 + 0.04);
  src.connect(band).connect(air).connect(flutter).connect(out).connect(dest);
  src.start(t0);
  lfo.start(t0);
  sweep.start(t0);
  return {
    level(x: number, at: number) {
      out.gain.setTargetAtTime(0.16 + 0.18 * x, at, 0.1);
      band.Q.setTargetAtTime(0.9 + 2 * x, at, 0.1);
      lfo.frequency.setTargetAtTime(17 + 26 * x, at, 0.1);
      sweep.frequency.setTargetAtTime(0.9 + 3 * x, at, 0.1);
    },
    stop(at: number) {
      out.gain.cancelScheduledValues(at);
      out.gain.setTargetAtTime(0, at, 0.05);
      for (const n of [src, lfo, sweep]) n.stop(at + 0.4);
    },
  };
}

export function playSnap(c: BaseAudioContext, dest: AudioNode, t0: number): void {
  const crack = c.createBufferSource();
  crack.buffer = noise(c);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1800;
  const cg = c.createGain();
  cg.gain.setValueAtTime(0.5, t0);
  cg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.07);
  crack.connect(hp).connect(cg).connect(dest);
  crack.start(t0, Math.random());
  crack.stop(t0 + 0.08);

  const twang = c.createOscillator();
  twang.type = 'sawtooth';
  twang.frequency.setValueAtTime(820, t0);
  twang.frequency.exponentialRampToValueAtTime(140, t0 + 0.35);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(3000, t0);
  lp.frequency.exponentialRampToValueAtTime(400, t0 + 0.35);
  const tg = c.createGain();
  tg.gain.setValueAtTime(0.0001, t0);
  tg.gain.exponentialRampToValueAtTime(0.14, t0 + 0.01);
  tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4);
  twang.connect(lp).connect(tg).connect(dest);
  twang.start(t0);
  twang.stop(t0 + 0.45);
}

export function playChime(c: BaseAudioContext, dest: AudioNode, t0: number, win: boolean): void {
  const notes = win ? [523, 659, 784] : [392, 311];
  notes.forEach((f, i) => {
    const osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = f;
    const g = c.createGain();
    const t = t0 + i * 0.11;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.08, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 0.4);
  });
}

let soundOn = localStorage.getItem('sound') !== 'off';

export function isSoundOn(): boolean {
  return soundOn;
}

export function setSound(on: boolean): void {
  soundOn = on;
  localStorage.setItem('sound', on ? 'on' : 'off');
  if (!on) setScrape(false);
}

export function unlockSfx(): void {
  audio();
}

export function setScrape(on: boolean): void {
  const a = audio();
  if (!a) return;
  if (on && !soundOn) return;
  if (on && !scrape) scrape = buildScrape(a, a.destination, a.currentTime);
  else if (!on && scrape) {
    scrape.stop(a.currentTime);
    scrape = null;
  }
}

export function setScrapeLevel(x: number): void {
  if (scrape && ctx) scrape.level(Math.min(1, Math.max(0, x)), ctx.currentTime);
}

export function chime(win: boolean): void {
  const a = audio();
  if (!a || !soundOn) return;
  playSnap(a, a.destination, a.currentTime);
  playChime(a, a.destination, a.currentTime + 0.18, win);
}

export function snap(): void {
  const a = audio();
  if (!a || !soundOn) return;
  const g = a.createGain();
  g.gain.value = 0.45;
  g.connect(a.destination);
  playSnap(a, g, a.currentTime);
}
