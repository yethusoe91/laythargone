import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_KITE } from '../shared/config.ts';
import { Room, sanitizeSettings } from '../server/room.ts';
import { Store, isoWeek, validPid } from '../server/store.ts';

const A = 'a'.repeat(24);
const B = 'b'.repeat(24);

describe('player store', () => {
  it('numbers weeks the ISO way', () => {
    expect(isoWeek(new Date('2026-12-10T12:00:00Z'))).toBe('2026-W50');
    expect(isoWeek(new Date('2027-01-01T12:00:00Z'))).toBe('2026-W53');
  });

  it('only accepts well-formed player ids', () => {
    expect(validPid(A)).toBe(true);
    expect(validPid('x')).toBe(false);
    expect(validPid('<script>aaaaaaaaaaaaaaaa')).toBe(false);
  });

  it('ranks weekly cuts per place and keeps profiles across restarts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lay-'));
    try {
      const s = new Store(dir);
      s.seen(A, 'Mya', DEFAULT_KITE);
      s.seen(B, 'Su', DEFAULT_KITE);
      s.cut(A, 1, 'bagan', true);
      s.cut(B, 1, 'bagan', true);
      s.cut(B, 2, 'bagan', true);
      s.cut(A, 1, 'bagan', false);
      s.matchEnd(B, true);
      expect(s.leaderboard('bagan').map((l) => [l.name, l.cuts])).toEqual([['Su', 2], ['Mya', 1]]);
      expect(s.getProfile(B)).toEqual({ cuts: 2, matches: 1, wins: 1, best: 2 });
      s.flush();
      const again = new Store(dir);
      expect(again.getProfile(A)).toMatchObject({ cuts: 2 });
      expect(again.leaderboard('bagan')).toHaveLength(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('gets cuts and results from rooms, but not from practice or bot-only ranks', () => {
    const s = new Store(null);
    const room = new Room('ST1', sanitizeSettings({ teamSize: 1, solo: 'easy' }), () => {}, () => 0.5);
    room.stats = s;
    room.addHuman('h1', 'Mya', DEFAULT_KITE, 'blue', A);
    s.seen(A, 'Mya', DEFAULT_KITE);
    const me = room.players.get('h1')!;
    const bot = [...room.players.values()].find((p) => p.bot)!;
    Object.assign(me.kite, { len: 34, phi: 0.2, theta: 0.75 });
    Object.assign(bot.kite, { len: 34, phi: -0.2, theta: 0.75, wear: 0.999 });
    bot.kite.lastAttacker = 'h1';
    for (let i = 0; i < 20 && bot.kite.alive; i++) {
      Object.assign(me.kite, { len: 34, phi: 0.2, theta: 0.75 });
      Object.assign(bot.kite, { len: 34, phi: -0.2, theta: 0.75 });
      room.tick(0.05);
    }
    room.finish();
    expect(s.getProfile(A)).toMatchObject({ cuts: 1, matches: 1 });
    expect(s.leaderboard(room.settings.location)).toHaveLength(0);
  });
});

describe('deploy hand-off', () => {
  it('a draining server passes its last results to the new one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lay-'));
    try {
      const old = new Store(dir);
      old.seen(A, 'Mya', DEFAULT_KITE);
      old.drain();
      const fresh = new Store(dir);
      old.cut(A, 2, 'pyithu', true);
      old.matchEnd(A, true);
      fresh.seen(B, 'Su', DEFAULT_KITE);
      expect(fresh.absorb()).toBe(2);
      expect(fresh.getProfile(A)).toMatchObject({ cuts: 1, wins: 1, matches: 1, best: 2 });
      expect(fresh.leaderboard('pyithu')[0]).toMatchObject({ name: 'Mya', cuts: 1 });
      old.flush();
      fresh.flush();
      expect(new Store(dir).getProfile(A)).toMatchObject({ cuts: 1 });
      expect(new Store(dir).getProfile(B)).not.toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
