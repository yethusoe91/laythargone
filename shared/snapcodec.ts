import type { KiteSnap, Snapshot } from './protocol.ts';

const VERSION = 1;
const HEADER = 1 + 4 + 2 + 2 + 2 + 2 + 1;
const PER_KITE = 2 + 2 + 2 + 2 + 2 + 1 + 1 + 2;
const ANGLE = 10000;
const LEN = 10;
const WIND = 1000;
const WEAR = 250;
const CROSS = 1000000;

const FLAG_ALIVE = 1;
const FLAG_PULL = 2;
const FLAG_LETOUT = 4;
const FLAG_HOOKED = 8;
const FLAG_SPIN_LEFT = 16;

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

export function encodeSnapshot(s: Snapshot, slotOf: (id: string) => number | undefined): Uint8Array {
  const kites = s.kites.filter((k) => slotOf(k[0]) !== undefined);
  const touch = s.touch.filter(([a, b]) => slotOf(a) !== undefined && slotOf(b) !== undefined);
  const buf = new ArrayBuffer(HEADER + kites.length * PER_KITE + 1 + touch.length * 4 + 2);
  const v = new DataView(buf);
  let o = 0;
  v.setUint8(o, VERSION);
  v.setFloat32((o += 1), s.time, true);
  v.setUint16((o += 4), clampInt(s.timeLeft, 0, 65535), true);
  v.setUint16((o += 2), clampInt(s.wind * WIND, 0, 65535), true);
  v.setUint16((o += 2), clampInt(s.scores.blue, 0, 65535), true);
  v.setUint16((o += 2), clampInt(s.scores.red, 0, 65535), true);
  v.setUint8((o += 2), kites.length);
  o += 1;
  for (const k of kites) {
    v.setUint16(o, slotOf(k[0])!, true);
    v.setInt16(o + 2, clampInt(k[1] * ANGLE, -32768, 32767), true);
    v.setInt16(o + 4, clampInt(k[2] * ANGLE, -32768, 32767), true);
    v.setUint16(o + 6, clampInt(k[3] * LEN, 0, 65535), true);
    v.setInt16(o + 8, clampInt(k[4] * ANGLE, -32768, 32767), true);
    v.setUint8(o + 10, clampInt(k[6] * WEAR, 0, 255));
    const flags = (k[5] ? FLAG_ALIVE : 0) | (k[7] ? FLAG_PULL : 0) | (k[8] ? FLAG_LETOUT : 0) | (k[9] ? FLAG_HOOKED : 0) | (k[11] < 0 ? FLAG_SPIN_LEFT : 0);
    v.setUint8(o + 11, flags);
    v.setUint16(o + 12, k[10] & 0xffff, true);
    o += PER_KITE;
  }
  v.setUint8(o, touch.length);
  o += 1;
  for (const [a, b] of touch) {
    v.setUint16(o, slotOf(a)!, true);
    v.setUint16(o + 2, slotOf(b)!, true);
    o += 4;
  }
  v.setInt16(o, clampInt((s.cross ?? 0) * CROSS, -32768, 32767), true);
  return new Uint8Array(buf);
}

export function decodeSnapshot(data: ArrayBuffer, idOf: (slot: number) => string | undefined): Snapshot | null {
  const v = new DataView(data);
  if (v.byteLength < HEADER || v.getUint8(0) !== VERSION) return null;
  const snap: Snapshot = {
    t: 'snap',
    time: v.getFloat32(1, true),
    timeLeft: v.getUint16(5, true),
    wind: v.getUint16(7, true) / WIND,
    scores: { blue: v.getUint16(9, true), red: v.getUint16(11, true) },
    kites: [],
    touch: [],
  };
  const count = v.getUint8(13);
  let o = HEADER;
  for (let i = 0; i < count; i++, o += PER_KITE) {
    const id = idOf(v.getUint16(o, true));
    if (id === undefined) continue;
    const flags = v.getUint8(o + 11);
    const kite: KiteSnap = [
      id,
      v.getInt16(o + 2, true) / ANGLE,
      v.getInt16(o + 4, true) / ANGLE,
      v.getUint16(o + 6, true) / LEN,
      v.getInt16(o + 8, true) / ANGLE,
      flags & FLAG_ALIVE ? 1 : 0,
      v.getUint8(o + 10) / WEAR,
      flags & FLAG_PULL ? 1 : 0,
      flags & FLAG_LETOUT ? 1 : 0,
      flags & FLAG_HOOKED ? 1 : 0,
      v.getUint16(o + 12, true),
      flags & FLAG_SPIN_LEFT ? -1 : 1,
    ];
    snap.kites.push(kite);
  }
  const touches = v.getUint8(o);
  o += 1;
  for (let i = 0; i < touches; i++, o += 4) {
    const a = idOf(v.getUint16(o, true));
    const b = idOf(v.getUint16(o + 2, true));
    if (a !== undefined && b !== undefined) snap.touch.push([a, b]);
  }
  if (o + 2 <= v.byteLength) snap.cross = v.getInt16(o, true) / CROSS;
  return snap;
}
