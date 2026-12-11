import type { Team } from './config.ts';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface KiteState {
  phi: number;
  theta: number;
  len: number;
  heading: number;
  spinDir: number;
  alive: boolean;
  respawnAt: number;
  wear: number;
  pulling: boolean;
  lettingOut: boolean;
  lastAttacker: string | null;
  hooked: boolean;
  slide: number;
  mark: Vec3 | null;
  markLen: number;
}

export interface PlayerInput {
  steer: number;
  pull: boolean;
  letOut: boolean;
}

export interface SimPlayer {
  id: string;
  team: Team;
  anchor: Vec3;
  kite: KiteState;
  mult: number;
  maxLine: number;
  bot?: boolean;
}

export interface CutEvent {
  winner: string;
  loser: string;
  at: Vec3;
}

export const MIN_LINE = 12;
export const START_LINE = 34;
export const LAUNCH_LINE = MIN_LINE;
export const SAFE_LINE = 20;
export const GROUND_CLEAR = 0.3;
export const CRASH_ANGLE = 0.12;
export const CRASH_SECONDS = 4;
export const CROSS_DRIFT = 0.018;

export function windFeel(wind: number): number {
  return clamp(1 + (0.35 * (wind * 18 - 18)) / 14, 0.75, 1.3);
}

export const MAX_TURN = 45;
export const MAX_LEFTOVER = 30;

export function fieldFacing(baseFacing: number, windFromDeg: number | null | undefined): number {
  if (windFromDeg === null || windFromDeg === undefined || !Number.isFinite(windFromDeg)) return baseFacing;
  const off = ((((windFromDeg + 180 - baseFacing) % 360) + 540) % 360) - 180;
  const turn = Math.abs(off) <= MAX_TURN + MAX_LEFTOVER ? clamp(off, -MAX_TURN, MAX_TURN) : off;
  return (((baseFacing + turn) % 360) + 360) % 360;
}

export function crosswind(windFromDeg: number | null | undefined, facingDeg: number, wind: number): number {
  if (windFromDeg === null || windFromDeg === undefined || !Number.isFinite(windFromDeg)) return 0;
  const rel = ((windFromDeg + 180 - facingDeg) * Math.PI) / 180;
  return CROSS_DRIFT * Math.sin(rel) * windFeel(wind);
}

export type Difficulty = 'easy' | 'medium' | 'hard';

export function windDifficulty(kmh: number, crossShare: number): Difficulty {
  const score = kmh / 10 + Math.abs(crossShare) * 0.8;
  return score < 1.5 ? 'easy' : score < 2.4 ? 'medium' : 'hard';
}
export const CONTACT_DIST = 1.0;
export const HOOK_RELEASE_DIST = 2;
export const VIEW_CONTACT = 0.012;
export const VIEW_RELEASE = 0.03;
export const CAM_BACK = 4.6;
export const STRING_SEGMENTS = 8;
const SAG_PULL = 0.03;
const SAG_IDLE = 0.065;
const SAG_LETOUT = 0.11;
const BOW_BASE = 0.006;
const BOW_MAX = 0.035;
export const CAM_UP = 1.25;
export const RESPAWN_SECONDS = 4;

const TURN_RATE = 2.6;
const SPIN_RATE = 1.7;
const PULL_SPEED = 15;
const IDLE_SPEED = 3;
const LETOUT_RATE = 10;
const REEL_RATE = 3.2;
const SAG_RATE = 0.045;
const WEAR_RATE = 0.4;
const WEAR_DECAY = 0.2;
const HOOK_DRAG = 0.3;
const PHI_LIMIT = 1.2;
const THETA_MIN = 0.07;
const THETA_MAX = 1.35;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface ReportedKite {
  phi: number;
  theta: number;
  len: number;
  heading: number;
  pulling: boolean;
  letOut: boolean;
}

export function acceptReported(k: KiteState, r: ReportedKite, elapsed: number, maxLine: number): boolean {
  const nums = [r.phi, r.theta, r.len, r.heading];
  if (!k.alive || nums.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return false;
  const span = clamp(elapsed, 0.02, 1) + 0.1;
  const maxAngle = (PULL_SPEED * 1.25 * span) / Math.max(MIN_LINE, Math.min(k.len, r.len)) + 0.02;
  const dPhi = r.phi - k.phi;
  const dTheta = r.theta - k.theta;
  const d = Math.hypot(dPhi, dTheta);
  const f = d > maxAngle ? maxAngle / d : 1;
  k.phi = clamp(k.phi + dPhi * f, -PHI_LIMIT, PHI_LIMIT);
  k.theta = clamp(k.theta + dTheta * f, THETA_MIN, THETA_MAX);
  const maxLen = Math.max(LETOUT_RATE, REEL_RATE) * 1.25 * span + 0.5;
  k.len = clamp(k.len + clamp(r.len - k.len, -maxLen, maxLen), MIN_LINE, maxLine);
  k.heading = wrapAngle(r.heading);
  k.pulling = !!r.pulling;
  k.lettingOut = !!r.letOut && !r.pulling;
  return f === 1;
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function newKite(rng: () => number = Math.random, len = LAUNCH_LINE): KiteState {
  return {
    phi: (rng() - 0.5) * 0.3,
    theta: 0.7 + rng() * 0.15,
    len,
    heading: 0,
    spinDir: rng() < 0.5 ? -1 : 1,
    alive: true,
    respawnAt: 0,
    wear: 0,
    pulling: false,
    lettingOut: false,
    lastAttacker: null,
    hooked: false,
    slide: 0,
    mark: null,
    markLen: len,
  };
}

export function kitePosition(anchor: Vec3, k: Pick<KiteState, 'phi' | 'theta' | 'len'>): Vec3 {
  const ct = Math.cos(k.theta);
  return {
    x: anchor.x + k.len * Math.sin(k.phi) * ct,
    y: anchor.y + k.len * Math.sin(k.theta),
    z: anchor.z - k.len * Math.cos(k.phi) * ct,
  };
}

export function stepKite(k: KiteState, input: PlayerInput, dt: number, wind: number, maxLine: number, cross = 0): void {
  if (!k.alive) return;
  const steer = clamp(input.steer || 0, -1, 1);
  const pull = !!input.pull;
  const letOut = !!input.letOut && !pull;

  if (steer !== 0) {
    const toward = wrapAngle((steer * Math.PI) / 2 - k.heading);
    k.heading += Math.sign(toward) * Math.min(Math.abs(toward), TURN_RATE * dt);
    k.spinDir = Math.sign(steer);
  } else if (pull) {
    const toward = wrapAngle(-k.heading);
    k.heading += Math.sign(toward) * Math.min(Math.abs(toward), TURN_RATE * 0.5 * dt);
  }

  const feel = windFeel(wind);
  let speed: number;
  if (pull) {
    speed = PULL_SPEED * (0.6 + 0.4 * feel);
    k.len = Math.max(MIN_LINE, k.len - REEL_RATE * dt);
  } else {
    if (steer === 0) k.heading += k.spinDir * SPIN_RATE * dt;
    speed = IDLE_SPEED;
    k.theta -= (SAG_RATE * dt) / feel;
  }
  if (letOut) {
    k.len = Math.min(maxLine, k.len + LETOUT_RATE * dt);
    speed *= 0.6;
    k.theta -= SAG_RATE * 0.5 * dt;
  }

  if (k.hooked) speed *= HOOK_DRAG;
  const ang = (speed * dt) / k.len;
  k.phi += Math.sin(k.heading) * ang;
  k.theta += Math.cos(k.heading) * ang;
  k.phi -= k.phi * 0.04 * dt;
  k.phi += cross * dt * (pull ? 0.5 : 1);

  k.phi = clamp(k.phi, -PHI_LIMIT, PHI_LIMIT);
  k.theta = clamp(k.theta, THETA_MIN, THETA_MAX);
  k.heading = wrapAngle(k.heading);
  k.pulling = pull;
  k.lettingOut = letOut;
}

export function segmentDistance(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): { dist: number; point: Vec3 } {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s: number;
  let t: number;
  if (a <= 1e-9 && e <= 1e-9) {
    s = t = 0;
  } else if (a <= 1e-9) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = dot(d1, r);
    if (e <= 1e-9) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }
  const c1 = add(p1, scale(d1, s));
  const c2 = add(p2, scale(d2, t));
  return { dist: length(sub(c1, c2)), point: scale(add(c1, c2), 0.5) };
}

export const SLIDE_FULL = 5;
const SLIDE_SMOOTH = 6;

export function measureSlide(k: KiteState, anchor: Vec3, dt: number): void {
  const pos = kitePosition(anchor, k);
  if (k.mark && dt > 0) {
    const reel = Math.abs(k.len - k.markLen) / dt;
    const sweep = Math.hypot(pos.x - k.mark.x, pos.y - k.mark.y, pos.z - k.mark.z) / dt;
    const v = reel + sweep * 0.25;
    k.slide += (v - k.slide) * Math.min(1, dt * SLIDE_SMOOTH);
  }
  k.mark = pos;
  k.markLen = k.len;
}

export function attackPower(k: KiteState): number {
  return 0.3 + 0.8 * clamp(k.slide / SLIDE_FULL, 0, 1);
}

export const HEIGHT_EDGE = 1.15;
export const HEIGHT_DEADBAND = 2;

export function heightSide(myY: number, otherY: number): 'up' | 'down' | null {
  if (myY > otherY + HEIGHT_DEADBAND) return 'up';
  if (otherY > myY + HEIGHT_DEADBAND) return 'down';
  return null;
}

export function resolveContacts(
  players: SimPlayer[],
  dt: number,
  rng: () => number = Math.random,
  pairs: [string, string][] = [],
  hooked: [string, string][] = [],
  bow = 0,
): CutEvent[] {
  const wasHooked = new Set(hooked.map(([x, y]) => (x < y ? `${x}|${y}` : `${y}|${x}`)));
  const touching = new Set<string>();
  const contactPoint = new Map<string, Vec3>();
  const alive = players.filter((p) => p.kite.alive);
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = alive[i];
      const b = alive[j];
      if (a.team === b.team) continue;
      if (a.kite.len < SAFE_LINE || b.kite.len < SAFE_LINE) continue;
      const ka = kitePosition(a.anchor, a.kite);
      const kb = kitePosition(b.anchor, b.kite);
      const pa = stringPath(handPoint(a.anchor), ka, stringSag(a.kite), STRING_SEGMENTS, bow);
      const pb = stringPath(handPoint(b.anchor), kb, stringSag(b.kite), STRING_SEGMENTS, bow);
      const hit = pathDistance(pa, pb);
      const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      const held = wasHooked.has(key);
      const near = hit.dist <= (held ? HOOK_RELEASE_DIST : CONTACT_DIST);
      if (!near && !crossesOnScreen(a, ka, b, kb, pa, pb, held ? VIEW_RELEASE : VIEW_CONTACT)) continue;
      const side = heightSide(ka.y, kb.y);
      const atkA = attackPower(a.kite) * (0.85 + 0.3 * rng()) * (side === 'up' ? HEIGHT_EDGE : 1);
      const atkB = attackPower(b.kite) * (0.85 + 0.3 * rng()) * (side === 'down' ? HEIGHT_EDGE : 1);
      a.kite.wear += (dt * WEAR_RATE * atkB) / a.mult;
      b.kite.wear += (dt * WEAR_RATE * atkA) / b.mult;
      a.kite.lastAttacker = b.id;
      b.kite.lastAttacker = a.id;
      pairs.push([a.id, b.id]);
      touching.add(a.id);
      touching.add(b.id);
      contactPoint.set(a.id, hit.point);
      contactPoint.set(b.id, hit.point);
    }
  }
  for (const p of alive) {
    p.kite.hooked = touching.has(p.id);
    if (!touching.has(p.id)) p.kite.wear = Math.max(0, p.kite.wear - WEAR_DECAY * dt);
  }

  const events: CutEvent[] = [];
  const cutIds = new Set<string>();
  const candidates = alive.filter((p) => p.kite.wear >= 1).sort((x, y) => y.kite.wear - x.kite.wear);
  for (const p of candidates) {
    const winner = p.kite.lastAttacker;
    if (!winner || cutIds.has(winner)) continue;
    cutIds.add(p.id);
    events.push({ winner, loser: p.id, at: contactPoint.get(p.id) ?? kitePosition(p.anchor, p.kite) });
  }
  return events;
}

export function eyeOf(anchor: Vec3, kite: Vec3): Vec3 {
  let fx = kite.x - anchor.x;
  let fz = kite.z - anchor.z;
  const n = Math.hypot(fx, fz);
  if (n < 1) {
    fx = 0;
    fz = -1;
  } else {
    fx /= n;
    fz /= n;
  }
  return { x: anchor.x - fx * CAM_BACK, y: anchor.y + CAM_UP, z: anchor.z - fz * CAM_BACK };
}

export function handPoint(anchor: Vec3): Vec3 {
  return { x: anchor.x, y: anchor.y + 0.25, z: anchor.z - 0.35 };
}

export function stringBow(cross: number): number {
  return clamp(BOW_BASE * Math.sign(cross || 1) + cross * 1.2, -BOW_MAX, BOW_MAX);
}

export function stringSag(k: Pick<KiteState, 'pulling' | 'lettingOut'>): number {
  if (k.pulling) return SAG_PULL;
  return k.lettingOut ? SAG_LETOUT : SAG_IDLE;
}

export function stringPath(from: Vec3, to: Vec3, sag: number, segments = STRING_SEGMENTS, bow = 0): Vec3[] {
  const len = length(sub(to, from));
  const flat = Math.hypot(to.x - from.x, to.z - from.z) || 1;
  const rx = -(to.z - from.z) / flat;
  const rz = (to.x - from.x) / flat;
  const out: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    const curve = Math.sin(f * Math.PI) * len;
    out.push({
      x: from.x + (to.x - from.x) * f + rx * curve * bow,
      y: Math.max(GROUND_CLEAR, from.y + (to.y - from.y) * f - curve * sag),
      z: from.z + (to.z - from.z) * f + rz * curve * bow,
    });
  }
  return out;
}

export function pathDistance(a: Vec3[], b: Vec3[]): { dist: number; point: Vec3 } {
  let best = { dist: Infinity, point: a[0] };
  for (let i = 0; i + 1 < a.length; i++) {
    for (let j = 0; j + 1 < b.length; j++) {
      const d = segmentDistance(a[i], a[i + 1], b[j], b[j + 1]);
      if (d.dist < best.dist) best = d;
    }
  }
  return best;
}

export function screenDistance(eye: Vec3, look: Vec3, p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): number {
  return screenPathDistance(eye, look, [p1, q1], [p2, q2]);
}

export function screenPathDistance(eye: Vec3, look: Vec3, a: Vec3[], b: Vec3[]): number {
  const f = sub(look, eye);
  const fl = length(f) || 1;
  const fwd = scale(f, 1 / fl);
  const rl = Math.hypot(fwd.z, fwd.x) || 1;
  const right = { x: -fwd.z / rl, y: 0, z: fwd.x / rl };
  const up = { x: right.y * fwd.z - right.z * fwd.y, y: right.z * fwd.x - right.x * fwd.z, z: right.x * fwd.y - right.y * fwd.x };
  const proj = (p: Vec3): Vec3 => {
    const v = sub(p, eye);
    const depth = Math.max(0.5, dot(v, fwd));
    return { x: dot(v, right) / depth, y: dot(v, up) / depth, z: 0 };
  };
  return pathDistance(a.map(proj), b.map(proj)).dist;
}

function crossesOnScreen(a: SimPlayer, ka: Vec3, b: SimPlayer, kb: Vec3, pa: Vec3[], pb: Vec3[], tolerance: number): boolean {
  const viewers = [a, b].filter((p) => !p.bot);
  const from = viewers.length ? viewers : [a, b];
  return from.every((p) => {
    const k = p === a ? ka : kb;
    return screenPathDistance(eyeOf(p.anchor, k), k, pa, pb) <= tolerance;
  });
}

export function cutKite(k: KiteState, now: number): void {
  k.alive = false;
  k.hooked = false;
  k.respawnAt = now + RESPAWN_SECONDS;
  k.wear = 0;
  k.pulling = false;
  k.lettingOut = false;
  k.slide = 0;
  k.mark = null;
}

export function respawnKite(k: KiteState, rng: () => number = Math.random, len = LAUNCH_LINE): void {
  Object.assign(k, newKite(rng, len));
}

export function pointsForStreak(streak: number): number {
  return 100 + 20 * Math.max(0, streak - 1);
}

export interface TeamCounts {
  blue: number;
  red: number;
}

export function assignTeam(humans: TeamCounts, teamSize: number, preferred?: Team): Team | null {
  if (preferred && humans[preferred] < teamSize) return preferred;
  if (humans.blue >= teamSize && humans.red >= teamSize) return null;
  if (humans.blue >= teamSize) return 'red';
  if (humans.red >= teamSize) return 'blue';
  return humans.red < humans.blue ? 'red' : 'blue';
}

export interface BotMemory {
  nextThink: number;
  input: PlayerInput;
  skill: number;
}

export function botThink(me: SimPlayer, players: SimPlayer[], now: number, mem: BotMemory, rng: () => number): PlayerInput {
  if (now < mem.nextThink) return mem.input;
  mem.nextThink = now + 0.25 + rng() * 0.3;
  const k = me.kite;
  if (!k.alive) return (mem.input = { steer: 0, pull: false, letOut: false });

  if (k.wear > 0.05) {
    mem.input = { steer: 0, pull: rng() < 0.6, letOut: rng() < 0.4 };
    return mem.input;
  }

  const myPos = kitePosition(me.anchor, k);
  let target: SimPlayer | null = null;
  let best = Infinity;
  for (const p of players) {
    if (p.team === me.team || !p.kite.alive) continue;
    const d = length(sub(kitePosition(p.anchor, p.kite), myPos));
    if (d < best) {
      best = d;
      target = p;
    }
  }

  let wantPhi = 0;
  let wantTheta = 0.75;
  let wantLen = START_LINE + 10;
  if (target) {
    const tk = kitePosition(target.anchor, target.kite);
    const along = 0.6 + rng() * 0.3;
    const aim = add(target.anchor, scale(sub(tk, target.anchor), along));
    const v = sub(aim, me.anchor);
    const dist = length(v);
    wantPhi = Math.atan2(v.x, -v.z);
    wantTheta = Math.asin(clamp(v.y / dist, -1, 1));
    wantLen = dist + 6;
  }
  wantPhi = clamp(wantPhi, -1.1, 1.1);
  wantTheta = clamp(wantTheta, 0.2, 1.25);

  const desired = Math.atan2(wantPhi - k.phi, wantTheta - k.theta);
  const diff = wrapAngle(desired - k.heading);
  const noise = (rng() - 0.5) * (1 - mem.skill);
  const steer = clamp(desired / (Math.PI / 2) + noise, -1, 1);
  const lowAndFalling = k.theta < 0.2;

  let pull = Math.abs(diff) < 0.7 || lowAndFalling;
  let letOut = false;
  if (!pull && k.len < Math.min(me.maxLine, wantLen) - 3) letOut = true;
  if (lowAndFalling && Math.abs(wrapAngle(k.heading)) > 1.2) pull = false;

  mem.input = { steer, pull, letOut };
  return mem.input;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function length(a: Vec3): number {
  return Math.sqrt(dot(a, a));
}
