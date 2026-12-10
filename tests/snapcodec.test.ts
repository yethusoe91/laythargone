import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot } from '../shared/snapcodec.ts';
import type { Snapshot } from '../shared/protocol.ts';
import { Room, sanitizeSettings } from '../server/room.ts';
import { DEFAULT_KITE } from '../shared/config.ts';

const snap: Snapshot = {
  t: 'snap',
  time: 12.345,
  timeLeft: 98,
  wind: 1.234,
  scores: { blue: 3, red: 2 },
  kites: [
    ['abc12345', 0.5234, 0.8123, 47.36, -2.9871, 1, 0.42, 1, 0, 1, 7, -1],
    ['bot-ABCD-3', -1.1, 1.25, 120, 3.1415, 0, 1, 0, 1, 0, 2, 1],
  ],
  touch: [['abc12345', 'bot-ABCD-3']],
};
const slots = new Map([['abc12345', 0], ['bot-ABCD-3', 3]]);
const ids = new Map([...slots].map(([id, n]) => [n, id]));

describe('binary snapshot', () => {
  it('round-trips within game precision', () => {
    const bytes = encodeSnapshot(snap, (id) => slots.get(id));
    const out = decodeSnapshot(bytes.buffer as ArrayBuffer, (n) => ids.get(n))!;
    expect(out.time).toBeCloseTo(12.345, 3);
    expect(out.timeLeft).toBe(98);
    expect(out.wind).toBeCloseTo(1.234, 3);
    expect(out.scores).toEqual({ blue: 3, red: 2 });
    expect(out.touch).toEqual(snap.touch);
    out.kites.forEach((k, i) => {
      const want = snap.kites[i];
      expect(k[0]).toBe(want[0]);
      for (const j of [1, 2, 4]) expect(k[j]).toBeCloseTo(want[j] as number, 3);
      expect(k[3]).toBeCloseTo(want[3], 1);
      expect(k[6]).toBeCloseTo(want[6], 2);
      expect([k[5], k[7], k[8], k[9], k[10], k[11]]).toEqual([want[5], want[7], want[8], want[9], want[10], want[11]]);
    });
  });

  it('is much smaller than JSON for a 5v5 room', () => {
    const room = new Room('BIN', sanitizeSettings({ teamSize: 5, solo: 'normal' }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE);
    for (let i = 0; i < 40; i++) room.tick(0.05);
    const s = room.snapshot();
    const bin = encodeSnapshot(s, (id) => room.slotOf(id)).byteLength;
    const json = JSON.stringify(s).length;
    expect(s.kites).toHaveLength(10);
    expect(bin).toBeLessThan(json / 3);
  });

  it('skips kites whose player is unknown', () => {
    const bytes = encodeSnapshot(snap, (id) => slots.get(id));
    const out = decodeSnapshot(bytes.buffer as ArrayBuffer, (n) => (n === 0 ? 'abc12345' : undefined))!;
    expect(out.kites.map((k) => k[0])).toEqual(['abc12345']);
    expect(out.touch).toEqual([]);
  });
});

describe('binary snapshot crosswind', () => {
  it('carries crosswind and still reads buffers without it', () => {
    const withCross = encodeSnapshot({ ...snap, cross: -0.0123 }, (id) => slots.get(id));
    expect(decodeSnapshot(withCross.buffer as ArrayBuffer, (n) => ids.get(n))!.cross).toBeCloseTo(-0.0123, 5);
    const old = withCross.slice(0, withCross.byteLength - 2);
    const out = decodeSnapshot(old.buffer as ArrayBuffer, (n) => ids.get(n))!;
    expect(out.cross).toBeUndefined();
    expect(out.kites).toHaveLength(2);
  });
});
