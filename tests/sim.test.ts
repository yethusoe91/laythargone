import { describe, expect, it } from 'vitest';
import { stringStats } from '../shared/config.ts';
import {
  assignTeam,
  kitePosition,
  newKite,
  pointsForStreak,
  resolveContacts,
  heightSide,
  measureSlide,
  SLIDE_FULL,
  segmentDistance,
  stepKite,
  type SimPlayer,
} from '../shared/sim.ts';

const fixed = () => 0.5;

function crossingPair(): [SimPlayer, SimPlayer] {
  const a: SimPlayer = {
    id: 'a', team: 'blue', anchor: { x: -10, y: 1, z: 0 },
    kite: { ...newKite(fixed), phi: 0.45, theta: 0.6, len: 40 }, mult: 1, maxLine: 120,
  };
  const b: SimPlayer = {
    id: 'b', team: 'red', anchor: { x: 10, y: 1, z: 0 },
    kite: { ...newKite(fixed), phi: -0.45, theta: 0.6, len: 40 }, mult: 1, maxLine: 120,
  };
  return [a, b];
}

describe('segmentDistance', () => {
  it('finds zero distance for crossing segments', () => {
    const r = segmentDistance({ x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }, { x: 0, y: 1, z: 0 });
    expect(r.dist).toBeCloseTo(0);
    expect(r.point.x).toBeCloseTo(0);
  });
  it('measures parallel gap', () => {
    const r = segmentDistance({ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 0, y: 2, z: 0 }, { x: 5, y: 2, z: 0 });
    expect(r.dist).toBeCloseTo(2);
  });
  it('clamps to endpoints', () => {
    const r = segmentDistance({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 3, y: 0, z: 0 }, { x: 4, y: 0, z: 0 });
    expect(r.dist).toBeCloseTo(2);
  });
});

describe('kite flight', () => {
  it('pulling with nose up climbs', () => {
    const k = { ...newKite(fixed), theta: 0.4, heading: 0 };
    const before = kitePosition({ x: 0, y: 0, z: 0 }, k).y;
    for (let i = 0; i < 20; i++) stepKite(k, { steer: 0, pull: true, letOut: false }, 0.05, 1, 120);
    expect(kitePosition({ x: 0, y: 0, z: 0 }, k).y).toBeGreaterThan(before);
  });
  it('letting out lengthens line up to the max', () => {
    const k = newKite(fixed);
    for (let i = 0; i < 400; i++) stepKite(k, { steer: 0, pull: false, letOut: true }, 0.05, 1, 60);
    expect(k.len).toBe(60);
  });
  it('dead kites do not move', () => {
    const k = { ...newKite(fixed), alive: false };
    const before = { ...k };
    stepKite(k, { steer: 1, pull: true, letOut: false }, 0.1, 1, 120);
    expect(k).toEqual(before);
  });
});

describe('cutting', () => {
  it('lines actually cross in the fixture', () => {
    const [a, b] = crossingPair();
    const d = segmentDistance(a.anchor, kitePosition(a.anchor, a.kite), b.anchor, kitePosition(b.anchor, b.kite));
    expect(d.dist).toBeLessThan(1.0);
  });

  it('a moving string cuts a still one', () => {
    const [a, b] = crossingPair();
    a.kite.slide = SLIDE_FULL;
    let events: ReturnType<typeof resolveContacts> = [];
    for (let i = 0; i < 400 && events.length === 0; i++) events = resolveContacts([a, b], 0.05, fixed);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ winner: 'a', loser: 'b' });
  });

  it('stronger string wins an even fight', () => {
    const [a, b] = crossingPair();
    a.kite.pulling = b.kite.pulling = true;
    a.mult = stringStats(5).mult;
    b.mult = stringStats(1).mult;
    let events: ReturnType<typeof resolveContacts> = [];
    for (let i = 0; i < 400 && events.length === 0; i++) events = resolveContacts([a, b], 0.05, fixed);
    expect(events[0]?.winner).toBe('a');
  });

  it('the higher kite wins an even fight', () => {
    const [a, b] = crossingPair();
    a.kite.pulling = b.kite.pulling = true;
    a.anchor.y = 3.5;
    expect(kitePosition(a.anchor, a.kite).y).toBeGreaterThan(kitePosition(b.anchor, b.kite).y + 2);
    resolveContacts([a, b], 0.05, fixed);
    expect(b.kite.wear).toBeGreaterThan(a.kite.wear);
  });

  it('pulling or letting out slides the string, holding still does not', () => {
    const run = (input: { steer: number; pull: boolean; letOut: boolean }, len = 40, maxLine = 120) => {
      const k = { ...newKite(fixed), len };
      const anchor = { x: 0, y: 1, z: 0 };
      for (let i = 0; i < 40; i++) {
        stepKite(k, input, 0.05, 1, maxLine);
        measureSlide(k, anchor, 0.05);
      }
      return k.slide;
    };
    const idle = run({ steer: 0, pull: false, letOut: false });
    expect(run({ steer: 0, pull: true, letOut: false })).toBeGreaterThan(idle * 2);
    expect(run({ steer: 0, pull: false, letOut: true })).toBeGreaterThan(idle * 2);
    expect(run({ steer: 0, pull: false, letOut: true }, 120, 120)).toBeLessThan(run({ steer: 0, pull: false, letOut: true }));
  });

  it('height side ignores small gaps', () => {
    expect(heightSide(30, 29)).toBeNull();
    expect(heightSide(30, 20)).toBe('up');
    expect(heightSide(20, 30)).toBe('down');
  });

  it('teammates never cut each other', () => {
    const [a, b] = crossingPair();
    b.team = 'blue';
    a.kite.pulling = true;
    for (let i = 0; i < 200; i++) expect(resolveContacts([a, b], 0.05, fixed)).toHaveLength(0);
    expect(b.kite.wear).toBe(0);
  });

  it('streak bonus grows', () => {
    expect(pointsForStreak(1)).toBe(100);
    expect(pointsForStreak(3)).toBe(140);
  });
});

describe('string trade-off', () => {
  it('stronger string is shorter', () => {
    const weak = stringStats(1);
    const strong = stringStats(5);
    expect(strong.mult).toBeGreaterThan(weak.mult);
    expect(strong.maxLine).toBeLessThan(weak.maxLine);
  });
});

describe('assignTeam', () => {
  it('honours preference when there is room', () => {
    expect(assignTeam({ blue: 2, red: 0 }, 3, 'blue')).toBe('blue');
  });
  it('balances when no preference', () => {
    expect(assignTeam({ blue: 2, red: 1 }, 3)).toBe('red');
    expect(assignTeam({ blue: 1, red: 1 }, 3)).toBe('blue');
  });
  it('falls back to the open team when preferred is full', () => {
    expect(assignTeam({ blue: 3, red: 1 }, 3, 'blue')).toBe('red');
  });
  it('rejects when both teams are full', () => {
    expect(assignTeam({ blue: 2, red: 2 }, 2)).toBeNull();
  });
});

import { nearGain, shouldInitiate } from '../shared/voice.ts';

describe('voice', () => {
  it('nearby volume fades with distance', () => {
    expect(nearGain(5)).toBe(1);
    expect(nearGain(47.5)).toBeCloseTo(0.5);
    expect(nearGain(200)).toBe(0);
  });
  it('exactly one side of a pair starts the call', () => {
    expect(shouldInitiate('a1', 'b2')).not.toBe(shouldInitiate('b2', 'a1'));
  });
});

describe('string hooking', () => {
  it('keeps crossed strings hooked until they pull far apart', async () => {
    const { resolveContacts, newKite, kitePosition, segmentDistance, screenDistance, eyeOf, HOOK_RELEASE_DIST, CONTACT_DIST, VIEW_CONTACT, VIEW_RELEASE, START_LINE } = await import('../shared/sim.ts');
    const mk = (id: string, team: 'blue' | 'red', x: number, phi: number) => ({ id, team, anchor: { x, y: 1, z: 0 }, kite: { ...newKite(() => 0.5, START_LINE), phi }, mult: 1, maxLine: 120 });
    const a = mk('a', 'blue', -4, 0.2);
    const b = mk('b', 'red', 4, -0.2);
    const dist = () => segmentDistance(a.anchor, kitePosition(a.anchor, a.kite), b.anchor, kitePosition(b.anchor, b.kite)).dist;
    const seen = () => {
      const ka = kitePosition(a.anchor, a.kite);
      const kb = kitePosition(b.anchor, b.kite);
      return Math.max(screenDistance(eyeOf(a.anchor, ka), ka, a.anchor, ka, b.anchor, kb), screenDistance(eyeOf(b.anchor, kb), kb, a.anchor, ka, b.anchor, kb));
    };
    const run = (prev: [string, string][] = []) => {
      const out: [string, string][] = [];
      resolveContacts([a, b], 0.05, () => 0.5, out, prev);
      return out;
    };
    const crossed = run();
    expect(crossed).toHaveLength(1);
    const findPhi = (lo: number, hi: number, seenLo: number, seenHi: number) => {
      for (let phi = 0.2; phi > -1; phi -= 0.002) {
        a.kite.phi = phi;
        const near = dist() > lo && dist() < hi;
        const onScreen = seen() > seenLo && seen() < seenHi;
        if ((near && seen() > seenLo) || (onScreen && dist() > lo)) return;
      }
      throw new Error('no phi found');
    };
    findPhi(CONTACT_DIST + 0.2, HOOK_RELEASE_DIST - 0.2, VIEW_CONTACT + 0.005, VIEW_RELEASE - 0.005);
    expect(run()).toHaveLength(0);
    expect(run(crossed)).toHaveLength(1);
    findPhi(HOOK_RELEASE_DIST + 0.5, 99, VIEW_RELEASE + 0.01, 9);
    expect(run(crossed)).toHaveLength(0);
  });
});

describe('client-reported kite state', () => {
  it('accepts a reachable position and clamps a teleport', async () => {
    const { acceptReported, newKite, START_LINE } = await import('../shared/sim.ts');
    const k = { ...newKite(() => 0.5, START_LINE) };
    const near = { phi: k.phi + 0.02, theta: k.theta + 0.01, len: k.len + 0.3, heading: 0.4, pulling: true, letOut: false };
    expect(acceptReported(k, near, 0.05, 120)).toBe(true);
    expect(k.phi).toBeCloseTo(near.phi);
    expect(k.pulling).toBe(true);
    const before = k.phi;
    expect(acceptReported(k, { ...near, phi: 1.1, len: 500 }, 0.05, 120)).toBe(false);
    expect(Math.abs(k.phi - before)).toBeLessThan(0.2);
    expect(k.len).toBeLessThan(near.len + 3);
    expect(acceptReported(k, { ...near, phi: Number.NaN }, 0.05, 120)).toBe(false);
  });
});

describe('on-screen crossing', () => {
  const setup = async (bPhi: number, bTheta: number, bLen: number) => {
    const sim = await import('../shared/sim.ts');
    const a = { id: 'a', team: 'blue' as const, anchor: { x: -5, y: 1.3, z: 0 }, kite: { ...sim.newKite(() => 0.5), phi: 0.35, theta: 0.7, len: 34 }, mult: 1, maxLine: 120 };
    const b = { id: 'b', team: 'red' as const, anchor: { x: 5, y: 1.3, z: 0 }, kite: { ...sim.newKite(() => 0.5), phi: bPhi, theta: bTheta, len: bLen }, mult: 1, maxLine: 120 };
    const ka = sim.kitePosition(a.anchor, a.kite);
    const kb = sim.kitePosition(b.anchor, b.kite);
    const pa = sim.stringPath(sim.handPoint(a.anchor), ka, sim.stringSag(a.kite));
    const pb = sim.stringPath(sim.handPoint(b.anchor), kb, sim.stringSag(b.kite));
    const views = [sim.screenPathDistance(sim.eyeOf(a.anchor, ka), ka, pa, pb), sim.screenPathDistance(sim.eyeOf(b.anchor, kb), kb, pa, pb)];
    const gap = sim.pathDistance(pa, pb).dist;
    const pairs: [string, string][] = [];
    sim.resolveContacts([a, b], 0.05, () => 0.5, pairs);
    return { views, gap, touching: pairs.length === 1, sim };
  };

  it('touches when both players see the strings cross, even if 3D apart', async () => {
    let found = false;
    for (let phi = -0.6; phi < 0.2 && !found; phi += 0.01) {
      for (let len = 30; len < 60 && !found; len += 1) {
        const r = await setup(phi, 0.55, len);
        if (r.gap > r.sim.CONTACT_DIST && r.views.every((v) => v <= r.sim.VIEW_CONTACT)) {
          expect(r.touching).toBe(true);
          found = true;
        }
      }
    }
    expect(found).toBe(true);
  });

  it('does not touch when one player sees a clear gap', async () => {
    let checked = 0;
    for (let phi = -0.8; phi < 0.6; phi += 0.02) {
      for (let theta = 0.2; theta < 1.2; theta += 0.05) {
        const r = await setup(phi, theta, 40);
        if (r.gap > r.sim.CONTACT_DIST && Math.max(...r.views) > r.sim.VIEW_CONTACT) {
          expect(r.touching).toBe(false);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});


describe('kite launch', () => {
  it('launches on a short line that the flyer lets out', async () => {
    const { newKite, stepKite, LAUNCH_LINE, SAFE_LINE } = await import('../shared/sim.ts');
    const k = newKite(() => 0.5);
    expect(k.len).toBe(LAUNCH_LINE);
    for (let i = 0; i < 40; i++) stepKite(k, { steer: 0, pull: false, letOut: true }, 0.05, 1, 120);
    expect(k.len).toBeGreaterThan(SAFE_LINE);
  });

  it('ignores contact while either line is still short', async () => {
    const { resolveContacts, newKite, START_LINE, LAUNCH_LINE } = await import('../shared/sim.ts');
    const mk = (id: string, team: 'blue' | 'red', x: number, phi: number, len: number) => ({ id, team, anchor: { x, y: 1, z: 0 }, kite: { ...newKite(() => 0.5, len), phi }, mult: 1, maxLine: 120 });
    const long = () => [mk('a', 'blue', -4, 0.2, START_LINE), mk('b', 'red', 4, -0.2, START_LINE)];
    const touch: [string, string][] = [];
    resolveContacts(long(), 0.05, () => 0.5, touch);
    expect(touch).toHaveLength(1);
    const short = [mk('a', 'blue', -4, 0.2, START_LINE), mk('b', 'red', 4, -0.2, LAUNCH_LINE)];
    const none: [string, string][] = [];
    for (let i = 0; i < 200; i++) resolveContacts(short, 0.05, () => 0.5, none);
    expect(none).toHaveLength(0);
    expect(short.every((p) => p.kite.alive && p.kite.wear === 0)).toBe(true);
  });
});

describe('crosswind', () => {
  it('pushes sideways only when the wind blows across the view', async () => {
    const { crosswind } = await import('../shared/sim.ts');
    expect(crosswind(270, 0, 1)).toBeGreaterThan(0);
    expect(crosswind(90, 0, 1)).toBeLessThan(0);
    expect(Math.abs(crosswind(180, 0, 1))).toBeLessThan(1e-9);
    expect(Math.abs(crosswind(0, 0, 1))).toBeLessThan(1e-9);
    expect(crosswind(null, 0, 1)).toBe(0);
  });

  it('drifts an idle kite but steering can hold it', async () => {
    const { newKite, stepKite, crosswind, START_LINE } = await import('../shared/sim.ts');
    const cross = crosswind(270, 0, 1.4);
    const idle = { ...newKite(() => 0.5, START_LINE), phi: 0, heading: 0, spinDir: 1 };
    const calm = { ...idle };
    for (let i = 0; i < 200; i++) {
      stepKite(idle, { steer: 0, pull: false, letOut: false }, 0.05, 1.4, 120, cross);
      stepKite(calm, { steer: 0, pull: false, letOut: false }, 0.05, 1.4, 120, 0);
    }
    expect(idle.phi - calm.phi).toBeGreaterThan(0.08);
    expect(idle.phi - calm.phi).toBeLessThan(0.5);
  });
});

describe('wind feel', () => {
  it('keeps strong and weak wind within a playable band', async () => {
    const { windFeel, windDifficulty } = await import('../shared/sim.ts');
    expect(windFeel(32 / 18)).toBeLessThanOrEqual(1.3);
    expect(windFeel(9 / 18)).toBeGreaterThanOrEqual(0.75);
    expect(windFeel(1)).toBeCloseTo(1, 5);
    expect(windDifficulty(8, 0)).toBe('easy');
    expect(windDifficulty(18, 0.5)).toBe('medium');
    expect(windDifficulty(28, 0.9)).toBe('hard');
  });
});

describe('string above ground', () => {
  it('never sags below the ground', async () => {
    const { stringPath, GROUND_CLEAR } = await import('../shared/sim.ts');
    const path = stringPath({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 2, z: -100 }, 0.08);
    expect(Math.min(...path.map((p) => p.y))).toBeGreaterThanOrEqual(GROUND_CLEAR);
  });
});
