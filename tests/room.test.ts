import { describe, expect, it } from 'vitest';
import { DEFAULT_KITE } from '../shared/config.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Room, sanitizeName, sanitizeSettings } from '../server/room.ts';

function makeRoom(teamSize = 2, bots = true, location = 'botahtaung') {
  const sent: ServerMsg[] = [];
  const room = new Room('TEST', sanitizeSettings({ location, teamSize, targetCuts: 5, duration: 120, bots }), (_to, m) => sent.push(m));
  return { room, sent };
}

describe('Room', () => {
  it('without bots a 2-player room plays 1 v 1', () => {
    const { room } = makeRoom(2, false);
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.addHuman('b', 'Bo', DEFAULT_KITE);
    room.start('a');
    expect(room.phase).toBe('playing');
    expect([...room.players.values()].every((p) => !p.bot)).toBe(true);
    expect(room.players.size).toBe(2);
  });

  it('without bots start needs a player on each team', () => {
    const { room } = makeRoom(2, false);
    room.addHuman('a', 'Aye', DEFAULT_KITE, 'blue');
    room.addHuman('b', 'Bo', DEFAULT_KITE, 'blue');
    room.start('a');
    expect(room.phase).toBe('lobby');
    room.setBots('a', true);
    room.start('a');
    expect(room.phase).toBe('playing');
  });

  it('without bots a team leaving forfeits', () => {
    const { room } = makeRoom(2, false);
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.addHuman('b', 'Bo', DEFAULT_KITE);
    room.start('a');
    room.removeHuman('b');
    expect(room.players.size).toBe(1);
    expect(room.phase).toBe('ended');
    expect(room.winner).toBe('blue');
  });

  it('bots in Thai places get Thai names', () => {
    const { room } = makeRoom(3, true, 'sanamluang');
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.start('a');
    const names = [...room.players.values()].filter((p) => p.bot).map((p) => p.name);
    expect(names.length).toBe(5);
    expect(names.some((n) => ['Ko Thet', 'Ma Phyu', 'Hla Hla'].includes(n))).toBe(false);
    expect(names.some((n) => ['Somchai', 'Nok', 'Ploy', 'Beam', 'Kanya', 'Arthit', 'Mali', 'Tong', 'Fah', 'Chai', 'Pim', 'Nong', 'Ton'].includes(n))).toBe(true);
  });

  it('moving to a Thai place after a match renames the bots', () => {
    const { room } = makeRoom(3, true);
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.start('a');
    const bots = () => [...room.players.values()].filter((p) => p.bot).map((p) => p.name);
    expect(bots().length).toBe(5);
    (room as unknown as { phase: string }).phase = 'ended';
    room.setPlace('a', 'chiangmai');
    expect(bots().length).toBe(5);
    expect(new Set(bots()).size).toBe(5);
    expect(bots().every((n) => ['Somchai', 'Nok', 'Ploy', 'Beam', 'Kanya', 'Arthit', 'Mali', 'Tong', 'Fah', 'Chai', 'Pim', 'Nong', 'Ton'].includes(n))).toBe(true);
  });

  it('bots default to off', () => {
    expect(sanitizeSettings({}).bots).toBe(false);
  });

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
    expect(sanitizeSettings({ teamSize: 99 as never, location: 'nowhere' })).toMatchObject({ teamSize: 1, targetCuts: 5, duration: 120, location: 'pyithu' });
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

describe('client-driven kites', () => {
  it('uses reported state, ignores stale life, and falls back to inputs', () => {
    const sent: ServerMsg[] = [];
    const room = new Room('CDK', sanitizeSettings({ teamSize: 2, bots: true }), (_to, m) => sent.push(m));
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.start('a');
    const me = room.players.get('a')!;
    const life = me.life;
    room.tick(0.05);
    const k = { ...me.kite };
    room.setState('a', { life, phi: k.phi + 0.01, theta: k.theta, len: k.len, heading: 0, pulling: false, letOut: false });
    room.setState('a', { life: life + 5, phi: 0.9, theta: k.theta, len: k.len, heading: 0, pulling: false, letOut: false });
    expect(me.kite.phi).toBeCloseTo(k.phi + 0.01);
    room.tick(0.05);
    expect(me.kite.phi).toBeCloseTo(k.phi + 0.01);
    const snap = sent.filter((m) => m.t === 'snap').pop()!;
    expect(snap.t === 'snap' && snap.kites.find((x) => x[0] === 'a')![10]).toBe(life);
    for (let i = 0; i < 12; i++) room.tick(0.05);
    expect(me.kite.phi).not.toBeCloseTo(k.phi + 0.01, 4);
  });
});

describe('away players', () => {
  it('lets a bot fly an away player and hands control back', () => {
    const sent: ServerMsg[] = [];
    const room = new Room('AWY', sanitizeSettings({ teamSize: 2, bots: true }), (_to, m) => sent.push(m));
    room.addHuman('a', 'Aye', DEFAULT_KITE);
    room.start('a');
    const me = room.players.get('a')!;
    expect(room.setAway('a', true)).toBe(true);
    expect(me.memory).toBeDefined();
    const before = { ...me.kite };
    for (let i = 0; i < 60; i++) room.tick(0.05);
    expect(me.kite.phi !== before.phi || me.kite.theta !== before.theta).toBe(true);
    expect(room.info().players.find((p) => p.id === 'a')!.away).toBe(true);
    room.setAway('a', false);
    expect(me.memory).toBeUndefined();
    expect(room.info().players.find((p) => p.id === 'a')!.away).toBe(false);
    expect(room.players.has('a')).toBe(true);
  });
});

describe('play vs bot', () => {
  const kite = { shape: 'diamond', primary: '#fff', secondary: '#000', accent: '#f00', pattern: 'solid', strength: 3 } as const;
  it('starts at once with tuned enemy bots and no second human', () => {
    const room = new Room('SOLO', sanitizeSettings({ teamSize: 2, solo: 'hard' }), () => {});
    room.addHuman('h1', 'Mya', kite);
    expect(room.phase).toBe('playing');
    const players = [...room.players.values()];
    expect(players).toHaveLength(4);
    const enemies = players.filter((p) => p.team === 'red');
    expect(enemies.every((p) => p.bot && p.memory!.skill === 1 && p.mult > 1.2)).toBe(true);
    const mate = players.find((p) => p.team === 'blue' && p.bot)!;
    expect(mate.memory!.skill).toBeLessThan(1);
    expect(room.addHuman('h2', 'Su', kite)).toBeNull();
  });
  it('ignores an unknown level', () => {
    expect(sanitizeSettings({ solo: 'godlike' as never }).solo).toBeUndefined();
  });
});

describe('snapshot size', () => {
  it('sends the scoreboard only when it changes or every 2 s', () => {
    const room = new Room('SNAP', sanitizeSettings({ solo: 'normal' }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE);
    expect(room.snapshot().board).toBeDefined();
    expect(room.snapshot().board).toBeUndefined();
    room.players.get('h1')!.cuts = 1;
    expect(room.snapshot().board).toBeDefined();
    const sent: ServerMsg[] = [];
    const ticking = new Room('TICK', sanitizeSettings({ solo: 'normal' }), (_to, m) => sent.push(m));
    ticking.addHuman('h1', 'Mya', DEFAULT_KITE);
    for (let i = 0; i < 100; i++) ticking.tick(0.05);
    const snaps = sent.filter((m) => m.t === 'snap');
    const boards = snaps.filter((m) => m.t === 'snap' && m.board).length;
    expect(snaps.length).toBe(100);
    expect(boards).toBeGreaterThanOrEqual(3);
    expect(boards).toBeLessThan(10);
  });
});

describe('switching team during a match', () => {
  const team = (room: Room, id: string) => room.players.get(id)!.team;
  const count = (room: Room, t: 'blue' | 'red') => [...room.players.values()].filter((p) => p.team === t).length;

  it('swaps a bot to keep both teams full', () => {
    const room = new Room('SW1', sanitizeSettings({ teamSize: 2, bots: true }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE, 'blue');
    room.start('h1');
    const life = room.players.get('h1')!.life;
    room.switchTeam('h1');
    expect(team(room, 'h1')).toBe('red');
    expect(count(room, 'blue')).toBe(2);
    expect(count(room, 'red')).toBe(2);
    expect(room.players.get('h1')!.life).toBe(life + 1);
  });

  it('keeps cuts and points after switching', () => {
    const room = new Room('SW2', sanitizeSettings({ teamSize: 2, bots: true }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE, 'blue');
    room.start('h1');
    Object.assign(room.players.get('h1')!, { cuts: 3, points: 300 });
    room.switchTeam('h1');
    expect(room.players.get('h1')).toMatchObject({ cuts: 3, points: 300 });
  });

  it('refuses when it would leave your team with no humans and no bots', () => {
    const room = new Room('SW3', sanitizeSettings({ teamSize: 2 }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE, 'blue');
    room.addHuman('h2', 'Su', DEFAULT_KITE, 'red');
    room.start('h1');
    room.switchTeam('h1');
    expect(team(room, 'h1')).toBe('blue');
    room.addHuman('h3', 'Aung', DEFAULT_KITE, 'blue');
    room.switchTeam('h1');
    expect(team(room, 'h1')).toBe('red');
    expect(room.phase).toBe('playing');
  });

  it('refuses when the other team is full of humans', () => {
    const room = new Room('SW4', sanitizeSettings({ teamSize: 1, bots: true }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE, 'blue');
    room.addHuman('h2', 'Su', DEFAULT_KITE, 'red');
    room.start('h1');
    room.switchTeam('h1');
    expect(team(room, 'h1')).toBe('blue');
  });

  it('is not offered in bot matches or practice', () => {
    const solo = new Room('SW5', sanitizeSettings({ teamSize: 2, solo: 'easy' }), () => {});
    solo.addHuman('h1', 'Mya', DEFAULT_KITE);
    expect(solo.canSwitch('h1')).toBe(false);
  });

  it('lets a leaver rejoin mid-match on the other team', () => {
    const room = new Room('SW6', sanitizeSettings({ teamSize: 2, bots: true }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE, 'blue');
    room.addHuman('h2', 'Su', DEFAULT_KITE, 'blue');
    room.start('h1');
    room.removeHuman('h2');
    room.addHuman('h2b', 'Su', DEFAULT_KITE, 'red');
    expect(team(room, 'h2b')).toBe('red');
    expect(count(room, 'blue')).toBe(2);
    expect(count(room, 'red')).toBe(2);
  });
});

describe('changing kite between matches', () => {
  const kite = { shape: 'lotus', pattern: 'peacock', primary: '#1565ff', secondary: '#ffd400', accent: '#ff3d2e', strength: 5 } as const;
  it('updates the kite and its string in the lobby', () => {
    const room = new Room('KT1', sanitizeSettings({ bots: true }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE);
    const before = room.players.get('h1')!.maxLine;
    room.setKite('h1', kite);
    const p = room.players.get('h1')!;
    expect(p.kiteConfig).toMatchObject({ shape: 'lotus', pattern: 'peacock' });
    expect(p.maxLine).not.toBe(before);
  });
  it('ignores changes during a match', () => {
    const room = new Room('KT2', sanitizeSettings({ bots: true }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE);
    room.start('h1');
    room.setKite('h1', kite);
    expect(room.players.get('h1')!.kiteConfig.shape).toBe(DEFAULT_KITE.shape);
  });
  it('cleans bad input', () => {
    const room = new Room('KT3', sanitizeSettings({ bots: true }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE);
    room.setKite('h1', { ...kite, shape: 'rocket' as never, primary: 'red' });
    expect(room.players.get('h1')!.kiteConfig).toMatchObject({ shape: DEFAULT_KITE.shape, primary: DEFAULT_KITE.primary });
  });
});

describe('launch at match start', () => {
  it('starts players short and keeps the practice target at full line', async () => {
    const { LAUNCH_LINE, START_LINE } = await import('../shared/sim.ts');
    const match = new Room('LCH1', sanitizeSettings({ teamSize: 2, bots: true }), () => {});
    match.addHuman('h1', 'Mya', DEFAULT_KITE);
    match.start('h1');
    expect([...match.players.values()].every((p) => p.kite.len === LAUNCH_LINE)).toBe(true);
    const practice = new Room('LCH2', sanitizeSettings({ practice: true }), () => {});
    practice.addHuman('h1', 'Mya', DEFAULT_KITE);
    const target = [...practice.players.values()].find((p) => p.bot)!;
    expect(target.kite.len).toBe(START_LINE);
  });
});

describe('touch list after a cut', () => {
  it('drops pairs with a kite that was just cut', () => {
    const sent: ServerMsg[] = [];
    const room = new Room('CUT1', sanitizeSettings({ bots: true }), (_to, m) => sent.push(m), () => 0.5);
    room.addHuman('h1', 'Mya', DEFAULT_KITE, 'blue');
    room.start('h1');
    const [a, b] = [...room.players.values()];
    for (const p of [a, b]) p.kite.len = 34;
    a.kite.phi = 0.2;
    b.kite.phi = -0.2;
    b.kite.wear = 0.999;
    b.kite.lastAttacker = a.id;
    for (let i = 0; i < 40 && b.kite.alive; i++) {
      Object.assign(a.kite, { phi: 0.2, theta: 0.75, len: 34 });
      Object.assign(b.kite, { phi: -0.2, theta: 0.75, len: 34 });
      room.tick(0.05);
    }
    expect(b.kite.alive).toBe(false);
    expect(b.kite.hooked).toBe(false);
    const last = sent.filter((m) => m.t === 'snap').at(-1);
    expect(last && last.t === 'snap' && last.touch).toEqual([]);
  });
});

describe('host changes place', () => {
  it('lets only the host move the room outside a match', () => {
    const room = new Room('PLC1', sanitizeSettings({ location: 'pyithu', bots: true }), () => {});
    room.addHuman('h1', 'Mya', DEFAULT_KITE);
    room.addHuman('h2', 'Su', DEFAULT_KITE);
    room.setPlace('h2', 'putao');
    expect(room.settings.location).toBe('pyithu');
    room.setPlace('h1', 'putao');
    expect(room.settings.location).toBe('putao');
    room.start('h1');
    room.setPlace('h1', 'taunggyi');
    expect(room.settings.location).toBe('putao');
    room.finish();
    room.setPlace('h1', 'nowhere');
    expect(room.settings.location).toBe('putao');
    room.setPlace('h1', 'kohdoot');
    expect(room.settings.location).toBe('kohdoot');
  });
});

describe('kite hitting the ground', () => {
  it('crashes a kite left low without pulling, but not one being pulled', () => {
    const sent: ServerMsg[] = [];
    const room = new Room('GND1', sanitizeSettings({ bots: false, teamSize: 1 }), (_to, m) => sent.push(m), () => 0.5);
    room.addHuman('h1', 'Mya', DEFAULT_KITE, 'blue');
    room.addHuman('h2', 'Su', DEFAULT_KITE, 'red');
    room.start('h1');
    const low = room.players.get('h1')!;
    const pulled = room.players.get('h2')!;
    for (let i = 0; i < 100; i++) {
      Object.assign(low.kite, { len: 80, theta: 0.03, pulling: false, lettingOut: false });
      Object.assign(pulled.kite, { len: 80, theta: 0.03, pulling: true });
      room.setInput('h2', { steer: 0, pull: true, letOut: false });
      room.tick(0.05);
    }
    expect(low.kite.alive).toBe(false);
    expect(pulled.kite.alive).toBe(true);
    const crash = sent.find((m) => m.t === 'cut');
    expect(crash && crash.t === 'cut' && crash.winner).toBe('');
  });
});

describe('quick play rooms', () => {
  it('start at once, let strangers replace bots, and restart on their own', () => {
    const room = new Room('QCK1', sanitizeSettings({ quick: true, location: 'bagan' }), () => {}, () => 0.5);
    expect(room.settings).toMatchObject({ quick: true, bots: true, location: 'bagan' });
    room.addHuman('h1', 'Mya', DEFAULT_KITE);
    expect(room.phase).toBe('playing');
    const size = room.settings.teamSize;
    expect(room.players.size).toBe(size * 2);
    room.addHuman('h2', 'Su', DEFAULT_KITE);
    expect(room.players.size).toBe(size * 2);
    expect(room.humans).toHaveLength(2);
    for (let i = 3; i <= size * 2; i++) room.addHuman(`h${i}`, `P${i}`, DEFAULT_KITE);
    expect(room.addHuman('extra', 'Late', DEFAULT_KITE)).toBeNull();
    room.finish();
    for (let i = 0; i < 260; i++) room.tick(0.05);
    expect(room.phase).toBe('playing');
  });
});

describe('bot names', () => {
  it('picks different names across matches and never repeats within one', () => {
    const seen = new Set<string>();
    let seed = 7;
    const rng = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 40; i++) {
      const room = new Room('NAME', sanitizeSettings({ location: 'pyithu', teamSize: 5, bots: true }), () => {}, rng);
      room.addHuman('h', 'Mya', DEFAULT_KITE);
      room.start('h');
      const bots = room.info().players.filter((p) => p.bot).map((p) => p.name);
      expect(new Set(bots).size).toBe(bots.length);
      bots.forEach((n) => seen.add(n));
    }
    expect(seen.has('Lin')).toBe(true);
    expect(seen.size).toBe(13);
  });
});
