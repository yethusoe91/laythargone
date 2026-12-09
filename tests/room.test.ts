import { describe, expect, it } from 'vitest';
import { DEFAULT_KITE } from '../shared/config.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Room, sanitizeName, sanitizeSettings } from '../server/room.ts';

function makeRoom(teamSize = 2) {
  const sent: ServerMsg[] = [];
  const room = new Room('TEST', sanitizeSettings({ location: 'botahtaung', teamSize, targetCuts: 5, duration: 120 }), (_to, m) => sent.push(m));
  return { room, sent };
}

describe('Room', () => {
  it('first human becomes host and teams auto-balance', () => {
    const { room } = makeRoom();
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.addHuman('b', 'Bo', DEFAULT_KITE);
    expect(room.hostId).toBe('a');
    expect(room.players.get('a')!.team).toBe('blue');
    expect(room.players.get('b')!.team).toBe('red');
  });

  it('rejects players once full', () => {
    const { room } = makeRoom(2);
    for (const id of ['a', 'b', 'c', 'd']) expect(room.addHuman(id, id, DEFAULT_KITE)).not.toBeNull();
    expect(room.addHuman('e', 'e', DEFAULT_KITE)).toBeNull();
  });

  it('start fills empty slots with bots on both teams', () => {
    const { room } = makeRoom(3);
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.start('a');
    const teams = [...room.players.values()].map((p) => p.team);
    expect(teams.filter((t) => t === 'blue')).toHaveLength(3);
    expect(teams.filter((t) => t === 'red')).toHaveLength(3);
    expect(room.phase).toBe('playing');
  });

  it('only the host can start', () => {
    const { room } = makeRoom();
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.addHuman('b', 'Bo', DEFAULT_KITE);
    room.start('b');
    expect(room.phase).toBe('lobby');
  });

  it('a late joiner replaces a bot', () => {
    const { room } = makeRoom(2);
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.start('a');
    room.addHuman('b', 'Bo', DEFAULT_KITE, 'red');
    const red = [...room.players.values()].filter((p) => p.team === 'red');
    expect(red).toHaveLength(2);
    expect(red.some((p) => p.id === 'b')).toBe(true);
  });

  it('host leaving hands host to next human', () => {
    const { room } = makeRoom();
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.addHuman('b', 'Bo', DEFAULT_KITE);
    room.removeHuman('a');
    expect(room.hostId).toBe('b');
  });

  it('ends when time runs out with a result', () => {
    const { room, sent } = makeRoom();
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.start('a');
    for (let i = 0; i < 2500 && room.phase === 'playing'; i++) room.tick(0.05);
    expect(room.phase).toBe('ended');
    expect(room.winner).not.toBeNull();
    expect(sent.some((m) => m.t === 'snap')).toBe(true);
  });

  it('bots actually fight and cut kites', () => {
    const { room, sent } = makeRoom(3);
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.start('a');
    room.players.delete('a');
    for (let i = 0; i < 2400 && room.phase === 'playing'; i++) room.tick(0.05);
    expect(sent.filter((m) => m.t === 'cut').length).toBeGreaterThan(0);
  });

  it('sanitizes names and settings', () => {
    expect(sanitizeName('<b>very long name indeed yes</b>')).toBe('bvery long name');
    expect(sanitizeSettings({ teamSize: 99 as never, location: 'nowhere' })).toMatchObject({ teamSize: 3, location: 'pyithu' });
  });
});

describe('Practice room', () => {
  function practice() {
    const sent: ServerMsg[] = [];
    const room = new Room('PRAC', sanitizeSettings({ location: 'pyithu', practice: true }), (_to, m) => sent.push(m));
    return { room, sent };
  }

  it('starts at once with one still target and refuses other players', () => {
    const { room } = practice();
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    expect(room.phase).toBe('playing');
    const bots = [...room.players.values()].filter((p) => p.bot);
    expect(bots).toHaveLength(1);
    expect(bots[0].dummy).toBe(true);
    expect(bots[0].team).toBe('red');
    expect(room.addHuman('b', 'Bo', DEFAULT_KITE)).toBeNull();
    const before = { ...bots[0].kite };
    for (let i = 0; i < 40; i++) room.tick(0.05);
    expect(bots[0].kite.phi).toBe(before.phi);
    expect(bots[0].kite.theta).toBe(before.theta);
    expect(bots[0].kite.len).toBe(before.len);
  });

  it('reports touching strings in the snapshot', () => {
    const { room, sent } = practice();
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    const me = room.players.get('a')!;
    const target = [...room.players.values()].find((p) => p.dummy)!;
    me.anchor = { x: 0, y: 1, z: 0 };
    target.anchor = { x: 0, y: 1, z: 0 };
    me.kite = { ...target.kite, phi: -0.3 };
    target.kite.phi = 0.3;
    room.tick(0.05);
    const snap = sent.filter((m) => m.t === 'snap').pop()!;
    expect(snap.t === 'snap' && snap.touch).toContainEqual(['a', target.id]);
  });
});
