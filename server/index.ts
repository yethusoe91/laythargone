import { encodeSnapshot } from '../shared/snapcodec.ts';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { createHmac, randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, IceServer, RoomSettings, ServerMsg } from '../shared/protocol.ts';
import { findLocation, sanitizeKite, type KiteConfig } from '../shared/config.ts';
import { Room, makeCode, sanitizeName, sanitizeSettings } from './room.ts';
import { allWeather, startWeather } from './weather.ts';
import { Store, isoWeek, validPid } from './store.ts';

const PORT = Number(process.env.PORT) || 7460;
const HTTPS_PORT = process.env.HTTPS_PORT === '0' ? 0 : Number(process.env.HTTPS_PORT) || PORT + 1;
const HOST = process.env.HOST || '0.0.0.0';
const TICK_HZ = 20;
const ROOT = process.env.APP_ROOT || resolve(import.meta.dirname, '..');
const DIST = process.env.WEB_DIR || join(ROOT, 'dist');
const CERT_DIR = join(ROOT, '.cert');
const PROD = process.env.NODE_ENV === 'production';
const MAX_RTC_BYTES = 20_000;
const AWAY_GRACE_MS = 30_000;
const HEARTBEAT_MS = 5_000;
const TURN_SECRET = process.env.TURN_SECRET ?? '';
const TURN_URLS = (process.env.TURN_URLS ?? '').split(',').map((u) => u.trim()).filter(Boolean);
const TURN_TTL_S = 6 * 3600;
const STUN: IceServer = { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] };

function iceServers(id: string): IceServer[] {
  if (!TURN_SECRET || !TURN_URLS.length) return [STUN];
  const username = `${Math.floor(Date.now() / 1000) + TURN_TTL_S}:${id}`;
  const credential = createHmac('sha1', TURN_SECRET).update(username).digest('base64');
  return [STUN, { urls: TURN_URLS, username, credential }];
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

const VIRTUAL_IF = /^(utun|tun|tap|ppp|ipsec|gif|stf|bridge|vmnet|vboxnet|docker|veth|llw|awdl|anpi)/;

function lanAddresses(): string[] {
  return Object.entries(networkInterfaces())
    .filter(([name]) => !VIRTUAL_IF.test(name))
    .sort(([a], [b]) => Number(!a.startsWith('en')) - Number(!b.startsWith('en')))
    .flatMap(([, list]) => list ?? [])
    .filter((n) => n.family === 'IPv4' && !n.internal)
    .map((n) => n.address);
}

function loadCert(): { key: Buffer; cert: Buffer } | null {
  const key = join(CERT_DIR, 'key.pem');
  const cert = join(CERT_DIR, 'cert.pem');
  if (!existsSync(key) || !existsSync(cert)) {
    try {
      mkdirSync(CERT_DIR, { recursive: true });
      const san = ['DNS:localhost', 'IP:127.0.0.1', ...lanAddresses().map((ip) => `IP:${ip}`)].join(',');
      execFileSync('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825',
        '-keyout', key, '-out', cert, '-subj', '/CN=Laythargone LAN', '-addext', `subjectAltName=${san}`,
      ], { stdio: 'ignore' });
    } catch {
      return null;
    }
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

const cert = HTTPS_PORT ? loadCert() : null;

function handle(req: IncomingMessage, res: ServerResponse) {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (urlPath === '/health') {
    res.writeHead(draining ? 503 : 200, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
    res.end(draining ? 'draining' : 'ok');
    return;
  }
  if (urlPath === '/info') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ips: cert ? lanAddresses() : [], port: PORT, httpsPort: cert ? HTTPS_PORT : null, weather: allWeather() }));
    return;
  }
  if (!PROD || !existsSync(DIST)) {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('Laythargone game server. In dev, open the Vite URL (port 5173).');
    return;
  }
  let file = normalize(join(DIST, urlPath));
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  const code = file.endsWith('index.html') ? roomCodeOf(req.url ?? '') : null;
  if (code) {
    res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
    res.end(roomPage(code));
    return;
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}

function roomCodeOf(url: string): string | null {
  const code = new URLSearchParams(url.split('?')[1] ?? '').get('room')?.toUpperCase().trim() ?? '';
  return /^[A-Z0-9]{3,8}$/.test(code) ? code : null;
}

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function roomPage(code: string): string {
  const html = readFileSync(join(DIST, 'index.html'), 'utf8');
  const room = rooms.get(code);
  const loc = room ? findLocation(room.settings.location) : null;
  const title = loc ? `Join my kite fight at ${loc.name} · Laythargone` : `Join my kite fight · Laythargone`;
  const size = room ? `${room.settings.teamSize} v ${room.settings.teamSize}` : 'Team';
  const desc = `Room ${code}. ${size} kite fighting${loc ? ` over ${loc.area}` : ''}. Tap to join, free in your browser.`;
  const meta = (key: string, value: string) => (tag: string) => tag.replace(new RegExp(`(<meta (?:property|name)="${key}" content=")[^"]*(")`), `$1${attr(value)}$2`);
  const site = /<meta property="og:url" content="([^"]*?)\/"/.exec(html)?.[1] ?? '';
  return [
    meta('og:title', title),
    meta('twitter:title', title),
    meta('og:description', desc),
    meta('twitter:description', desc),
    meta('og:url', `${site}/?room=${code}`),
  ].reduce((h, f) => f(h), html);
}

const store = new Store(process.env.DATA_DIR || (PROD ? null : '.data'));
const rooms = new Map<string, Room>();
const sockets = new Map<string, WebSocket>();
const binary = new WeakSet<WebSocket>();
const playerRoom = new Map<string, Room>();
const tokens = new Map<string, string>();
const awayTimers = new Map<string, NodeJS.Timeout>();
const alive = new WeakMap<WebSocket, boolean>();

function sendTo(ws: WebSocket | undefined, msg: ServerMsg) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(room: Room, msg: ServerMsg, except?: string, only?: Iterable<string>) {
  if (msg.t === 'snap') {
    let bin: Uint8Array | null = null;
    let json: string | null = null;
    const board = msg.board ? JSON.stringify({ t: 'board', board: msg.board }) : null;
    return eachSocket(room, except, only, (ws) => {
      if (!binary.has(ws)) return ws.send((json ??= JSON.stringify(msg)));
      if (board) ws.send(board);
      ws.send((bin ??= encodeSnapshot(msg, (id) => room.slotOf(id))));
    });
  }
  const data = JSON.stringify(msg);
  eachSocket(room, except, only, (ws) => ws.send(data));
}

function eachSocket(room: Room, except: string | undefined, only: Iterable<string> | undefined, fn: (ws: WebSocket) => void) {
  const ids = only ? [...only] : room.humans.map((p) => p.id);
  for (const id of ids) {
    if (id === except) continue;
    const ws = sockets.get(id);
    if (ws && ws.readyState === ws.OPEN) fn(ws);
  }
}

function track(pid: unknown, name: unknown, kite: unknown): string | undefined {
  if (!validPid(pid)) return undefined;
  store.seen(pid, sanitizeName(name), sanitizeKite(kite as KiteConfig));
  return pid;
}

setInterval(() => {
  store.online(sockets.size);
  if (!draining) store.absorb();
}, 10000);
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    store.flush();
    process.exit(0);
  });
}

let draining = false;
const DRAIN_MAX_MS = 15 * 60_000;
const matchesLive = () => [...rooms.values()].some((r) => r.phase === 'playing' && r.humans.some((h) => !h.away));

function drain() {
  if (draining) return;
  draining = true;
  console.log(`draining: ${rooms.size} rooms, ${sockets.size} sockets`);
  store.drain();
  for (const ws of sockets.values()) sendTo(ws, { t: 'update' });
  const started = Date.now();
  const check = setInterval(() => {
    if (matchesLive() && Date.now() - started < DRAIN_MAX_MS) return;
    clearInterval(check);
    console.log('drained, exiting');
    for (const ws of sockets.values()) ws.close(1012, 'update');
    setTimeout(() => process.exit(0), 500);
  }, 2000);
}
process.on('SIGUSR2', drain);

function roomSender(room: () => Room) {
  return (to: string | null, msg: ServerMsg) => {
    if (to) return sendTo(sockets.get(to), msg);
    broadcast(room(), msg);
  };
}

function leaveVoice(id: string, room: Room) {
  if (!room.voice.delete(id)) return;
  broadcast(room, { t: 'voice-leave', id }, id, room.voice);
}

function clearAway(id: string) {
  clearTimeout(awayTimers.get(id));
  awayTimers.delete(id);
}

function leave(id: string) {
  clearAway(id);
  tokens.delete(id);
  const room = playerRoom.get(id);
  if (!room) return;
  leaveVoice(id, room);
  playerRoom.delete(id);
  room.removeHuman(id);
  if (room.humans.length === 0) rooms.delete(room.code);
}

function goAway(id: string) {
  const room = playerRoom.get(id);
  if (!room || !room.setAway(id, true)) return leave(id);
  leaveVoice(id, room);
  clearAway(id);
  awayTimers.set(
    id,
    setTimeout(() => {
      awayTimers.delete(id);
      if (!sockets.has(id)) leave(id);
    }, AWAY_GRACE_MS),
  );
}

function welcome(ws: WebSocket, id: string, room: Room) {
  let token = tokens.get(id);
  if (!token) {
    token = randomUUID();
    tokens.set(id, token);
  }
  sendTo(ws, { t: 'joined', you: id, code: room.code, token, solo: !!(room.settings.practice || room.settings.solo), slot: PORT });
}

function onConnection(ws: WebSocket, req: IncomingMessage) {
  if (new URL(req.url ?? '/', 'http://x').searchParams.get('bin') === '1') binary.add(ws);
  let id = randomUUID().slice(0, 8);
  sockets.set(id, ws);
  alive.set(ws, true);
  ws.on('pong', () => alive.set(ws, true));

  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    const room = playerRoom.get(id);
    if (draining && (msg.t === 'create' || msg.t === 'quick' || msg.t === 'join')) {
      sendTo(ws, { t: 'update' });
      ws.close(1012, 'update');
      return;
    }
    switch (msg.t) {
      case 'create': {
        leave(id);
        let code = makeCode();
        while (rooms.has(code)) code = makeCode();
        let created: Room;
        created = new Room(code, sanitizeSettings(msg.settings), roomSender(() => created));
        created.stats = store;
        rooms.set(code, created);
        created.addHuman(id, msg.name, msg.kite, msg.team, track(msg.pid, msg.name, msg.kite));
        playerRoom.set(id, created);
        welcome(ws, id, created);
        break;
      }
      case 'quick': {
        leave(id);
        const location = findLocation(String(msg.location ?? '')).id;
        const country = findLocation(location).country;
        const near = (r: Room) => (r.settings.location === location ? 2 : findLocation(r.settings.location).country === country ? 1 : 0);
        const open = [...rooms.values()].filter((r) => r.settings.quick && r.phase !== 'ended' && r.humans.length < r.settings.teamSize * 2);
        open.sort((a, b) => near(b) - near(a) || b.humans.length - a.humans.length);
        let target = open[0];
        if (!target) {
          let code = makeCode();
          while (rooms.has(code)) code = makeCode();
          let created: Room;
          created = new Room(code, sanitizeSettings({ location, quick: true } as RoomSettings), roomSender(() => created));
          created.stats = store;
          rooms.set(code, created);
          target = created;
        }
        if (!target.addHuman(id, msg.name, msg.kite, undefined, track(msg.pid, msg.name, msg.kite))) return sendTo(ws, { t: 'error', message: 'Room is full' });
        playerRoom.set(id, target);
        welcome(ws, id, target);
        break;
      }
      case 'join': {
        const target = rooms.get(String(msg.code ?? '').toUpperCase().trim());
        if (!target) return sendTo(ws, { t: 'error', message: 'Room not found' });
        if (target.settings.practice || target.settings.solo) return sendTo(ws, { t: 'error', message: 'One-player match' });
        leave(id);
        if (!target.addHuman(id, msg.name, msg.kite, msg.team, track(msg.pid, msg.name, msg.kite))) return sendTo(ws, { t: 'error', message: 'Room is full' });
        playerRoom.set(id, target);
        welcome(ws, id, target);
        break;
      }
      case 'resume': {
        const target = rooms.get(String(msg.code ?? '').toUpperCase());
        const oldId = String(msg.id ?? '');
        const p = target?.players.get(oldId);
        if (!target || !p || p.bot || playerRoom.get(oldId) !== target || tokens.get(oldId) !== msg.token) {
          sendTo(ws, { t: 'resume-failed' });
          break;
        }
        if (oldId !== id) {
          leave(id);
          sockets.delete(id);
          const stale = sockets.get(oldId);
          id = oldId;
          sockets.set(id, ws);
          if (stale && stale !== ws) stale.terminate();
        }
        clearAway(id);
        target.setAway(id, false);
        welcome(ws, id, target);
        break;
      }
      case 'ice':
        if (room) sendTo(ws, { t: 'ice', servers: iceServers(id) });
        break;
      case 'profile':
        sendTo(ws, { t: 'profile', profile: validPid(msg.pid) ? store.getProfile(msg.pid) : null });
        break;
      case 'leaderboard': {
        const place = findLocation(String(msg.place ?? '')).id;
        sendTo(ws, { t: 'leaderboard', place, week: isoWeek(), top: store.leaderboard(place) });
        break;
      }
      case 'ping':
        sendTo(ws, { t: 'pong' });
        break;
      case 'input':
        room?.setInput(id, msg);
        break;
      case 'state':
        room?.setState(id, msg);
        break;
      case 'switch':
        room?.switchTeam(id);
        break;
      case 'kite':
        room?.setKite(id, msg.kite);
        break;
      case 'bots':
        room?.setBots(id, msg.on);
        break;
      case 'place':
        room?.setPlace(id, msg.location);
        break;
      case 'start':
      case 'rematch':
        room?.start(id);
        break;
      case 'leave':
        leave(id);
        break;
      case 'voice':
        if (!room) break;
        if (msg.on) {
          if (room.voice.has(id)) break;
          sendTo(ws, { t: 'voice-peers', ids: [...room.voice] });
          broadcast(room, { t: 'voice-join', id }, id, room.voice);
          room.voice.add(id);
        } else leaveVoice(id, room);
        break;
      case 'rtc': {
        if (!room || !room.voice.has(id) || !room.voice.has(String(msg.to))) break;
        if (JSON.stringify(msg.data ?? null).length > MAX_RTC_BYTES) break;
        sendTo(sockets.get(String(msg.to)), { t: 'rtc', from: id, data: msg.data });
        break;
      }
      case 'talk': {
        if (!room || !room.voice.has(id)) break;
        const channel = msg.channel === 'near' ? 'near' : 'team';
        broadcast(room, { t: 'talk', id, on: !!msg.on, channel }, id, room.voice);
        break;
      }
    }
  });

  ws.on('close', () => {
    if (sockets.get(id) !== ws) return;
    sockets.delete(id);
    goAway(id);
  });
}

startWeather();
const server = createServer(handle);
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', onConnection);
heartbeat(wss);
let httpsServer: ReturnType<typeof createHttpsServer> | null = null;
if (cert) {
  httpsServer = createHttpsServer(cert, handle);
  const wssTls = new WebSocketServer({ server: httpsServer, path: '/ws' });
  wssTls.on('connection', onConnection);
  heartbeat(wssTls);
}

function heartbeat(wss: WebSocketServer) {
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, HEARTBEAT_MS);
}

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const room of rooms.values()) room.tick(dt);
}, 1000 / TICK_HZ);

server.listen(PORT, HOST, () => {
  const port = PROD ? PORT : 5173;
  console.log(`Laythargone server on :${PORT}${PROD ? '' : ' (dev, client on :5173)'}`);
  for (const ip of ['localhost', ...lanAddresses()]) console.log(`  play at http://${ip}:${port}`);
});
httpsServer?.listen(HTTPS_PORT, '0.0.0.0', () => {
  console.log(`Voice chat needs https on other devices (accept the browser warning once):`);
  for (const ip of lanAddresses()) console.log(`  friends open https://${ip}:${HTTPS_PORT}`);
});
