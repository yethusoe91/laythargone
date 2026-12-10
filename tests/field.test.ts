import { describe, expect, it } from 'vitest';
import { crosswind, fieldFacing, MAX_LEFTOVER, MAX_TURN } from '../shared/sim.ts';

const offset = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

describe('fieldFacing', () => {
  it('faces downwind when the wind is close to the landmark direction', () => {
    expect(fieldFacing(90, 250)).toBe(70);
    expect(crosswind(250, fieldFacing(90, 250), 1)).toBeCloseTo(0);
  });

  it('turns at most MAX_TURN while the landmark can stay in view', () => {
    expect(fieldFacing(0, 180 + 60)).toBe(MAX_TURN);
    expect(fieldFacing(0, 180 - 60)).toBe(360 - MAX_TURN);
    expect(fieldFacing(350, 180 + 350 + 70)).toBe((350 + MAX_TURN) % 360);
  });

  it('faces fully downwind when the wind comes from the front', () => {
    for (const from of [0, 10, 350, 60, 300]) {
      expect(offset(fieldFacing(0, from), from + 180)).toBeCloseTo(0);
      expect(crosswind(from, fieldFacing(0, from), 1)).toBeCloseTo(0);
    }
  });

  it('never leaves more than MAX_LEFTOVER of sideways wind', () => {
    for (let from = 0; from < 360; from += 5) {
      const facing = fieldFacing(37, from);
      expect(Math.abs(offset(facing, from + 180))).toBeLessThanOrEqual(MAX_LEFTOVER + 1e-9);
    }
  });

  it('keeps the landmark facing without weather', () => {
    expect(fieldFacing(123, null)).toBe(123);
    expect(fieldFacing(123, undefined)).toBe(123);
  });
});
