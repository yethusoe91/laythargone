import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { KiteConfig } from '../shared/config.ts';
import type { LeaderLine, Profile } from '../shared/protocol.ts';

interface StoredProfile extends Profile {
  name: string;
  kite: KiteConfig | null;
  seen: string;
}

interface DayUsage {
  players: number;
  matches: Record<string, number>;
  places: Record<string, number>;
  peak: number;
}

interface Data {
  profiles: Record<string, StoredProfile>;
  weeks: Record<string, Record<string, Record<string, number>>>;
  usage: Record<string, DayUsage>;
}

type Delta =
  | { op: 'cut'; pid: string; streak: number; place: string; ranked: boolean }
  | { op: 'end'; pid: string; won: boolean }
  | { op: 'start'; mode: string; place: string };

const SAVE_DELAY_MS = 5000;
const KEEP_WEEKS = 8;
const KEEP_DAYS = 120;
const PID = /^[a-f0-9]{16,32}$/;

export function isoWeek(d = new Date()): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - yearStart) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

const today = (d = new Date()) => d.toISOString().slice(0, 10);

export function validPid(pid: unknown): pid is string {
  return typeof pid === 'string' && PID.test(pid);
}

export class Store {
  private data: Data = { profiles: {}, weeks: {}, usage: {} };
  private file: string | null;
  private timer: NodeJS.Timeout | null = null;
  private dayPlayers = new Map<string, Set<string>>();
  private handoff: string | null = null;

  constructor(dir: string | null) {
    this.file = dir ? join(dir, 'store.json') : null;
    if (!this.file) return;
    mkdirSync(dir!, { recursive: true });
    try {
      this.data = { ...this.data, ...JSON.parse(readFileSync(this.file, 'utf8')) };
    } catch {
      this.data = { profiles: {}, weeks: {}, usage: {} };
    }
  }

  private profile(pid: string): StoredProfile {
    return (this.data.profiles[pid] ??= { name: 'Player', kite: null, seen: today(), cuts: 0, matches: 0, wins: 0, best: 0 });
  }

  getProfile(pid: string): Profile | null {
    const p = this.data.profiles[pid];
    return p ? { cuts: p.cuts, matches: p.matches, wins: p.wins, best: p.best } : null;
  }

  seen(pid: string, name: string, kite: KiteConfig): void {
    const p = this.profile(pid);
    p.name = name;
    p.kite = kite;
    p.seen = today();
    const day = today();
    const set = this.dayPlayers.get(day) ?? new Set<string>();
    set.add(pid);
    this.dayPlayers.set(day, set);
    this.usage().players = Math.max(this.usage().players, set.size);
    this.save();
  }

  cut(pid: string, streak: number, place: string, ranked: boolean): void {
    this.hand({ op: 'cut', pid, streak, place, ranked });
    const p = this.profile(pid);
    p.cuts++;
    p.best = Math.max(p.best, streak);
    if (ranked) {
      const week = (this.data.weeks[isoWeek()] ??= {});
      const board = (week[place] ??= {});
      board[pid] = (board[pid] ?? 0) + 1;
    }
    this.save();
  }

  matchEnd(pid: string, won: boolean): void {
    this.hand({ op: 'end', pid, won });
    const p = this.profile(pid);
    p.matches++;
    if (won) p.wins++;
    this.save();
  }

  matchStart(mode: string, place: string): void {
    this.hand({ op: 'start', mode, place });
    const u = this.usage();
    u.matches[mode] = (u.matches[mode] ?? 0) + 1;
    u.places[place] = (u.places[place] ?? 0) + 1;
    this.save();
  }

  online(count: number): void {
    const u = this.usage();
    if (count > u.peak) {
      u.peak = count;
      this.save();
    }
  }

  leaderboard(place: string, week = isoWeek()): LeaderLine[] {
    const board = this.data.weeks[week]?.[place] ?? {};
    return Object.entries(board)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([pid, cuts]) => ({ name: this.data.profiles[pid]?.name ?? 'Player', cuts, kite: this.data.profiles[pid]?.kite ?? null }));
  }

  usageReport(): Record<string, DayUsage> {
    return this.data.usage;
  }

  private usage(): DayUsage {
    return (this.data.usage[today()] ??= { players: 0, matches: {}, places: {}, peak: 0 });
  }

  private prune(): void {
    const weeks = Object.keys(this.data.weeks).sort();
    for (const w of weeks.slice(0, Math.max(0, weeks.length - KEEP_WEEKS))) delete this.data.weeks[w];
    const days = Object.keys(this.data.usage).sort();
    for (const d of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete this.data.usage[d];
    for (const d of [...this.dayPlayers.keys()]) if (d !== today()) this.dayPlayers.delete(d);
  }

  drain(): void {
    this.flush();
    if (this.file) this.handoff = `${this.file}.handoff`;
  }

  absorb(): number {
    if (!this.file || this.handoff) return 0;
    const taking = `${this.file}.handoff.${process.pid}`;
    try {
      renameSync(`${this.file}.handoff`, taking);
    } catch {
      return 0;
    }
    let n = 0;
    for (const line of readFileSync(taking, 'utf8').split('\n')) {
      if (!line) continue;
      try {
        const d = JSON.parse(line) as Delta;
        if (d.op === 'cut') this.cut(d.pid, d.streak, d.place, d.ranked);
        else if (d.op === 'end') this.matchEnd(d.pid, d.won);
        else if (d.op === 'start') this.matchStart(d.mode, d.place);
        n++;
      } catch {
        continue;
      }
    }
    rmSync(taking, { force: true });
    return n;
  }

  private hand(d: Delta): void {
    if (this.handoff) appendFileSync(this.handoff, `${JSON.stringify(d)}\n`);
  }

  save(): void {
    if (!this.file || this.timer || this.handoff) return;
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.file || this.handoff) return;
    this.prune();
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data));
    renameSync(tmp, this.file);
  }
}
