let ctx: AudioContext | null = null;
let scrape: { osc: OscillatorNode; lfo: OscillatorNode; gain: GainNode } | null = null;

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

export function unlockSfx(): void {
  audio();
}

export function setScrape(on: boolean): void {
  const a = audio();
  if (!a) return;
  if (on && !scrape) {
    const osc = a.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 190;
    const lfo = a.createOscillator();
    lfo.frequency.value = 22;
    const lfoGain = a.createGain();
    lfoGain.gain.value = 60;
    lfo.connect(lfoGain).connect(osc.frequency);
    const gain = a.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.07, a.currentTime, 0.03);
    osc.connect(gain).connect(a.destination);
    osc.start();
    lfo.start();
    scrape = { osc, lfo, gain };
  } else if (!on && scrape) {
    const s = scrape;
    scrape = null;
    s.gain.gain.setTargetAtTime(0, a.currentTime, 0.04);
    s.osc.stop(a.currentTime + 0.3);
    s.lfo.stop(a.currentTime + 0.3);
  }
}

export function chime(win: boolean): void {
  const a = audio();
  if (!a) return;
  const notes = win ? [523, 659, 784] : [392, 311];
  notes.forEach((f, i) => {
    const osc = a.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = f;
    const g = a.createGain();
    const t0 = a.currentTime + i * 0.11;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.12, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
    osc.connect(g).connect(a.destination);
    osc.start(t0);
    osc.stop(t0 + 0.4);
  });
}
