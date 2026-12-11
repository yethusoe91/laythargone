import {
  DURATIONS,
  PALETTE,
  PATTERNS,
  SHAPES,
  SHAPE_DEFAULTS,
  TARGET_CUTS,
  TEAM_SIZES,
  findLocation,
  sanitizeKite,
  stringStats,
  type KiteConfig,
  type Team,
  DEFAULT_ROOM,
  LOCATIONS,
} from '../shared/config.ts';
import { gameWind } from '../shared/weather.ts';
import { activeEvent, FESTIVAL_PATTERNS } from '../shared/events.ts';
import { liveWeather } from './weather.ts';
import { BOT_LEVELS } from '../shared/protocol.ts';
import type { BotLevel, CutMsg, PlayerInfo, RoomInfo, RoomSettings, ServerMsg, Snapshot } from '../shared/protocol.ts';
import {
  assignTeam,
  botThink,
  cutKite,
  kitePosition,
  newKite,
  stringBow,
  fieldFacing,
  CRASH_ANGLE,
  CRASH_SECONDS,
  crosswind,
  START_LINE,
  LAUNCH_LINE,
  pointsForStreak,
  resolveContacts,
  measureSlide,
  acceptReported,
  type ReportedKite,
  respawnKite,
  stepKite,
  type BotMemory,
  type KiteState,
  type PlayerInput,
  type SimPlayer,
  type Vec3,
} from '../shared/sim.ts';

export interface StatsSink {
  cut(pid: string, streak: number, place: string, ranked: boolean): void;
  matchEnd(pid: string, won: boolean): void;
  matchStart(mode: string, place: string): void;
}

const BOARD_REFRESH = 2;
export const QUICK_SIZE = 3;
const QUICK_RESTART = 12;

const LEVEL_TUNING: Record<BotLevel, { skill: number; mult: number }> = {
  easy: { skill: 0.2, mult: 0.6 },
  normal: { skill: 0.7, mult: 1 },
  hard: { skill: 1, mult: 1.35 },
};

const BOT_NAMES = ['Ko Thet', 'Ma Phyu', 'Maung Maung', 'Hla Hla', 'Ko Naing', 'Ma Khin', 'Tun Tun', 'Yadanar', 'Wai Yan', 'Htet Htet', 'Ko Lwin', 'Sandar', 'Lin'];
const THAI_BOT_NAMES = ['Somchai', 'Nok', 'Ploy', 'Beam', 'Kanya', 'Arthit', 'Mali', 'Tong', 'Fah', 'Chai', 'Pim', 'Nong', 'Ton'];
const CLIENT_STATE_TIMEOUT = 0.5;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface RoomPlayer extends SimPlayer {
  name: string;
  kiteConfig: KiteConfig;
  bot: boolean;
  input: PlayerInput;
  cuts: number;
  points: number;
  streak: number;
  joinOrder: number;
  memory?: BotMemory;
  dummy?: boolean;
  pid?: string;
  lowFor?: number;
  life: number;
  reportedAt: number;
  away: boolean;
}

export function makeCode(rng: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)];
  return s;
}

export function sanitizeSettings(s: Partial<RoomSettings> | undefined): RoomSettings {
  const pick = (list: number[], v: unknown, d: number) => (list.includes(Number(v)) ? Number(v) : d);
  const solo = BOT_LEVELS.find((l) => l === s?.solo);
  if (s?.quick) return { location: findLocation(String(s.location ?? '')).id, teamSize: QUICK_SIZE, targetCuts: 8, duration: 300, bots: true, quick: true };
  if (s?.practice) return { location: findLocation(String(s.location ?? '')).id, teamSize: 1, targetCuts: 5, duration: 300, practice: true, bots: true };
  return {
    location: findLocation(String(s?.location ?? '')).id,
    teamSize: pick(TEAM_SIZES, s?.teamSize, DEFAULT_ROOM.teamSize),
    targetCuts: pick(TARGET_CUTS, s?.targetCuts, DEFAULT_ROOM.targetCuts),
    duration: pick(DURATIONS, s?.duration, DEFAULT_ROOM.duration),
    bots: s?.bots === true || !!solo,
    ...(solo ? { solo } : {}),
  };
}

export function sanitizeName(n: unknown): string {
  const s = String(n ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16).trim();
  return s || 'Player';
}

export class Room {
  readonly code: string;
  hostId = '';
  phase: RoomInfo['phase'] = 'lobby';
  settings: RoomSettings;
  players = new Map<string, RoomPlayer>();
  scores = { blue: 0, red: 0 };
  time = 0;
  timeLeft: number;
  wind = 1;
  cross = 0;
  facing = 0;
  winner: RoomInfo['winner'] = null;
  voice = new Set<string>();
  touch: [string, string][] = [];
  private seq = 0;
  private dirty = true;
  private restartIn = 0;
  stats: StatsSink | null = null;
  private boardKey = '';
  private boardAt = -Infinity;

  constructor(
    code: string,
    settings: RoomSettings,
    private send: (to: string | null, msg: ServerMsg) => void,
    private rng: () => number = Math.random,
  ) {
    this.code = code;
    this.settings = settings;
    this.timeLeft = settings.duration;
    this.aimField();
  }

  get humans(): RoomPlayer[] {
    return [...this.players.values()].filter((p) => !p.bot);
  }

  addHuman(id: string, name: string, kite: KiteConfig, preferred?: Team, pid?: string): RoomPlayer | null {
    if ((this.settings.practice || this.settings.solo) && this.humans.length > 0) return null;
    if (this.settings.quick && this.humans.length >= this.settings.teamSize * 2) return null;
    const counts = { blue: 0, red: 0 };
    for (const p of this.humans) counts[p.team]++;
    const team = assignTeam(counts, this.settings.teamSize, preferred);
    if (!team) return null;
    if (this.phase !== 'lobby') this.removeOneBot(team);
    const player = this.makePlayer(id, sanitizeName(name), sanitizeKite(kite), team, false);
    player.pid = pid;
    this.players.set(id, player);
    if (!this.hostId) this.hostId = id;
    this.layout();
    if ((this.settings.practice || this.settings.solo || this.settings.quick) && this.phase === 'lobby') this.start(id);
    return player;
  }

  removeHuman(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    if (this.hostId === id) this.hostId = this.humans[0]?.id ?? '';
    if (this.phase === 'playing') {
      if (this.settings.bots) this.addBot(p.team);
      else this.forfeitIfEmpty();
    }
    this.layout();
  }

  get canStart(): boolean {
    if (this.settings.bots) return true;
    return (['blue', 'red'] as Team[]).every((team) => this.humans.some((h) => h.team === team));
  }

  setPlace(byId: string, location: string): void {
    if (byId !== this.hostId || this.phase === 'playing') return;
    const loc = LOCATIONS.find((l) => l.id === location);
    if (!loc || loc.id === this.settings.location) return;
    this.settings = { ...this.settings, location: loc.id };
    this.renameBots();
    this.layout();
  }

  setBots(byId: string, on: boolean): void {
    if (byId !== this.hostId || this.phase !== 'lobby' || this.settings.practice || this.settings.solo) return;
    this.settings = { ...this.settings, bots: !!on };
    this.dirty = true;
  }

  private forfeitIfEmpty(): void {
    const empty = (['blue', 'red'] as Team[]).find((team) => !this.humans.some((h) => h.team === team));
    if (!empty) return;
    this.phase = 'ended';
    this.winner = this.humans.length ? (empty === 'blue' ? 'red' : 'blue') : 'draw';
    this.dirty = true;
  }

  setKite(id: string, kite: KiteConfig): void {
    const p = this.players.get(id);
    if (!p || p.bot || this.phase === 'playing') return;
    p.kiteConfig = sanitizeKite(kite);
    Object.assign(p, stringStats(p.kiteConfig.strength));
    this.dirty = true;
  }

  canSwitch(id: string): boolean {
    const p = this.players.get(id);
    if (!p || p.bot || this.settings.practice || this.settings.solo || this.phase === 'ended') return false;
    const other: Team = p.team === 'blue' ? 'red' : 'blue';
    if (this.humans.filter((h) => h.team === other).length >= this.settings.teamSize) return false;
    if (this.phase === 'playing' && !this.settings.bots && !this.humans.some((h) => h.team === p.team && h.id !== id)) return false;
    return true;
  }

  switchTeam(id: string): void {
    if (!this.canSwitch(id)) return;
    const p = this.players.get(id)!;
    const from = p.team;
    const to: Team = from === 'blue' ? 'red' : 'blue';
    p.team = to;
    if (this.phase === 'playing') {
      if ([...this.players.values()].filter((x) => x.team === to).length > this.settings.teamSize) this.removeOneBot(to);
      if (this.settings.bots && [...this.players.values()].filter((x) => x.team === from).length < this.settings.teamSize) this.addBot(from);
      p.kite = newKite(this.rng, this.launchLen(p));
      p.life++;
      p.reportedAt = -1;
      p.streak = 0;
      this.touch = this.touch.filter(([a, b]) => a !== id && b !== id);
    }
    this.layout();
  }

  setAway(id: string, away: boolean): boolean {
    const p = this.players.get(id);
    if (!p || p.bot) return false;
    p.away = away;
    p.memory = away ? { nextThink: 0, input: { steer: 0, pull: false, letOut: false }, skill: 0.6 } : undefined;
    p.input = { steer: 0, pull: false, letOut: false };
    p.reportedAt = -1;
    this.dirty = true;
    return true;
  }

  setState(id: string, r: ReportedKite & { life: number }): void {
    const p = this.players.get(id);
    if (!p || p.bot || this.phase !== 'playing' || r.life !== p.life) return;
    if (!p.kite.alive) return;
    acceptReported(p.kite, r, p.reportedAt >= 0 ? this.time - p.reportedAt : 0.05, p.maxLine);
    p.reportedAt = this.time;
  }

  setInput(id: string, input: PlayerInput): void {
    const p = this.players.get(id);
    if (!p || p.bot) return;
    p.input = { steer: Number(input.steer) || 0, pull: !!input.pull, letOut: !!input.letOut };
  }

  start(byId: string): void {
    if (byId !== this.hostId || this.phase === 'playing' || !this.canStart) return;
    for (const p of [...this.players.values()]) if (p.bot) this.players.delete(p.id);
    this.aimField();
    if (this.settings.bots) for (const team of ['blue', 'red'] as Team[]) {
      while ([...this.players.values()].filter((p) => p.team === team).length < this.settings.teamSize) this.addBot(team);
    }
    for (const p of this.players.values()) {
      p.kite = newKite(this.rng, this.launchLen(p));
      p.life++;
      p.reportedAt = -1;
      p.cuts = 0;
      p.points = 0;
      p.streak = 0;
    }
    this.scores = { blue: 0, red: 0 };
    this.stats?.matchStart(this.mode(), this.settings.location);
    this.time = 0;
    this.boardKey = '';
    this.timeLeft = this.settings.duration;
    this.winner = null;
    this.phase = 'playing';
    this.layout();
  }

  tick(dt: number): void {
    if (this.phase === 'ended' && this.settings.quick && this.humans.length) {
      this.restartIn -= dt;
      if (this.restartIn <= 0) this.start(this.hostId);
    }
    if (this.phase !== 'playing') {
      this.flush();
      return;
    }
    this.time += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    const loc = findLocation(this.settings.location);
    const { base, swing } = gameWind(loc.windBase, liveWeather(loc.id));
    const kmh = base + swing * Math.sin(this.time / 17) + (swing / 2) * Math.sin(this.time / 5.3);
    this.wind = kmh / 18;
    this.cross = crosswind(liveWeather(loc.id)?.dir, this.facing, this.wind) * (0.85 + 0.15 * Math.sin(this.time / 7));

    const all = [...this.players.values()];
    for (const p of all) {
      if (!p.kite.alive) {
        if (this.time >= p.kite.respawnAt) {
          respawnKite(p.kite, this.rng, this.launchLen(p));
          p.life++;
          p.reportedAt = -1;
        }
        continue;
      }
      if (p.dummy) continue;
      if (!p.bot && !p.away && p.reportedAt >= 0 && this.time - p.reportedAt < CLIENT_STATE_TIMEOUT) continue;
      const input = (p.bot || p.away) && p.memory ? botThink(p, all, this.time, p.memory, this.rng) : p.input;
      stepKite(p.kite, input, dt, this.wind, p.maxLine, this.cross);
    }

    for (const p of all) {
      if (!p.kite.alive || p.dummy) {
        p.lowFor = 0;
        continue;
      }
      p.lowFor = p.kite.theta < CRASH_ANGLE && !p.kite.pulling && !p.kite.lettingOut ? (p.lowFor ?? 0) + dt : 0;
      if (p.lowFor > CRASH_SECONDS) {
        p.lowFor = 0;
        cutKite(p.kite, this.time);
        p.streak = 0;
        this.send(null, { t: 'cut', winner: '', loser: p.id, at: kitePosition(p.anchor, p.kite), streak: 0, points: 0 });
      }
    }

    for (const p of all) if (p.kite.alive) measureSlide(p.kite, p.anchor, dt);
    const hooked = this.touch;
    this.touch = [];
    for (const ev of resolveContacts(all, dt, this.rng, this.touch, hooked, stringBow(this.cross))) {
      const w = this.players.get(ev.winner);
      const l = this.players.get(ev.loser);
      if (!w || !l) continue;
      cutKite(l.kite, this.time);
      l.streak = 0;
      w.streak++;
      w.cuts++;
      if (!w.bot && w.pid && !this.settings.practice) this.stats?.cut(w.pid, w.streak, this.settings.location, !this.settings.solo);
      const pts = pointsForStreak(w.streak);
      w.points += pts;
      this.scores[w.team]++;
      const msg: CutMsg = { t: 'cut', winner: w.id, loser: l.id, at: ev.at, streak: w.streak, points: pts };
      this.send(null, msg);
    }
    this.touch = this.touch.filter(([a, b]) => this.players.get(a)?.kite.alive && this.players.get(b)?.kite.alive);

    if (this.scores.blue >= this.settings.targetCuts || this.scores.red >= this.settings.targetCuts || this.timeLeft <= 0) {
      this.finish();
    }
    this.send(null, this.snapshot());
    this.flush();
  }

  finish(): void {
    this.phase = 'ended';
    this.restartIn = QUICK_RESTART;
    const { blue, red } = this.scores;
    this.winner = blue === red ? 'draw' : blue > red ? 'blue' : 'red';
    if (!this.settings.practice) for (const h of this.humans) if (h.pid) this.stats?.matchEnd(h.pid, this.winner === h.team);
    this.dirty = true;
  }

  backToLobby(byId: string): void {
    if (byId !== this.hostId) return;
    for (const p of [...this.players.values()]) if (p.bot) this.players.delete(p.id);
    this.phase = 'lobby';
    this.winner = null;
    this.layout();
  }

  snapshot(): Snapshot {
    const r = (v: number) => Math.round(v * 1000) / 1000;
    const board = [...this.players.values()].map((p) => ({ id: p.id, cuts: p.cuts, points: p.points, streak: p.streak }));
    const key = JSON.stringify(board);
    const sendBoard = key !== this.boardKey || this.time - this.boardAt >= BOARD_REFRESH;
    if (sendBoard) {
      this.boardKey = key;
      this.boardAt = this.time;
    }
    return {
      t: 'snap',
      time: r(this.time),
      timeLeft: Math.ceil(this.timeLeft),
      wind: r(this.wind),
      cross: Math.round(this.cross * 100000) / 100000,
      scores: { ...this.scores },
      kites: [...this.players.values()].map((p) => [
        p.id,
        r(p.kite.phi),
        r(p.kite.theta),
        r(p.kite.len),
        r(p.kite.heading),
        p.kite.alive ? 1 : 0,
        r(p.kite.wear),
        p.kite.pulling ? 1 : 0,
        p.kite.lettingOut ? 1 : 0,
        p.kite.hooked ? 1 : 0,
        p.life,
        p.kite.spinDir,
      ]),
      touch: this.touch,
      ...(sendBoard ? { board } : {}),
    };
  }

  private launchLen(p: RoomPlayer): number {
    return p.dummy ? START_LINE : LAUNCH_LINE;
  }

  mode(): string {
    return this.settings.practice ? 'practice' : this.settings.solo ? `bot-${this.settings.solo}` : this.settings.quick ? 'quick' : 'friends';
  }

  slotOf(id: string): number | undefined {
    return this.players.get(id)?.joinOrder;
  }

  info(): RoomInfo {
    const players: PlayerInfo[] = [...this.players.values()]
      .sort((a, b) => a.joinOrder - b.joinOrder)
      .map((p) => ({ id: p.id, name: p.name, team: p.team, kite: p.kiteConfig, bot: p.bot, anchor: p.anchor, maxLine: p.maxLine, away: p.away, slot: p.joinOrder }));
    return { code: this.code, hostId: this.hostId, phase: this.phase, settings: this.settings, players, winner: this.winner, facing: this.facing };
  }

  private flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.send(null, { t: 'room', room: this.info() });
  }

  private makePlayer(id: string, name: string, kite: KiteConfig, team: Team, bot: boolean): RoomPlayer {
    const { mult, maxLine } = stringStats(kite.strength);
    const kiteState: KiteState = newKite(this.rng);
    return {
      id,
      name,
      team,
      kiteConfig: kite,
      bot,
      anchor: { x: 0, y: 0, z: 0 },
      kite: kiteState,
      mult,
      maxLine,
      input: { steer: 0, pull: false, letOut: false },
      cuts: 0,
      points: 0,
      streak: 0,
      joinOrder: this.seq++,
      life: 0,
      reportedAt: -1,
      away: false,
      memory: bot ? { nextThink: 0, input: { steer: 0, pull: false, letOut: false }, skill: 0.55 + this.rng() * 0.35 } : undefined,
    };
  }

  private botNames(): string[] {
    return findLocation(this.settings.location).country === 'th' ? THAI_BOT_NAMES : BOT_NAMES;
  }

  private renameBots(): void {
    const names = this.botNames();
    const used = new Set([...this.players.values()].map((p) => p.name));
    for (const p of this.players.values()) {
      if (!p.bot || names.includes(p.name)) continue;
      const free = names.filter((n) => !used.has(n));
      if (!free.length) continue;
      used.delete(p.name);
      p.name = free[Math.floor(this.rng() * free.length)];
      used.add(p.name);
    }
    this.dirty = true;
  }

  private addBot(team: Team): void {
    const used = new Set([...this.players.values()].map((p) => p.name));
    const pick = <T>(arr: T[]) => arr[Math.floor(this.rng() * arr.length)];
    const free = this.botNames().filter((n) => !used.has(n));
    const name = free.length ? pick(free) : `Bot ${this.seq}`;
    const shape = pick(SHAPES);
    const festival = activeEvent()?.pattern;
    const kite: KiteConfig = {
      shape,
      pattern: festival && this.rng() < 0.35 ? festival : this.rng() < 0.6 ? SHAPE_DEFAULTS[shape] : pick(PATTERNS.filter((p) => !FESTIVAL_PATTERNS.includes(p))),
      primary: pick(PALETTE),
      secondary: pick(PALETTE),
      accent: pick(PALETTE),
      strength: 2 + Math.floor(this.rng() * 3),
    };
    const id = `bot-${this.code}-${this.seq}`;
    const bot = this.makePlayer(id, name, kite, team, true);
    if (this.settings.practice) {
      bot.dummy = true;
      bot.name = 'Target';
      bot.mult = 0.27;
    }
    const level = this.settings.solo;
    if (level && !this.humans.some((h) => h.team === team)) {
      const { skill, mult } = LEVEL_TUNING[level];
      bot.memory!.skill = skill;
      bot.mult *= mult;
    }
    this.players.set(id, bot);
  }

  private removeOneBot(team: Team): void {
    const bot = [...this.players.values()].find((p) => p.bot && p.team === team);
    if (bot) this.players.delete(bot.id);
  }

  private aimField(): void {
    const loc = findLocation(this.settings.location);
    this.facing = fieldFacing(loc.facing, liveWeather(loc.id)?.dir);
  }

  private layout(): void {
    const loc = findLocation(this.settings.location);
    if (this.phase !== 'playing') this.aimField();
    for (const team of ['blue', 'red'] as Team[]) {
      const side = team === 'blue' ? -1 : 1;
      const members = [...this.players.values()].filter((p) => p.team === team).sort((a, b) => Number(a.bot) - Number(b.bot) || a.joinOrder - b.joinOrder);
      members.forEach((p, slot) => {
        p.anchor = anchorFor(side, slot, loc.standHeight);
      });
    }
    this.dirty = true;
  }
}

export function anchorFor(side: number, slot: number, standHeight: number): Vec3 {
  return { x: side * (5 + slot * 7), y: standHeight + 1.3, z: (slot % 2) * 5 - slot * 1.5 };
}
