import './style.css';
import {
  DEFAULT_KITE,
  DURATIONS,
  LOCATIONS,
  PALETTE,
  PATTERNS,
  SHAPES,
  SHAPE_DEFAULTS,
  DEFAULT_ROOM,
  TARGET_CUTS,
  TEAM_COLORS,
  TEAM_SIZES,
  findLocation,
  sanitizeKite,
  stringStats,
  type KiteConfig,
  type LocationDef,
  type Team,
} from '../../shared/config.ts';
import { BOT_LEVELS } from '../../shared/protocol.ts';
import type { BotLevel, LiveWeather, RoomInfo, RoomSettings, ScoreLine } from '../../shared/protocol.ts';
import { weatherIcon } from '../../shared/weather.ts';
import * as sfx from './sfx.ts';
import { Game, type Gfx } from './game.ts';
import { getLang, setLang, t, type Key } from './i18n.ts';
import { drawKitePreview } from './kiteArt.ts';
import { Net } from './net.ts';
import { Voice } from './voice.ts';

type Step = 'place' | 'name' | 'kite' | 'play' | 'lobby' | 'game' | 'end';

const screens = document.getElementById('screens')!;
const hudEl = document.getElementById('hud')!;
const game = new Game(document.getElementById('scene') as HTMLCanvasElement, hudEl);
const net = new Net();
const voiceEl = document.createElement('div');
voiceEl.id = 'voice';
document.body.append(voiceEl);
const voice = new Voice(net, {
  me: () => state.me,
  teamOf: (id) => state.room?.players.find((p) => p.id === id)?.team,
  positionOf: (id) => game.positionOf(id),
  onChange: () => renderVoice(),
});

const params = new URLSearchParams(location.search);
const state = {
  step: 'place' as Step,
  locationId: localStorage.getItem('location') || LOCATIONS[0].id,
  name: localStorage.getItem('name') || '',
  kite: sanitizeKite(JSON.parse(localStorage.getItem('kite') || 'null') ?? DEFAULT_KITE),
  joinCode: (params.get('room') || '').toUpperCase(),
  team: undefined as Team | undefined,
  editingKite: false,
  kiteBefore: null as KiteConfig | null,
  level: (BOT_LEVELS.find((l) => l === localStorage.getItem('level')) ?? 'normal') as BotLevel,
  settings: { ...DEFAULT_ROOM },
  room: null as RoomInfo | null,
  me: '',
  board: [] as ScoreLine[],
  menuOpen: false,
  error: '',
  reconnecting: false,
};

interface Session {
  code: string;
  id: string;
  token: string;
  at: number;
}

const SESSION_KEY = 'session';
const RESUME_WINDOW_MS = 30_000;
const WATCHDOG_MS = 6_000;
let session: Session | null = null;
let resumeUntil = 0;
let resumeTimer = 0;
let voiceWasOn = false;

function saveSession(s: Session | null) {
  session = s;
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

function storedSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as Session | null;
    return s && Date.now() - s.at < RESUME_WINDOW_MS ? s : null;
  } catch {
    return null;
  }
}

const reconnectEl = document.createElement('div');
reconnectEl.className = 'reconnect';
reconnectEl.hidden = true;
document.body.append(reconnectEl);

function showReconnecting(on: boolean) {
  state.reconnecting = on;
  reconnectEl.hidden = !on;
  if (on) reconnectEl.innerHTML = `<div class="spinner"></div><b>${t('reconnecting')}</b><span>${t('reconnectingSub')}</span>`;
}

function giveUp() {
  clearTimeout(resumeTimer);
  resumeUntil = 0;
  showReconnecting(false);
  saveSession(null);
  voiceWasOn = false;
  if (state.room) {
    state.room = null;
    game.leaveRoom();
    game.setLocation(findLocation(state.locationId), []);
    history.replaceState(null, '', location.pathname);
    state.joinCode = '';
    state.menuOpen = false;
    state.error = t('roomGone');
    state.step = 'play';
    render();
    state.error = '';
  }
}

function tryResume() {
  clearTimeout(resumeTimer);
  if (!session) return giveUp();
  if (Date.now() > resumeUntil) return giveUp();
  if (net.open) net.sendNow({ t: 'resume', code: session.code, id: session.id, token: session.token });
  else net.connect();
  resumeTimer = window.setTimeout(tryResume, 2000);
}

function startResume() {
  if (!session) return;
  if (!resumeUntil) resumeUntil = Date.now() + RESUME_WINDOW_MS;
  if (state.room) showReconnecting(true);
  tryResume();
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function go(step: Step) {
  state.step = step;
  state.error = '';
  render();
}

function langToggle() {
  return `<button class="lang" data-act="lang">${getLang() === 'en' ? 'မြန်မာ' : 'English'}</button>`;
}

let shownStep = '';

function shell(inner: string, wide = false) {
  const enter = shownStep !== state.step;
  shownStep = state.step;
  return `<div class="panel${wide ? ' wide' : ''}${enter ? ' enter' : ''}">${langToggle()}${inner}</div>`;
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
const INSTALL_HIDE_KEY = 'installHidden';
let installEvent: InstallPromptEvent | null = null;
let iosHelpOpen = false;
const standalone = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const canInstall = () => !standalone() && !localStorage.getItem(INSTALL_HIDE_KEY) && (installEvent !== null || isIOS);
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e as InstallPromptEvent;
  if (state.step === 'place' || state.step === 'name') render();
});
window.addEventListener('appinstalled', () => {
  installEvent = null;
  render();
});

function installBar() {
  if (!canInstall()) return '';
  return `<div class="install-bar"><span>📲</span><p><b>${t('install')}</b>${t('installNote')}</p><button class="primary" data-act="install">${t('install')}</button><button class="install-x" data-act="installHide" aria-label="close">✕</button></div>`;
}

function iosHelp() {
  if (!iosHelpOpen) return '';
  return `<div class="ios-help"><div class="ios-card"><h3>📲 ${t('iosTitle')}</h3><ol><li>${t('iosStep1')}</li><li>${t('iosStep2')}</li><li>${t('iosStep3')}</li></ol><p class="note">${t('iosSafari')}</p><button class="primary full" data-act="iosClose">${t('gotIt')}</button></div></div>`;
}

function brand() {
  return `<div class="brand"><span class="brand-kite">🪁</span><div><h1>Laythargone</h1><p>${t('tagline')}</p></div></div>${installBar()}`;
}

function placeWeather(l: LocationDef) {
  const w = serverInfo?.weather?.[l.id];
  if (!w) return `<small>🌬 ${l.windBase} km/h · ☀ ${l.tempC}°</small>`;
  return `<small class="live-wx" title="${t('live')}"><i></i>${weatherIcon(w)} ${w.temp}° · 🌬 ${w.wind} km/h</small>`;
}

function renderPlace() {
  const cards = LOCATIONS.map(
    (l) => `<button class="place${l.id === state.locationId ? ' sel' : ''}" data-place="${l.id}">
      <div class="place-thumb place-${l.scenery}"></div>
      <b>${esc(l.name)}</b><span class="my">${esc(l.nameMy)}</span>
      <small>📍 ${esc(l.area)}</small>
      ${placeWeather(l)}
    </button>`,
  ).join('');
  return shell(`${brand()}<h2>${t('pickPlace')}</h2><div class="places">${cards}</div>
    <div class="row-end"><button class="primary" data-act="toName">${t('next')} →</button></div>`, true);
}

function renderName() {
  const joining = state.joinCode ? `<p class="note">${t('joiningRoom', { code: esc(state.joinCode) })}</p>` : '';
  return shell(`${brand()}${joining}<h2>${t('yourName')}</h2>
    <input class="big-input" id="name" maxlength="16" placeholder="${t('namePh')}" value="${esc(state.name)}" autocomplete="nickname" />
    <div class="row-between">${state.joinCode ? '<span></span>' : `<button data-act="toPlace">← ${t('back')}</button>`}
    <button class="primary" data-act="toKite">${t('next')} →</button></div>`);
}

function swatches(which: 'primary' | 'secondary' | 'accent') {
  return PALETTE.map((c) => `<button class="swatch${state.kite[which] === c ? ' sel' : ''}" style="background:${c}" data-color="${which}:${c}" aria-label="${c}"></button>`).join('');
}

function renderKite() {
  const k = state.kite;
  const stats = stringStats(k.strength);
  const shapeNames: Record<string, string> = { fighter: 'Fighter', hexagon: 'Hexagon', diamond: 'Diamond', butterfly: 'Butterfly', bird: 'Bird', delta: 'Delta', star: 'Star', heart: 'Heart', fish: 'Fish', crescent: 'Crescent', rokkaku: 'Rokkaku', lotus: 'Lotus' };
  const patternNames: Record<string, string> = { quarters: 'Four blocks', cross: 'Cross', moon: 'Moon & drop', face: 'Face', rays: 'Rays', stripes: 'Stripes', spots: 'Spots', solid: 'Plain', checker: 'Checker', zigzag: 'Zigzag', peacock: 'Peacock', sun: 'Sun', stars: 'Stars', waves: 'Waves', halves: 'Halves', sash: 'Sash' };
  return shell(`<h2>${t('kiteSetup')}</h2>
    <div class="kite-builder">
      <div class="kite-preview"><canvas id="preview" width="320" height="400"></canvas><div class="kite-name">${esc(state.name)}</div></div>
      <div class="kite-opts">
        <label>${t('shape')}</label><div class="shapes">${SHAPES.map((s) => `<button class="shape-chip${k.shape === s ? ' sel' : ''}" data-shape="${s}"><canvas class="mini-kite" width="96" height="96" data-kite='${esc(JSON.stringify({ ...k, shape: s, pattern: k.shape === s ? k.pattern : SHAPE_DEFAULTS[s] }))}'></canvas><span>${shapeNames[s]}</span></button>`).join('')}</div>
        <label>${t('pattern')}</label><div class="chips">${PATTERNS.map((p) => `<button class="chip${k.pattern === p ? ' sel' : ''}" data-pattern="${p}">${patternNames[p]}</button>`).join('')}</div>
        <label>${t('colours')}</label><div class="swatches">${swatches('primary')}</div><div class="swatches">${swatches('secondary')}</div><div class="swatches">${swatches('accent')}</div>
        <label>${t('string')}</label>
        <input type="range" min="1" max="5" step="1" value="${k.strength}" id="strength" />
        <div class="string-stats"><span>💪 ${t('strength')} <b>${'●'.repeat(k.strength)}${'○'.repeat(5 - k.strength)}</b></span><span>🧵 ${t('maxLine')} <b>${stats.maxLine} m</b></span></div>
      </div>
    </div>
    ${state.editingKite ? `<div class="row-between"><button data-act="kiteCancel">← ${t('back')}</button><button class="primary" data-act="kiteSave">${t('kiteSave')} ✓</button></div>` : `<div class="row-between"><button data-act="toName">← ${t('back')}</button>${state.joinCode ? `<button class="primary" data-act="join">${t('joinCode', { code: esc(state.joinCode) })} →</button>` : `<button class="primary" data-act="toPlay">${t('play')} →</button>`}</div>`}`, true);
}

function roomStep(): Step {
  return state.room?.phase === 'ended' ? 'end' : state.room?.phase === 'playing' ? 'game' : 'lobby';
}

function optionRow(name: keyof typeof state.settings, values: number[], fmt: (v: number) => string) {
  return `<div class="chips">${values.map((v) => `<button class="chip${state.settings[name] === v ? ' sel' : ''}" data-set="${name}:${v}">${fmt(v)}</button>`).join('')}</div>`;
}

function botsPicker(on: boolean) {
  const opts: [boolean, Key][] = [[false, 'botsOffLabel'], [true, 'botsOnLabel']];
  return `<div class="chips">${opts.map(([v, k]) => `<button class="chip${on === v ? ' sel' : ''}" data-bots="${v ? 1 : 0}">${v ? '🤖' : '🙋'} ${t(k)}</button>`).join('')}</div>`;
}

function canStart(room: RoomInfo): boolean {
  if (room.settings.bots) return true;
  return (['blue', 'red'] as Team[]).every((team) => room.players.some((p) => !p.bot && p.team === team));
}

function teamPicker() {
  const opts: [Team | '', Key][] = [['', 'anyTeam'], ['blue', 'blue'], ['red', 'red']];
  return `<div class="chips">${opts.map(([v, k]) => `<button class="chip team-chip ${v}${(state.team ?? '') === v ? ' sel' : ''}" data-team="${v}">${t(k)}</button>`).join('')}</div>`;
}

function renderPlay() {
  const loc = findLocation(state.locationId);
  const err = state.error ? `<p class="error">${esc(state.error)}</p>` : '';
  return shell(`<h2>${t('play')} · ${esc(loc.name)}</h2>${err}
    <div class="practice-box"><span class="brand-kite">🎯</span><p><b>${t('practice')}</b>${t('practiceNote')}</p><button class="primary" data-act="practice">${t('practiceGo')}</button></div>
    <div class="practice-box solo-box"><span class="brand-kite">🤖</span><p><b>${t('solo')}</b>${t('soloNote')}</p><div class="chips">${BOT_LEVELS.map((l) => `<button class="chip${state.level === l ? ' sel' : ''}" data-level="${l}">${t(l)}</button>`).join('')}</div><button class="primary" data-act="solo">${t('soloGo')}</button></div>
    <div class="play-grid">
      <section>
        <h3>${t('createRoom')}</h3>
        <label>${t('teamSize')}</label>${optionRow('teamSize', TEAM_SIZES, (v) => `${v} v ${v}`)}
        <label>${t('target')}</label>${optionRow('targetCuts', TARGET_CUTS, (v) => `${v} ${t('cuts')}`)}
        <label>${t('time')}</label>${optionRow('duration', DURATIONS, (v) => `${v / 60} min`)}
        <label>${t('bots')}</label>${botsPicker(state.settings.bots)}
        <label>${t('team')}</label>${teamPicker()}
        <button class="primary full" data-act="create">${t('createRoom')}</button>
      </section>
      <section>
        <h3>${t('joinRoom')}</h3>
        <input class="big-input code" id="code" maxlength="4" placeholder="${t('codePh')}" value="${esc(state.joinCode)}" autocapitalize="characters" />
        <label>${t('team')}</label>${teamPicker()}
        <button class="primary full" data-act="join">${t('join')}</button>
      </section>
    </div>
    <div class="row-between"><button data-act="toKite">← ${t('back')}</button><span></span></div>`, true);
}

interface ServerInfo {
  ips: string[];
  port: number;
  httpsPort: number | null;
  weather?: Record<string, LiveWeather>;
}
const INFO_REFRESH_MS = 5 * 60 * 1000;
let serverInfo: ServerInfo | null = null;
function loadInfo() {
  fetch('/info')
    .then((r) => r.json())
    .then((info: ServerInfo) => {
      serverInfo = info;
      game.setWeather(info.weather ?? {});
      if (state.step === 'lobby' || state.step === 'place') render();
      renderVoice(true);
    })
    .catch(() => undefined);
}
loadInfo();
setInterval(loadInfo, INFO_REFRESH_MS);

function lanHost(): string {
  const h = location.hostname;
  return (h === 'localhost' || h === '127.0.0.1') && serverInfo?.ips[0] ? serverInfo.ips[0] : h;
}

function secureLink(code?: string): string | null {
  if (!serverInfo?.httpsPort) return null;
  return `https://${lanHost()}:${serverInfo.httpsPort}/${code ? `?room=${code}` : ''}`;
}

function shareLink(code: string) {
  const onGameServer = location.protocol === 'https:' || location.port === String(serverInfo?.port);
  const secure = onGameServer ? secureLink(code) : null;
  if (secure) return secure;
  return `${location.protocol}//${lanHost()}${location.port ? `:${location.port}` : ''}${location.pathname}?room=${code}`;
}

function renderLobby() {
  const room = state.room!;
  const loc = findLocation(room.settings.location);
  const isHost = room.hostId === state.me;
  const col = (team: Team) => {
    const members = room.players.filter((p) => p.team === team);
    const rows = members
      .map((p) => `<li data-pid="${p.id}" class="${p.id === state.me ? 'me' : ''}${voice.speaking.has(p.id) ? ' talking' : ''}"><canvas class="mini-kite" data-kite='${esc(JSON.stringify(p.kite))}' width="48" height="48"></canvas>${esc(p.name)}${p.id === room.hostId ? ' 👑' : ''}</li>`)
      .join('');
    const empty = Array.from({ length: Math.max(0, room.settings.teamSize - members.length) }, () => `<li class="empty">${room.settings.bots ? `🤖 ${t('bot')}` : `· ${t('open')}`}</li>`).join('');
    return `<div class="team-col ${team}"><h3 style="color:${TEAM_COLORS[team]}">${t(team)}</h3><ul>${rows}${empty}</ul></div>`;
  };
  return shell(`<h2>${t('lobby')} <span class="code-big">${room.code}</span></h2>
    <p class="note">${t('roomPlace')}: <b>${esc(loc.name)}</b> · ${esc(loc.nameMy)} · ${room.settings.teamSize} v ${room.settings.teamSize} · ${t('firstTo', { n: room.settings.targetCuts })} · ${room.settings.duration / 60} min</p>
    <div class="share"><span>${t('share')}</span><input readonly value="${esc(shareLink(room.code))}" id="share" /><button data-act="copy">${t('copy')}</button></div>
    <div class="teams">${col('blue')}${col('red')}</div>
    <p class="note lobby-rule">${t(room.settings.bots ? 'botsFill' : 'botsOff')}${canStart(room) ? '' : ` <b>${t('needBothTeams')}</b>`}</p>
    <div class="lobby-tools">${isHost ? botsPicker(room.settings.bots) : ''}<div class="voice-slot"></div></div>
    <div class="row-between"><button data-act="leave">${t('leave')}</button>
      <div class="row-gap"><button data-act="editKite">🪁 ${t('changeKite')}</button><button data-act="switch">⇄ ${t('switchTeam')}</button>
      ${isHost ? `<button class="primary" data-act="start"${canStart(room) ? '' : ' disabled'}>${t('start')} 🪁</button>` : `<span class="wait">${t('waitHost')}</span>`}</div></div>`, true);
}

function renderEnd() {
  const room = state.room!;
  const isHost = room.hostId === state.me;
  const title = room.winner === 'draw' ? t('draw') : t('win', { team: t(room.winner as Team) });
  const byId = new Map(state.board.map((b) => [b.id, b]));
  const col = (team: Team) => {
    const rows = room.players
      .filter((p) => p.team === team)
      .sort((a, b) => (byId.get(b.id)?.points ?? 0) - (byId.get(a.id)?.points ?? 0))
      .map((p) => `<li${p.id === state.me ? ' class="me"' : ''}><span>${esc(p.name)}${p.bot ? ' 🤖' : ''}</span><b>✂ ${byId.get(p.id)?.cuts ?? 0}</b><small>${byId.get(p.id)?.points ?? 0}</small></li>`)
      .join('');
    return `<div class="team-col ${team}"><h3 style="color:${TEAM_COLORS[team]}">${t(team)}</h3><ul class="results">${rows}</ul></div>`;
  };
  return shell(`<h2 class="end-title ${room.winner}">${title}</h2>
    <div class="teams">${col('blue')}${col('red')}</div>
    <div class="voice-slot"></div>
    <div class="row-between"><button data-act="leave">${t('leave')}</button>
    <div class="row-gap"><button data-act="editKite">🪁 ${t('changeKite')}</button>
    ${isHost ? `<button class="primary" data-act="rematch"${canStart(room) ? '' : ' disabled'}>${t('rematch')} 🪁</button>` : `<span class="wait">${t('waitHost')}</span>`}</div></div>`, true);
}

function canSwitchNow(room: RoomInfo): boolean {
  const me = room.players.find((p) => p.id === state.me);
  if (!me || room.settings.practice || room.settings.solo) return false;
  const other: Team = me.team === 'blue' ? 'red' : 'blue';
  if (room.players.filter((p) => !p.bot && p.team === other).length >= room.settings.teamSize) return false;
  return room.settings.bots || room.players.some((p) => !p.bot && p.team === me.team && p.id !== me.id);
}

function switchRow(): string {
  const room = state.room;
  if (!room || room.phase !== 'playing' || room.settings.practice || room.settings.solo) return '';
  const me = room.players.find((p) => p.id === state.me);
  if (!me) return '';
  const other: Team = me.team === 'blue' ? 'red' : 'blue';
  const ok = canSwitchNow(room);
  return `<label>${t('team')}</label><div class="switch-row"><button data-act="switch"${ok ? '' : ' disabled'}>⇄ ${t('switchTo', { team: t(other) })}</button>${ok ? '' : `<small class="note">${t('switchBlocked')}</small>`}</div>`;
}

function renderMenu() {
  return `<div class="panel menu">${langToggle()}<h2>${t('menu')}</h2>${switchRow()}
    <div class="help-list"><b>${t('controls')}</b><div>${t('help1')}</div><div>${t('help2')}</div><div>${t('help3')}</div><div>${t('help4')}</div></div>
    <label>${t('graphics')}</label><div class="chips">${(['auto', 'high', 'low'] as const).map((g) => `<button class="chip${game.gfx === g ? ' sel' : ''}" data-gfx="${g}">${t(g === 'auto' ? 'gfxAuto' : g === 'high' ? 'gfxHigh' : 'gfxLow')}</button>`).join('')}</div>
    <div class="chips"><button class="chip${statsOn ? ' sel' : ''}" data-act="stats">📊 ${t('stats')}</button></div>
    <div class="row-between"><button data-act="leave">${t('leave')}</button><button class="primary" data-act="resume">${t('resume')}</button></div></div>`;
}

function render() {
  game.inputEnabled = !state.menuOpen;
  const inGame = state.step === 'game';
  hudEl.hidden = !inGame;
  document.body.classList.toggle('in-game', inGame);
  let html = '';
  switch (state.step) {
    case 'place':
      html = renderPlace();
      break;
    case 'name':
      html = renderName();
      break;
    case 'kite':
      html = renderKite();
      break;
    case 'play':
      html = renderPlay();
      break;
    case 'lobby':
      html = renderLobby();
      break;
    case 'end':
      html = renderEnd();
      break;
    case 'game':
      html = state.menuOpen ? renderMenu() : '';
      break;
  }
  if (screens.contains(voiceEl)) document.body.append(voiceEl);
  screens.innerHTML = html + iosHelp();
  screens.className = html ? 'open' : '';
  const slot = screens.querySelector('.voice-slot');
  if (slot) slot.append(voiceEl);
  renderVoice();
  const preview = document.getElementById('preview') as HTMLCanvasElement | null;
  if (preview) drawKitePreview(preview, state.kite);
  screens.querySelectorAll<HTMLCanvasElement>('canvas.mini-kite').forEach((c) => drawKitePreview(c, sanitizeKite(JSON.parse(c.dataset.kite!))));
  const nameInput = document.getElementById('name') as HTMLInputElement | null;
  if (nameInput) {
    nameInput.focus();
    nameInput.oninput = () => (state.name = nameInput.value);
    nameInput.onkeydown = (e) => {
      if (e.key === 'Enter') act('toKite');
    };
  }
  const code = document.getElementById('code') as HTMLInputElement | null;
  if (code) {
    code.oninput = () => (state.joinCode = code.value.toUpperCase());
    code.onkeydown = (e) => {
      if (e.key === 'Enter') act('join');
    };
  }
  const strength = document.getElementById('strength') as HTMLInputElement | null;
  if (strength) strength.oninput = () => updateKite({ strength: Number(strength.value) });
}

function updateKite(patch: Partial<KiteConfig>) {
  state.kite = sanitizeKite({ ...state.kite, ...patch });
  localStorage.setItem('kite', JSON.stringify(state.kite));
  render();
}

function settings(): RoomSettings {
  return { location: state.locationId, ...state.settings };
}

function act(action: string) {
  switch (action) {
    case 'install':
      if (installEvent) {
        const ev = installEvent;
        void ev.prompt().then(() => ev.userChoice).then(() => {
          installEvent = null;
          render();
        });
      } else if (isIOS) {
        iosHelpOpen = true;
        render();
      }
      break;
    case 'installHide':
      localStorage.setItem(INSTALL_HIDE_KEY, '1');
      render();
      break;
    case 'iosClose':
      iosHelpOpen = false;
      render();
      break;
    case 'lang':
      setLang(getLang() === 'en' ? 'my' : 'en');
      render();
      if (state.room && state.step === 'game') game.hud.mount(state.room, state.me);
      break;
    case 'toPlace':
      go('place');
      break;
    case 'toName':
      localStorage.setItem('location', state.locationId);
      go('name');
      break;
    case 'toKite':
      state.name = state.name.trim().slice(0, 16);
      if (!state.name) {
        (document.getElementById('name') as HTMLInputElement)?.classList.add('shake');
        return;
      }
      localStorage.setItem('name', state.name);
      go('kite');
      break;
    case 'toPlay':
      go('play');
      break;
    case 'practice':
      net.send({ t: 'create', name: state.name, kite: state.kite, settings: { ...settings(), practice: true }, team: 'blue' });
      break;
    case 'solo':
      localStorage.setItem('level', state.level);
      net.send({ t: 'create', name: state.name, kite: state.kite, settings: { ...settings(), solo: state.level }, team: 'blue' });
      break;
    case 'create':
      net.send({ t: 'create', name: state.name, kite: state.kite, settings: settings(), team: state.team });
      break;
    case 'join':
      if (state.joinCode.length !== 4) {
        (document.getElementById('code') as HTMLInputElement)?.classList.add('shake');
        return;
      }
      net.send({ t: 'join', code: state.joinCode, name: state.name, kite: state.kite, team: state.team });
      break;
    case 'copy': {
      const input = document.getElementById('share') as HTMLInputElement;
      const done = () => {
        const btn = screens.querySelector('[data-act="copy"]');
        if (btn) btn.textContent = t('copied');
      };
      if (navigator.clipboard) navigator.clipboard.writeText(input.value).then(done, () => (input.select(), document.execCommand('copy'), done()));
      else (input.select(), document.execCommand('copy'), done());
      break;
    }
    case 'switch':
      net.send({ t: 'switch' });
      if (state.menuOpen) {
        state.menuOpen = false;
        render();
      }
      break;
    case 'start':
      net.send({ t: 'start' });
      break;
    case 'stats':
      setStats(!statsOn);
      render();
      break;
    case 'editKite':
      state.editingKite = true;
      state.kiteBefore = state.kite;
      go('kite');
      break;
    case 'kiteSave':
      net.send({ t: 'kite', kite: state.kite });
      state.editingKite = false;
      go(roomStep());
      break;
    case 'kiteCancel':
      state.editingKite = false;
      if (state.kiteBefore) {
        state.kite = state.kiteBefore;
        localStorage.setItem('kite', JSON.stringify(state.kite));
      }
      go(roomStep());
      break;
    case 'rematch':
      net.send({ t: 'rematch' });
      break;
    case 'resume':
      state.menuOpen = false;
      render();
      break;
    case 'leave':
      saveSession(null);
      voiceWasOn = false;
      voice.disable();
      net.send({ t: 'leave' });
      state.room = null;
      state.menuOpen = false;
      state.joinCode = '';
      history.replaceState(null, '', location.pathname);
      game.leaveRoom();
      game.setLocation(findLocation(state.locationId), []);
      go('play');
      break;
  }
}

screens.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!el) return;
  const d = el.dataset;
  if (d.act) return act(d.act);
  if (d.place) {
    state.locationId = d.place;
    game.setLocation(findLocation(d.place), []);
    return render();
  }
  if (d.shape) return updateKite({ shape: d.shape as KiteConfig['shape'], pattern: SHAPE_DEFAULTS[d.shape as KiteConfig['shape']] });
  if (d.pattern) return updateKite({ pattern: d.pattern as KiteConfig['pattern'] });
  if (d.color) {
    const [which, c] = d.color.split(':');
    return updateKite({ [which]: c });
  }
  if (d.set) {
    const [k, v] = d.set.split(':');
    (state.settings as unknown as Record<string, number>)[k] = Number(v);
    return render();
  }
  if (d.gfx) {
    game.setGfx(d.gfx as Gfx);
    return render();
  }
  if (d.bots !== undefined) {
    const on = d.bots === '1';
    if (state.step === 'lobby') net.send({ t: 'bots', on });
    else state.settings.bots = on;
    return render();
  }
  if (d.level) {
    state.level = d.level as BotLevel;
    return render();
  }
  if (d.team !== undefined) {
    state.team = (d.team || undefined) as Team | undefined;
    return render();
  }
});

game.hud.onMenu = () => {
  state.menuOpen = true;
  render();
};
game.onState = (s) => {
  if (state.step === 'game') net.sendNow({ t: 'state', ...s });
};
game.onInput = (input) => {
  if (state.step === 'game' && !state.menuOpen) net.sendNow({ t: 'input', ...input });
  else if (state.step === 'game') net.sendNow({ t: 'input', steer: 0, pull: false, letOut: false });
};

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.step === 'game') {
    state.menuOpen = !state.menuOpen;
    render();
  }
});

net.on((msg) => {
  voice.handle(msg);
  switch (msg.t) {
    case 'joined':
      state.me = msg.you;
      saveSession({ code: msg.code, id: msg.you, token: msg.token, at: Date.now() });
      history.replaceState(null, '', `?room=${msg.code}`);
      if (resumeUntil) {
        clearTimeout(resumeTimer);
        resumeUntil = 0;
        showReconnecting(false);
        if (voiceWasOn) void voice.enable();
        voiceWasOn = false;
      }
      break;
    case 'resume-failed':
      if (state.room || resumeUntil) giveUp();
      else saveSession(null);
      break;
    case 'room': {
      const prevPhase = state.room?.phase;
      state.room = msg.room;
      voice.refreshTeams();
      if (!state.me) break;
      game.enterRoom(msg.room, state.me);
      const phase = msg.room.phase;
      if (phase !== 'playing' && state.editingKite) break;
      if (phase === 'playing') {
        state.editingKite = false;
        if (state.step !== 'game') go('game');
      } else if (phase === 'ended') {
        go('end');
      } else if (phase === 'lobby' && (state.step !== 'lobby' || prevPhase !== 'lobby')) {
        go('lobby');
      } else if (state.step === 'lobby') render();
      break;
    }
    case 'pong':
      if (pingSentAt) pingMs = Math.round(performance.now() - pingSentAt);
      break;
    case 'snap':
      if (msg.board) state.board = msg.board;
      game.applySnapshot(msg);
      break;
    case 'cut':
      game.onCut(msg);
      break;
    case 'error':
      state.step = 'play';
      state.error = msg.message;
      render();
      state.error = '';
      break;
  }
});

net.onClose = () => {
  if (voice.status === 'on') voiceWasOn = true;
  voice.disable();
  if (state.room && session) {
    startResume();
    return;
  }
  if (state.room) {
    state.room = null;
    game.leaveRoom();
    state.error = t('disconnected');
    state.step = 'play';
    render();
    state.error = '';
  }
};

net.onOpen = () => {
  if (resumeUntil && session) net.sendNow({ t: 'resume', code: session.code, id: session.id, token: session.token });
};

setInterval(() => {
  if (!state.room || state.reconnecting) return;
  if (session) session.at = Date.now();
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  if (net.open) {
    pingSentAt = performance.now();
    net.sendNow({ t: 'ping' });
    if (performance.now() - net.lastMessageAt > WATCHDOG_MS) net.drop();
  }
}, 2000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.room) return;
  if (!net.open || performance.now() - net.lastMessageAt > WATCHDOG_MS) net.drop();
});

{
  const stored = storedSession();
  if (stored && (!state.joinCode || stored.code === state.joinCode)) {
    session = stored;
    resumeUntil = Date.now() + 8000;
    tryResume();
  }
}

let voiceKey = '';
function renderVoice(force = false) {
  const visible = !!state.room && ['lobby', 'game', 'end'].includes(state.step) && !state.menuOpen;
  const key = `${visible}|${voice.status}|${getLang()}|${secureLink() ?? ''}`;
  if (force || key !== voiceKey) {
    voiceKey = key;
    voiceEl.hidden = !visible;
    voiceEl.innerHTML = visible ? voiceMarkup() : '';
    const ptt = voiceEl.querySelector<HTMLElement>('[data-v="ptt"]');
    if (ptt) {
      ptt.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (voice.openMic) return voice.setOpenMic(false);
        ptt.setPointerCapture(e.pointerId);
        voice.setTalking(true);
      });
      const stop = () => voice.setTalking(false);
      ptt.addEventListener('pointerup', stop);
      ptt.addEventListener('pointercancel', stop);
      ptt.addEventListener('lostpointercapture', stop);
      ptt.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }
  voiceEl.querySelector('[data-v="ptt"]')?.classList.toggle('active', voice.talking);
  voiceEl.querySelector('[data-v="open"]')?.classList.toggle('sel', voice.openMic);
  voiceEl.querySelector('.voice-hint b')?.replaceChildren(voice.openMic ? t('voiceOpenOn') : voice.talking ? t('voiceLive') : matchMedia('(pointer: coarse)').matches ? t('voiceHoldTouch') : t('voiceHold'));
  voiceEl.querySelector('[data-v="team"]')?.classList.toggle('sel', voice.channel === 'team');
  voiceEl.querySelector('[data-v="team"] span')?.replaceChildren(t(voice.teamless ? 'voiceAll' : 'voiceTeam'));
  voiceEl.querySelector('[data-v="near"]')?.classList.toggle('sel', voice.channel === 'near');
  const names = [...voice.speaking].map((id) => state.room?.players.find((p) => p.id === id)?.name).filter(Boolean);
  const speakingEl = voiceEl.querySelector('.voice-speaking');
  if (speakingEl) speakingEl.textContent = names.length ? `🔊 ${names.join(', ')}` : '';
  screens.querySelectorAll<HTMLElement>('[data-pid]').forEach((li) => li.classList.toggle('talking', voice.speaking.has(li.dataset.pid!)));
  game.setSpeaking(voice.speaking);
}

function voiceMarkup(): string {
  switch (voice.status) {
    case 'unsupported': {
      const link = secureLink(state.room?.code);
      return `<div class="voice-card"><div class="voice-note">🔇 ${t('voiceNeedsHttps')}${link ? `<br><a href="${esc(link)}">${esc(link)}</a>` : ''}</div></div>`;
    }
    case 'starting':
      return `<div class="voice-card"><div class="voice-note">🎙 ${t('voiceStarting')}</div></div>`;
    case 'on':
      return `<div class="voice-card on">
        <button class="ptt" data-v="ptt" aria-label="${t('voiceHold')}">🎙</button>
        <div class="voice-side">
          <div class="seg"><button data-v="team">📻 <span>${t('voiceTeam')}</span></button><button data-v="near">📍 <span>${t('voiceNear')}</span></button></div>
          <button class="open-mic" data-v="open" title="${t('voiceOpen')}">📢 <span>${t('voiceOpen')}</span></button>
          <div class="voice-hint"><b></b><span class="voice-speaking"></span></div>
        </div>
        <button class="voice-x" data-v="off" aria-label="${t('voiceOff')}" title="${t('voiceOff')}">✕</button>
      </div>`;
    default:
      return `<div class="voice-card"><button class="voice-join" data-v="join">🎙 ${t('voiceJoin')}</button>${voice.status === 'blocked' ? `<div class="voice-note">${t('voiceBlocked')}</div>` : ''}</div>`;
  }
}

voiceEl.addEventListener('click', (e) => {
  const v = (e.target as HTMLElement).closest<HTMLElement>('[data-v]')?.dataset.v;
  if (v === 'join') void voice.enable();
  else if (v === 'off') voice.disable();
  else if (v === 'open') voice.setOpenMic(!voice.openMic);
  else if (v === 'team' || v === 'near') voice.setChannel(v);
});

const typing = (e: KeyboardEvent) => (e.target as HTMLElement)?.tagName === 'INPUT';
window.addEventListener('keydown', (e) => {
  if (typing(e) || e.repeat) return;
  if (e.code === 'KeyV') voice.setTalking(true);
  if (e.code === 'KeyM' && voice.status === 'on') voice.setOpenMic(!voice.openMic);
  if (e.code === 'KeyB') voice.setChannel(voice.channel === 'team' ? 'near' : 'team');
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyV') voice.setTalking(false);
});
window.addEventListener('blur', () => voice.setTalking(false));
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
  const target = e.target as HTMLElement;
  if (target.closest('input, textarea, button, select')) return;
  if (!screens.classList.contains('open')) return;
  const buttons = screens.querySelectorAll<HTMLButtonElement>('.panel > .row-between .primary:not([disabled]), .panel > .row-end .primary:not([disabled])');
  const main = buttons[buttons.length - 1];
  if (!main) return;
  e.preventDefault();
  main.click();
});
setInterval(() => voice.updateGains(state.step === 'game'), 100);
if (params.has('debug')) Object.assign(window, { game, voice, sfx, net });


if (state.joinCode) {
  state.step = 'name';
}
game.setLocation(findLocation(state.locationId), []);
net.connect();
render();

if ('serviceWorker' in navigator && import.meta.env.PROD && window.isSecureContext && location.hostname !== 'localhost') {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}

let pingSentAt = 0;
let pingMs = 0;
let statsOn = params.has('stats') || params.has('debug') || localStorage.getItem('stats') === '1';
let statsTimer = 0;
const statsEl = document.createElement('div');
statsEl.id = 'stats';
document.body.append(statsEl);

function setStats(on: boolean) {
  statsOn = on;
  localStorage.setItem('stats', on ? '1' : '0');
  clearInterval(statsTimer);
  statsEl.hidden = !on;
  if (!on) return;
  let last = performance.now();
  let lastBytes = net.bytesIn;
  game.perf.frames = 0;
  game.perf.worstMs = 0;
  statsTimer = window.setInterval(() => {
    const now = performance.now();
    const secs = (now - last) / 1000;
    const fps = Math.round(game.perf.frames / secs);
    const info = game.renderer.info.render;
    const kbs = (net.bytesIn - lastBytes) / 1024 / secs;
    statsEl.textContent = `${fps} fps · worst ${Math.round(game.perf.worstMs)} ms · ${info.calls} draws · ${Math.round(info.triangles / 1000)}k tris · ${game.renderer.getPixelRatio()}x ${game.gfx}${game.lowMode ? '→smooth' : ''} · ↓ ${kbs.toFixed(1)} KB/s${pingMs ? ` · ping ${pingMs} ms` : ''}`;
    game.perf.frames = 0;
    game.perf.worstMs = 0;
    last = now;
    lastBytes = net.bytesIn;
  }, 1000);
}
setStats(statsOn);
