import './style.css';
import {
  DEFAULT_KITE,
  DURATIONS,
  COUNTRIES,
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
  type Country,
  type KiteConfig,
  type LocationDef,
  type Team,
} from '../../shared/config.ts';
import { BOT_LEVELS } from '../../shared/protocol.ts';
import type { BotLevel, LeaderLine, LiveWeather, Profile, RoomInfo, RoomSettings, ScoreLine } from '../../shared/protocol.ts';
import { weatherIcon } from '../../shared/weather.ts';
import * as sfx from './sfx.ts';
import { Game, resetTips, type Gfx } from './game.ts';
import { getLang, LANGS, setLang, t, type Key, type Lang } from './i18n.ts';
import { isSoundOn, setSound } from './sfx.ts';
import { activeEvent, EVENTS, type FestivalEvent } from '../../shared/events.ts';
import { fieldFacing, windDifficulty } from '../../shared/sim.ts';
import { MAX_GAME_WIND, MIN_GAME_WIND } from '../../shared/weather.ts';

import { drawKitePreview } from './kiteArt.ts';
import { Net } from './net.ts';
import { drawShareCard } from './shareCard.ts';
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
  onChange: () => {
    game.voiceOn = voice.status === 'on';
    renderVoice();
  },
});

const inTab = (l: LocationDef) => state.country === 'all' || l.country === state.country;

function savedCountry(): Country | 'all' {
  const saved = localStorage.getItem('country');
  if (saved === 'all' || COUNTRIES.some((c) => c.id === saved)) return saved as Country | 'all';
  return getLang() === 'th' ? 'th' : 'all';
}

const params = new URLSearchParams(location.search);
const state = {
  step: 'place' as Step,
  locationId: localStorage.getItem('location') || (getLang() === 'th' ? 'sanamluang' : LOCATIONS[0].id),
  name: localStorage.getItem('name') || '',
  kite: sanitizeKite(JSON.parse(localStorage.getItem('kite') || 'null') ?? DEFAULT_KITE),
  joinCode: (params.get('room') || '').toUpperCase(),
  team: undefined as Team | undefined,
  editingKite: false,
  placePick: false,
  country: savedCountry(),
  mode: null as Mode | null,
  friendsTab: 'create' as 'create' | 'join',
  kiteTab: 'shape' as KiteTab,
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
  slot?: number;
}

let tipsNote = false;

function makePid(): string {
  const saved = localStorage.getItem('pid');
  if (saved && /^[a-f0-9]{16,32}$/.test(saved)) return saved;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem('pid', id);
  return id;
}
const PID = navigator.webdriver ? undefined : makePid();
let profile: Profile | null = null;
let board: { place: string; week: string; top: LeaderLine[] } | null = null;
let boardOpen = false;

const SESSION_KEY = 'session';
const RESUME_WINDOW_MS = 30_000;
const WATCHDOG_MS = 6_000;
let session: Session | null = null;
let resumeUntil = 0;
let resumeTimer = 0;
let voiceWasOn = false;
let voiceHadMic = false;

const SERVER_ERRORS: Record<string, Key> = { 'Room is full': 'errFull', 'Room not found': 'errNotFound', 'One-player match': 'errSolo' };

function serverError(message: string): string {
  const key = SERVER_ERRORS[message];
  return key ? t(key) : message;
}

function saveSession(s: Session | null) {
  session = s;
  net.slot = s?.slot ?? null;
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

let updateReady = false;

function applyUpdate() {
  showReconnecting(true);
  reconnectEl.querySelector('b')?.replaceChildren(t('updating'));
  reconnectEl.querySelector('span')?.replaceChildren('');
  saveSession(null);
  setTimeout(() => location.reload(), 600);
}

function go(step: Step) {
  if (step === 'play' && updateReady) return applyUpdate();
  if (step !== 'play') state.mode = null;
  if (step === 'play' && PID) net.send({ t: 'profile', pid: PID });
  state.step = step;
  state.error = '';
  render();
}

const FS_ENTER = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const FS_EXIT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
const fsIcon = () => (document.fullscreenElement ? FS_EXIT : FS_ENTER);

function fsButton() {
  if (!document.fullscreenEnabled) return '';
  return `<button class="fs-btn fs-toggle" data-act="fullscreen" aria-label="${t('fullscreen')}" title="${t('fullscreen')} (F)">${fsIcon()}</button>`;
}

function toggleFullscreen() {
  if (!document.fullscreenEnabled) return;
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => undefined);
    return;
  }
  void document.documentElement
    .requestFullscreen({ navigationUI: 'hide' })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => undefined);
}

document.addEventListener('fullscreenchange', () => {
  document.querySelectorAll<HTMLElement>('.fs-toggle').forEach((b) => (b.innerHTML = fsIcon()));
});

function langToggle() {
  return `<button class="lang settings-btn" data-act="settings" aria-label="${t('settings')}" title="${t('settings')}">⚙ <span>${LANGS.find(([l]) => l === getLang())![1]}</span></button>`;
}

function settingsBody(): string {
  const chip = (on: boolean, attrs: string, label: string) => `<button class="chip${on ? ' sel' : ''}" ${attrs}>${label}</button>`;
  return `<label>🌐 ${t('language')}</label><div class="chips">${LANGS.map(([l, name]) => chip(getLang() === l, `data-lang="${l}"`, name)).join('')}</div>
    <label>🖥 ${t('display')}</label><div class="chips">${(['auto', 'high', 'low'] as const).map((g) => chip(game.gfx === g, `data-gfx="${g}"`, t(g === 'auto' ? 'gfxAuto' : g === 'high' ? 'gfxHigh' : 'gfxLow'))).join('')}</div>
    <div class="chips stats-chip">${document.fullscreenEnabled ? chip(!!document.fullscreenElement, 'data-act="fullscreen"', `⛶ ${t('fullscreen')}`) : ''}${chip(statsOn, 'data-act="stats"', `📊 ${t('stats')}`)}</div>
    <label>🔊 ${t('sound')}</label><div class="chips">${chip(isSoundOn(), 'data-sound="1"', t('soundOn'))}${chip(!isSoundOn(), 'data-sound="0"', t('soundOff'))}</div>
    <label>💡 ${t('help')}</label><div class="chips"><button class="chip" data-act="tipsAgain">${t('tipsAgain')}</button></div>${tipsNote ? `<p class="note">${t('tipsReset')}</p>` : ''}`;
}

let settingsOpen = false;

function settingsModal(): string {
  if (!settingsOpen) return '';
  return modal({ title: `⚙ ${t('settings')}`, cls: 'settings-modal', body: settingsBody(), foot: `<span></span><button class="primary" data-act="closeModal">${t('gotIt')}</button>` });
}

let shownStep = '';

interface Sheet {
  title: string;
  body: string;
  foot?: string;
  wide?: boolean;
  cls?: string;
}

function shell(o: Sheet) {
  const enter = shownStep !== state.step;
  shownStep = state.step;
  return `<div class="panel${o.wide ? ' wide' : ''}${o.cls ? ` ${o.cls}` : ''}${enter ? ' enter' : ''}">
    <header class="panel-head"><h2>${o.title}</h2><div class="head-tools">${fsButton()}${langToggle()}</div></header>
    <div class="panel-body">${o.body}</div>
    ${o.foot ? `<footer class="panel-foot">${o.foot}</footer>` : ''}
  </div>`;
}

function modal(o: Sheet) {
  return `<div class="modal-back" data-close="1"><div class="panel modal${o.cls ? ` ${o.cls}` : ''}" role="dialog" aria-modal="true">
    <header class="panel-head"><h2>${o.title}</h2><button class="modal-x" data-act="closeModal" aria-label="${t('close')}">✕</button></header>
    <div class="panel-body">${o.body}</div>
    ${o.foot ? `<footer class="panel-foot">${o.foot}</footer>` : ''}
  </div></div>`;
}

const btn = (act: string, icon: string, label: string, extra = '') => `<button data-act="${act}" class="act-btn"${extra} title="${label}"><span class="act-icon">${icon}</span><span class="act-label">${label}</span></button>`;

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
  return `<span class="brand"><span class="brand-kite">🪁</span><span><span class="brand-name">Laythargone</span><small>${t('tagline')}</small></span></span>`;
}

function difficultyChip(l: LocationDef, w: LiveWeather | undefined) {
  const kmh = Math.min(MAX_GAME_WIND, Math.max(MIN_GAME_WIND, w ? w.wind : l.windBase));
  const share = w ? Math.sin(((w.dir + 180 - fieldFacing(l.facing, w.dir)) * Math.PI) / 180) : 0;
  const d = windDifficulty(kmh, share);
  const [icon, key]: [string, Key] = d === 'easy' ? ['🍃', 'diffEasy'] : d === 'medium' ? ['🌬', 'diffMedium'] : ['💨', 'diffHard'];
  return `<span class="diff-chip ${d}">${icon} ${t(key)}</span>`;
}

function placeWeather(l: LocationDef) {
  const w = serverInfo?.weather?.[l.id];
  const chip = difficultyChip(l, w);
  if (!w) return `<small>🌬 ${l.windBase} km/h · ☀ ${l.tempC}°</small>${chip}`;
  return `<small class="live-wx" title="${t('live')}"><i></i>${weatherIcon(w)} ${w.temp}° · 🌬 ${w.wind} km/h</small>${chip}`;
}

const OSM_CREDIT = 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

const EVENT = activeEvent();
const unlocked: string[] = JSON.parse(localStorage.getItem('unlocked') || '[]');
if (EVENT && !unlocked.includes(EVENT.pattern)) {
  unlocked.push(EVENT.pattern);
  localStorage.setItem('unlocked', JSON.stringify(unlocked));
}
const eventName = (e: FestivalEvent) => e.name[getLang()];

function eventBanner(): string {
  if (!EVENT) return '';
  const place = findLocation(EVENT.place);
  return `<div class="event-banner"><span class="ev-icon">${EVENT.icon}</span><div><b>${esc(eventName(EVENT))}</b><small>${t('eventUnlocked', { pattern: PATTERN_NAMES[EVENT.pattern] })} · ${t('eventFeatured', { place: state.step === 'place' ? `<button class="link-btn" data-place="${place.id}">${esc(place.name)}</button>` : esc(place.name) })}</small></div></div>`;
}

if (!inTab(findLocation(state.locationId))) state.country = 'all';

const PLACE_ORDER = [...LOCATIONS].sort(() => Math.random() - 0.5).sort((a, b) => Number(b.id === EVENT?.place) - Number(a.id === EVENT?.place));

function countryTabs(): string {
  const tab = (id: string, label: string) => `<button class="chip${state.country === id ? ' sel' : ''}" data-country="${id}">${label}</button>`;
  return `<div class="chips country-tabs">${tab('all', `🌏 ${t('allCountries')}`)}${COUNTRIES.map((c) => tab(c.id, `${c.flag} ${countryName(c.id)}`)).join('')}</div>`;
}

const countryName = (id: Country) => t(id === 'mm' ? 'countryMm' : 'countryTh');


const areaText = (l: LocationDef) => ((getLang() === 'th' && l.country === 'th') || (getLang() === 'my' && l.country === 'mm') ? l.areaLocal : l.area);

function placeCards(selected: string, pinSelected = false) {
  return PLACE_ORDER.filter((l) => inTab(l) || (pinSelected && l.id === selected)).map(
    (l) => `<button class="place${l.id === selected ? ' sel' : ''}" data-place="${l.id}">
      <div class="place-thumb place-${l.thumb ?? l.scenery}"></div>
      <b>${esc(l.name)}</b><span class="local ${l.country}">${esc(l.nameLocal)}</span>
      <small>📍 ${esc(areaText(l))}</small>
      ${placeWeather(l)}
      ${l.id === EVENT?.place ? `<span class="diff-chip featured">${EVENT.icon} ${t('featured')}</span>` : ''}
    </button>`,
  ).join('');
}

function placePicker(): string {
  if (!state.placePick || !state.room) return '';
  return modal({
    title: `📍 ${t('changePlace')}`,
    cls: 'place-modal',
    body: `${countryTabs()}<div class="places">${placeCards(state.room.settings.location, true)}</div>`,
    foot: `<button data-act="closeModal">${t('cancel')}</button><span class="foot-note">${t('changePlaceNote')}</span>`,
  });
}

function renderPlace() {
  const cards = placeCards(state.locationId);
  const loc = findLocation(state.locationId);
  return shell({
    title: brand(),
    wide: true,
    cls: 'place-sheet',
    body: `${installBar()}${eventBanner()}<h3 class="section-title">${t('pickPlace')}</h3>${countryTabs()}<div class="places">${cards}</div><p class="osm-credit">${OSM_CREDIT}</p>`,
    foot: `<span class="foot-note">📍 <b>${esc(loc.name)}</b></span><button class="primary" data-act="toName">${t('next')} →</button>`,
  });
}

function renderName() {
  const joining = state.joinCode ? `<p class="note">${t('joiningRoom', { code: esc(state.joinCode) })}</p>` : '';
  return shell({
    title: t('yourName'),
    body: `${joining}<input class="big-input" id="name" maxlength="16" placeholder="${t('namePh')}" value="${esc(state.name)}" autocomplete="nickname" />`,
    foot: `${state.joinCode ? '<span></span>' : `<button data-act="toPlace">← ${t('back')}</button>`}<button class="primary" data-act="toKite">${t('next')} →</button>`,
  });
}

function swatches(which: 'primary' | 'secondary' | 'accent') {
  return PALETTE.map((c) => `<button class="swatch${state.kite[which] === c ? ' sel' : ''}" style="background:${c}" data-color="${which}:${c}" aria-label="${c}"></button>`).join('');
}

const KITE_TABS = ['shape', 'pattern', 'colours', 'string'] as const;
type KiteTab = (typeof KITE_TABS)[number];

const PATTERN_NAMES: Record<string, string> = { quarters: 'Four blocks', cross: 'Cross', moon: 'Moon & drop', face: 'Face', rays: 'Rays', stripes: 'Stripes', spots: 'Spots', solid: 'Plain', checker: 'Checker', zigzag: 'Zigzag', peacock: 'Peacock', sun: 'Sun', stars: 'Stars', waves: 'Waves', halves: 'Halves', sash: 'Sash', fireworks: 'Fireworks', water: 'Thingyan water', lantern: 'Lanterns', balloon: 'Fire balloons', chula: 'Chula star' };

function patternChip(p: string, sel: boolean): string {
  const fest = EVENTS.find((e) => e.pattern === p);
  if (fest && !unlocked.includes(p)) return `<button class="chip locked" disabled title="${esc(t('unlocksDuring', { event: eventName(fest) }))}">🔒 ${PATTERN_NAMES[p]}</button>`;
  return `<button class="chip${sel ? ' sel' : ''}${fest ? ' festival' : ''}" data-pattern="${p}">${fest ? `${fest.icon} ` : ''}${PATTERN_NAMES[p]}</button>`;
}

function renderKite() {
  const k = state.kite;
  const stats = stringStats(k.strength);
  const shapeNames: Record<string, string> = { fighter: 'Fighter', hexagon: 'Hexagon', diamond: 'Diamond', butterfly: 'Butterfly', bird: 'Bird', delta: 'Delta', star: 'Star', heart: 'Heart', fish: 'Fish', crescent: 'Crescent', rokkaku: 'Rokkaku', lotus: 'Lotus' };
  const sec = (tab: KiteTab, html: string) => `<section class="ksec${state.kiteTab === tab ? ' on' : ''}"><label>${t(tab)}</label>${html}</section>`;
  const swatchRow = (which: 'primary' | 'secondary' | 'accent', key: Key) => `<div class="swatch-row"><span>${t(key)}</span><div class="swatches">${swatches(which)}</div></div>`;
  const foot = state.editingKite
    ? `<button data-act="kiteCancel">← ${t('back')}</button><button class="primary" data-act="kiteSave">${t('kiteSave')} ✓</button>`
    : `<button data-act="toName">← ${t('back')}</button>${state.joinCode ? `<button class="primary" data-act="join">${t('joinCode', { code: esc(state.joinCode) })} →</button>` : `<button class="primary" data-act="toPlay">${t('play')} →</button>`}`;
  return shell({
    title: t('kiteSetup'),
    wide: true,
    cls: 'kite-sheet',
    body: `<div class="kite-builder">
      <div class="kite-preview"><canvas id="preview" width="320" height="400"></canvas><div class="kite-name">${esc(state.name)}</div></div>
      <div class="kite-opts">
        <div class="kite-tabs">${KITE_TABS.map((tab) => `<button class="${state.kiteTab === tab ? 'sel' : ''}" data-ktab="${tab}">${t(tab)}</button>`).join('')}</div>
        ${sec('shape', `<div class="shapes">${SHAPES.map((s) => `<button class="shape-chip${k.shape === s ? ' sel' : ''}" data-shape="${s}"><canvas class="mini-kite" width="96" height="96" data-kite='${esc(JSON.stringify({ ...k, shape: s, pattern: k.shape === s ? k.pattern : SHAPE_DEFAULTS[s] }))}'></canvas><span>${shapeNames[s]}</span></button>`).join('')}</div>`)}
        ${sec('pattern', `<div class="chips">${PATTERNS.map((p) => patternChip(p, k.pattern === p)).join('')}</div>`)}
        ${sec('colours', `${swatchRow('primary', 'colourMain')}${swatchRow('secondary', 'colourSecond')}${swatchRow('accent', 'colourTrim')}`)}
        ${sec('string', `<input type="range" min="1" max="5" step="1" value="${k.strength}" id="strength" />
        <div class="string-stats"><span>💪 ${t('strength')} <b>${'●'.repeat(k.strength)}${'○'.repeat(5 - k.strength)}</b></span><span>🧵 ${t('maxLine')} <b>${stats.maxLine} m</b></span></div>
        <p class="note">${t('stringNote')}</p>`)}
      </div>
    </div>`,
    foot,
  });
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

type Mode = 'quick' | 'practice' | 'bot' | 'friends';
const MODES: [Mode, string, Key, Key][] = [
  ['quick', '⚡', 'quickPlay', 'quickNote'],
  ['practice', '🎯', 'practice', 'practiceNote'],
  ['bot', '🤖', 'solo', 'modeBotNote'],
  ['friends', '👥', 'modeFriends', 'modeFriendsNote'],
];

function matchOptions() {
  return `<div class="opt-grid">
    <div><label>${t('teamSize')}</label>${optionRow('teamSize', TEAM_SIZES, (v) => `${v} v ${v}`)}</div>
    <div><label>${t('target')}</label>${optionRow('targetCuts', TARGET_CUTS, (v) => `${v} ${t('cuts')}`)}</div>
    <div><label>${t('time')}</label>${optionRow('duration', DURATIONS, (v) => `${v / 60} min`)}</div>
  </div>`;
}

function renderMode(): string {
  const err = state.error ? `<p class="error">${esc(state.error)}</p>` : '';
  const cancel = `<button data-act="closeModal">${t('cancel')}</button>`;
  switch (state.mode) {
    case 'practice':
      return modal({
        title: `🎯 ${t('practice')}`,
        body: `${err}<p class="lead">${t('practiceNote')}</p><ul class="steps"><li>${t('practiceStep1')}</li><li>${t('practiceStep2')}</li><li>${t('practiceStep3')}</li></ul>`,
        foot: `${cancel}<button class="primary" data-act="practice">${t('practiceGo')} →</button>`,
      });
    case 'bot':
      return modal({
        title: `🤖 ${t('solo')}`,
        body: `${err}<label>${t('level')}</label><div class="level-pick">${BOT_LEVELS.map((l) => `<button class="level${state.level === l ? ' sel' : ''}" data-level="${l}"><b>${t(l)}</b><small>${t(`${l}Note` as Key)}</small></button>`).join('')}</div>${matchOptions()}`,
        foot: `${cancel}<button class="primary" data-act="solo">${t('soloGo')} →</button>`,
      });
    case 'friends': {
      const tab = state.friendsTab;
      const tabs = `<div class="seg tabs"><button class="${tab === 'create' ? 'sel' : ''}" data-ftab="create">＋ ${t('createRoom')}</button><button class="${tab === 'join' ? 'sel' : ''}" data-ftab="join">🔑 ${t('joinRoom')}</button></div>`;
      const body =
        tab === 'create'
          ? `${matchOptions()}<div class="opt-grid"><div><label>${t('bots')}</label>${botsPicker(state.settings.bots)}</div><div><label>${t('team')}</label>${teamPicker()}</div></div>`
          : `<label>${t('codePh')}</label><input class="big-input code" id="code" maxlength="4" placeholder="ABCD" value="${esc(state.joinCode)}" autocapitalize="characters" /><label>${t('team')}</label>${teamPicker()}`;
      return modal({
        title: `👥 ${t('modeFriends')}`,
        body: `${tabs}${err}${body}`,
        foot: `${cancel}${tab === 'create' ? `<button class="primary" data-act="create">${t('createRoom')} →</button>` : `<button class="primary" data-act="join">${t('join')} →</button>`}`,
      });
    }
    default:
      return '';
  }
}

function profileStrip(): string {
  const p = profile;
  const fresh = !localStorage.getItem('practiced');
  const stats = p && p.matches + p.cuts > 0 ? `<span>✂ <b>${p.cuts}</b> ${t('cuts')}</span><span>🏆 <b>${p.wins}</b> ${t('wins')}</span><span>🔥 <b>${p.best}</b> ${t('bestStreak')}</span>` : `<span class="strip-hint">${fresh ? `💡 ${t('playHint')}` : t('noStatsYet')}</span>`;
  return `<div class="profile-strip"><span class="who">🪁 <b>${esc(state.name)}</b></span>${stats}<button class="link-btn" data-act="leaderboard">🏆 ${t('leaderboard')}</button></div>`;
}

function leaderboardModal(): string {
  if (!boardOpen) return '';
  const place = findLocation(board?.place ?? state.locationId);
  const rows = board && board.place === place.id ? (board.top.length ? board.top.map((r, i) => `<li><span class="rank">${['🥇', '🥈', '🥉'][i] ?? i + 1}</span><span class="nm">${esc(r.name)}</span><b>✂ ${r.cuts}</b></li>`).join('') : `<li class="empty">${t('boardEmpty')}</li>`) : `<li class="empty">…</li>`;
  const option = (l: LocationDef) => `<option value="${l.id}"${l.id === place.id ? ' selected' : ''}>${esc(l.name)}</option>`;
  const picker = `<select id="boardPlace">${COUNTRIES.map((c) => `<optgroup label="${c.flag} ${countryName(c.id)}">${LOCATIONS.filter((l) => l.country === c.id).map(option).join('')}</optgroup>`).join('')}</select>`;
  return modal({ title: `🏆 ${t('leaderboard')}`, cls: 'board-modal', body: `<p class="note">${t('boardNote')}</p>${picker}<ol class="board">${rows}</ol>`, foot: `<span class="foot-note">${board ? weekLabel(board.week) : ''}</span><button class="primary" data-act="closeModal">${t('gotIt')}</button>` });
}

function weekLabel(week: string): string {
  const m = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!m) return '';
  const jan4 = Date.UTC(Number(m[1]), 0, 4);
  const monday = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * 86400000 + (Number(m[2]) - 1) * 7 * 86400000;
  const day = (ms: number) => {
    const d = new Date(ms);
    if (getLang() === 'my') return `${MY_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
    return d.toLocaleDateString(getLang() === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  };
  return `${t('thisWeek')} · ${day(monday)} – ${day(monday + 6 * 86400000)}`;
}

const MY_MONTHS = ['ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'ဩဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'];

function renderPlay() {
  const loc = findLocation(state.locationId);
  const err = state.error && !state.mode ? `<p class="error">${esc(state.error)}</p>` : '';
  const fresh = !localStorage.getItem('practiced');
  const tiles = MODES.map(([mode, icon, title, note]) => `<button class="mode${mode === 'quick' && !fresh ? ' quick' : ''}" ${mode === 'quick' ? 'data-act="quick"' : `data-mode="${mode}"`}><span class="mode-icon">${icon}</span><b>${t(title)}</b><small>${t(note)}</small><span class="mode-go">→</span></button>`).join('');
  return shell({
    title: t('howPlay'),
    wide: true,
    cls: 'play-sheet',
    body: `${err}${profileStrip()}<div class="modes${fresh ? ' suggest' : ''}">${tiles}</div>`,
    foot: `<button data-act="toKite">← ${t('back')}</button><button class="foot-note link" data-act="toPlace">📍 <b>${esc(loc.name)}</b> · ${t('change')}</button>`,
  });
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
  const rule = `<p class="note lobby-rule">${t(room.settings.bots ? 'botsFill' : 'botsOff')}${canStart(room) ? '' : ` <b>${t('needBothTeams')}</b>`}</p>`;
  return shell({
    title: `${t('lobby')} <span class="code-big">${room.code}</span>`,
    wide: true,
    cls: 'room-sheet',
    body: `<p class="note room-meta">📍 <b>${esc(loc.name)}</b>${isHost && !room.settings.quick ? ` <button class="link-btn" data-act="placePick">${t('change')}</button>` : ''} · <span class="nw">${room.settings.teamSize} v ${room.settings.teamSize}</span> · <span class="nw">${t('firstTo', { n: room.settings.targetCuts })}</span> · <span class="nw">${room.settings.duration / 60} min</span></p>
    <div class="share"><input readonly value="${esc(shareLink(room.code))}" id="share" /><button data-act="copy">📋 ${t('copy')}</button></div>
    <div class="teams">${col('blue')}${col('red')}</div>
    ${rule}
    <div class="room-tools">
      ${isHost ? `<div><label>${t('bots')}</label>${botsPicker(room.settings.bots)}</div>` : ''}
      <div><label>${t('voiceTitle')}</label><div class="voice-slot"></div></div>
    </div>`,
    foot: `${btn('leave', '←', t('leave'))}<div class="row-gap">${btn('editKite', '🪁', t('changeKite'))}${btn('switch', '⇄', t('switchTeam'))}
      ${isHost ? `<button class="primary" data-act="start"${canStart(room) ? '' : ' disabled'}>${t('start')} 🪁</button>` : `<span class="wait">${t('waitHost')}</span>`}</div>`,
  });
}

interface ShareCard {
  url: string;
  file: File;
  link: string;
  text: string;
}
let shareCard: ShareCard | null = null;
let shareBusy = false;

function closeShare() {
  if (shareCard) URL.revokeObjectURL(shareCard.url);
  shareCard = null;
}

function shareTarget(room: RoomInfo): string {
  const friends = !room.settings.practice && !room.settings.quick && !room.settings.solo;
  return friends ? shareLink(room.code) : `${location.origin}/`;
}

async function openShare() {
  const room = state.room;
  if (!room || shareBusy) return;
  shareBusy = true;
  const me = room.players.find((p) => p.id === state.me);
  const cuts = state.board.find((b) => b.id === state.me)?.cuts ?? 0;
  const score = { blue: 0, red: 0 };
  for (const p of room.players) score[p.team] += state.board.find((b) => b.id === p.id)?.cuts ?? 0;
  const loc = findLocation(room.settings.location);
  const place = loc.name;
  const link = shareTarget(room);
  try {
    const blob = await drawShareCard({
      background: game.capture(),
      title: room.winner === 'draw' ? t('draw') : t('win', { team: t(room.winner as Team) }),
      score,
      lines: [...(cuts ? [`✂ ${t('cardCuts', { n: cuts })}`] : []), `📍 ${place}`],
      kite: me?.kite ?? state.kite,
      cta: t('cardCta'),
      link,
    });
    closeShare();
    shareCard = {
      url: URL.createObjectURL(blob),
      file: new File([blob], 'laythargone.png', { type: 'image/png' }),
      link,
      text: t('shareText', { n: cuts, place }),
    };
  } finally {
    shareBusy = false;
  }
  render();
}

function shareModal(): string {
  if (!shareCard) return '';
  const enc = encodeURIComponent;
  const native = !!navigator.canShare?.({ files: [shareCard.file] });
  const line = `https://social-plugins.line.me/lineit/share?url=${enc(shareCard.link)}&text=${enc(shareCard.text)}`;
  const fb = `https://www.facebook.com/sharer/sharer.php?u=${enc(shareCard.link)}`;
  return modal({
    title: `📤 ${t('shareTitle')}`,
    cls: 'share-modal',
    body: `<img class="share-img" src="${shareCard.url}" alt="${esc(shareCard.text)}" />
      <div class="share-row">
        ${native ? `<button class="primary" data-act="shareNative">📤 ${t('shareBtn')}</button>` : ''}
        <a class="share-btn line" href="${line}" target="_blank" rel="noopener">LINE</a>
        <a class="share-btn fb" href="${fb}" target="_blank" rel="noopener">Facebook</a>
        <a class="share-btn" href="${shareCard.url}" download="laythargone.png">⬇ ${t('saveImage')}</a>
        <button class="share-btn" data-act="shareCopy">📋 ${t('copy')}</button>
      </div>`,
  });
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
  return shell({
    title: `<span class="end-title ${room.winner}">${title}</span>`,
    wide: true,
    cls: 'end-sheet',
    body: `<p class="note room-meta">📍 <b>${esc(findLocation(room.settings.location).name)}</b>${isHost && !room.settings.practice && !room.settings.quick ? ` <button class="link-btn" data-act="placePick">${t('change')}</button>` : ''}</p><div class="teams">${col('blue')}${col('red')}</div><div class="room-tools"><div><label>${t('voiceTitle')}</label><div class="voice-slot"></div></div></div>`,
    foot: `${btn('leave', '←', t('leave'))}<div class="row-gap">${btn('shareCard', '📤', t('shareBtn'))}${btn('editKite', '🪁', t('changeKite'))}
    ${room.settings.quick ? `<span class="wait">⚡ ${t('quickNext')}</span>` : isHost ? `<button class="primary" data-act="rematch"${canStart(room) ? '' : ' disabled'}>${t('rematch')} 🪁</button>` : `<span class="wait">${t('waitHost')}</span>`}</div>`,
  });
}

function canSwitchNow(room: RoomInfo): boolean {
  const me = room.players.find((p) => p.id === state.me);
  if (!me || room.settings.practice || room.settings.solo) return false;
  const other: Team = me.team === 'blue' ? 'red' : 'blue';
  if (room.players.filter((p) => !p.bot && p.team === other).length >= room.settings.teamSize) return false;
  return room.settings.bots || room.players.some((p) => !p.bot && p.team === me.team && p.id !== me.id);
}

function voiceMenu(): string {
  if (voice.status !== 'on') return '';
  const chan = (c: 'team' | 'near', icon: string, key: Key) => `<button class="chip${voice.channel === c ? ' sel' : ''}" data-vchan="${c}">${icon} ${t(key)}</button>`;
  return `<label>${t('voiceTitle')}</label><div class="chips">${chan('team', '📻', voice.teamless ? 'voiceAll' : 'voiceTeam')}${chan('near', '📍', 'voiceNear')}<button class="chip${voice.openMic ? ' sel' : ''}" data-act="openMic">📢 ${t('voiceOpen')}</button><button class="chip" data-act="voiceOff">🔇 ${t('voiceOff')}</button></div>`;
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
  return `<div class="modal-back menu-back"><div class="panel modal menu" role="dialog" aria-modal="true">
    <header class="panel-head"><h2>${t('menu')}</h2><div class="head-tools">${fsButton()}</div></header>
    <div class="panel-body">
      ${switchRow()}
      ${voiceMenu()}
      ${settingsBody()}
      ${findLocation(state.room?.settings.location ?? '').real ? `<p class="osm-credit">${OSM_CREDIT}</p>` : ''}
      <details class="help-list"><summary>${t('controls')}</summary><div>${t('help1')}</div><div>${t('help2')}</div><div>${t('help3')}</div><div>${t('help4')}</div></details>
    </div>
    <footer class="panel-foot"><button data-act="leave">← ${t('leave')}</button><button class="primary" data-act="resume">${t('resume')} 🪁</button></footer>
  </div></div>`;
}

function markScroll() {
  screens.querySelectorAll<HTMLElement>('.panel-body').forEach((b) => b.classList.toggle('more', b.scrollTop + b.clientHeight < b.scrollHeight - 8));
}
screens.addEventListener('scroll', markScroll, { capture: true, passive: true });
addEventListener('resize', markScroll);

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
      html = renderPlay() + renderMode() + leaderboardModal();
      break;
    case 'lobby':
      html = renderLobby() + placePicker();
      break;
    case 'end':
      html = renderEnd() + placePicker() + shareModal();
      break;
    case 'game':
      html = state.menuOpen ? renderMenu() : '';
      break;
  }
  if (screens.contains(voiceEl)) document.body.append(voiceEl);
  screens.innerHTML = html + (state.step === 'game' ? '' : settingsModal()) + iosHelp();
  screens.className = html ? 'open' : '';
  const slot = screens.querySelector('.voice-slot');
  if (slot) slot.append(voiceEl);
  renderVoice();
  markScroll();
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
  const boardPlace = document.getElementById('boardPlace') as HTMLSelectElement | null;
  if (boardPlace) boardPlace.onchange = () => net.send({ t: 'leaderboard', place: boardPlace.value });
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
    case 'settings':
      settingsOpen = true;
      render();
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
    case 'quick':
      net.send({ t: 'quick', name: state.name, kite: state.kite, location: state.locationId, pid: PID });
      break;
    case 'practice':
      localStorage.setItem('practiced', '1');
      net.send({ t: 'create', name: state.name, kite: state.kite, settings: { ...settings(), practice: true }, team: 'blue', pid: PID });
      break;
    case 'solo':
      localStorage.setItem('level', state.level);
      net.send({ t: 'create', name: state.name, kite: state.kite, settings: { ...settings(), solo: state.level }, team: 'blue', pid: PID });
      break;
    case 'create':
      net.send({ t: 'create', name: state.name, kite: state.kite, settings: settings(), team: state.team, pid: PID });
      break;
    case 'join':
      if (state.joinCode.length !== 4) {
        (document.getElementById('code') as HTMLInputElement)?.classList.add('shake');
        return;
      }
      net.send({ t: 'join', code: state.joinCode, name: state.name, kite: state.kite, team: state.team, pid: PID });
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
    case 'tipsAgain':
      resetTips();
      tipsNote = true;
      render();
      break;
    case 'stats':
      setStats(!statsOn);
      render();
      break;
    case 'voiceOff':
      voice.disable();
      render();
      break;
    case 'openMic':
      voice.setOpenMic(!voice.openMic);
      render();
      break;
    case 'fullscreen':
      toggleFullscreen();
      break;
    case 'placePick':
      state.placePick = true;
      render();
      break;
    case 'leaderboard':
      boardOpen = true;
      net.send({ t: 'leaderboard', place: state.locationId });
      render();
      break;
    case 'shareCard':
      void openShare();
      break;
    case 'shareNative':
      if (shareCard) navigator.share({ files: [shareCard.file], text: `${shareCard.text} ${shareCard.link}` }).catch(() => undefined);
      break;
    case 'shareCopy':
      if (shareCard) {
        const done = () => {
          const b = screens.querySelector('[data-act="shareCopy"]');
          if (b) b.textContent = `✓ ${t('copied')}`;
        };
        navigator.clipboard?.writeText(`${shareCard.text} ${shareCard.link}`).then(done, () => undefined);
      }
      break;
    case 'closeModal':
      closeShare();
      boardOpen = false;
      settingsOpen = false;
      state.placePick = false;
      state.mode = null;
      state.error = '';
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
  if ((e.target as HTMLElement).dataset.close && shareCard) {
    closeShare();
    render();
    return;
  }
  if ((e.target as HTMLElement).dataset.close && (state.mode || state.placePick || settingsOpen || boardOpen)) {
    boardOpen = false;
    settingsOpen = false;
    state.placePick = false;
    state.mode = null;
    state.error = '';
    return render();
  }
  const el = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!el) return;
  const d = el.dataset;
  if (d.act) return act(d.act);
  if (d.country && (d.country === 'all' || COUNTRIES.some((c) => c.id === d.country))) {
    state.country = d.country as Country | 'all';
    localStorage.setItem('country', state.country);
    const first = PLACE_ORDER.find(inTab);
    if (!state.placePick && first && !inTab(findLocation(state.locationId))) {
      state.locationId = first.id;
      game.setLocation(first, []);
    }
    return render();
  }
  if (d.place && state.placePick) {
    net.send({ t: 'place', location: d.place });
    state.placePick = false;
    return render();
  }
  if (d.place) {
    const picked = findLocation(d.place);
    if (!inTab(picked)) {
      state.country = picked.country;
      localStorage.setItem('country', state.country);
    }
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
  if (d.lang) {
    setLang(d.lang as Lang);
    render();
    if (state.room && state.step === 'game') game.hud.mount(state.room, state.me);
    return;
  }
  if (d.sound !== undefined) {
    setSound(d.sound === '1');
    return render();
  }
  if (d.vchan) {
    voice.setChannel(d.vchan as 'team' | 'near');
    return render();
  }
  if (d.mode) {
    state.mode = d.mode as Mode;
    state.error = '';
    if (state.mode === 'friends' && state.joinCode) state.friendsTab = 'join';
    return render();
  }
  if (d.ftab) {
    state.friendsTab = d.ftab as 'create' | 'join';
    state.error = '';
    return render();
  }
  if (d.ktab) {
    state.kiteTab = d.ktab as KiteTab;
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

game.hud.onFullscreen = toggleFullscreen;
game.hud.fsIcon = fsIcon;
game.hud.onMenu = () => {
  tipsNote = false;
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
  if (e.key === 'Escape' && (state.mode || state.placePick || settingsOpen || boardOpen)) {
    boardOpen = false;
    settingsOpen = false;
    state.placePick = false;
    state.mode = null;
    state.error = '';
    render();
    return;
  }
  if (e.key === 'Escape' && state.step === 'game') {
    tipsNote = false;
    state.menuOpen = !state.menuOpen;
    render();
  }
});

net.on((msg) => {
  voice.handle(msg);
  switch (msg.t) {
    case 'joined':
      state.me = msg.you;
      saveSession({ code: msg.code, id: msg.you, token: msg.token, at: Date.now(), slot: msg.slot });
      history.replaceState(null, '', msg.solo ? location.pathname : `?room=${msg.code}`);
      if (resumeUntil) {
        clearTimeout(resumeTimer);
        resumeUntil = 0;
        showReconnecting(false);
        if (voiceWasOn) void (voiceHadMic ? voice.enable() : voice.listen());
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
      autoVoice();
      renderVoice();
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
    case 'profile':
      profile = msg.profile;
      if (state.step === 'play') render();
      break;
    case 'leaderboard':
      board = msg;
      if (state.step === 'play') render();
      break;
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
    case 'update':
      updateReady = true;
      if (!state.room) applyUpdate();
      break;
    case 'error':
      state.step = 'play';
      state.error = serverError(msg.message);
      render();
      state.error = '';
      break;
  }
});

net.onClose = () => {
  if (updateReady && state.room?.phase !== 'playing') return applyUpdate();
  if (voice.status === 'on') {
    voiceWasOn = true;
    voiceHadMic = voice.hasMic;
  }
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
    net.slot = stored.slot ?? null;
    resumeUntil = Date.now() + 8000;
    tryResume();
  }
}

let voiceKey = '';
let voiceDismissed = '';
const othersHuman = () => !!state.room?.players.some((p) => !p.bot && p.id !== state.me);

addEventListener('pointerdown', (e) => {
  const menu = voiceEl.querySelector<HTMLElement>('.voice-menu');
  if (menu && !menu.hidden && !(e.target as HTMLElement).closest('.voice-menu, [data-v="more"]')) menu.hidden = true;
});

function autoVoice() {
  if (!state.room || !othersHuman() || voice.status !== 'off' || voiceDismissed === state.room.code) return;
  void voice.listen();
}

function renderVoice(force = false) {
  const visible = !!state.room && ['lobby', 'game', 'end'].includes(state.step) && !state.menuOpen && othersHuman();
  screens.querySelector('.voice-slot')?.parentElement?.toggleAttribute('hidden', !visible);
  const key = `${visible}|${voice.status}|${voice.hasMic}|${voice.micBlocked}|${getLang()}|${secureLink() ?? ''}`;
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
  voiceEl.querySelector('.voice-hint b')?.replaceChildren(voice.micBlocked ? t('voiceBlocked') : !voice.hasMic ? t('voiceTapMic') : voice.openMic ? t('voiceOpenOn') : voice.talking ? t('voiceLive') : matchMedia('(pointer: coarse)').matches ? t('voiceHoldTouch') : t('voiceHold'));
  const spk = voiceEl.querySelector<HTMLElement>('[data-v="mute"]');
  if (spk) {
    spk.textContent = voice.muted ? '🔇' : '🔊';
    spk.classList.toggle('muted', voice.muted);
    spk.classList.toggle('ping', voice.muted && voice.speaking.size > 0);
  }
  voiceEl.querySelector('[data-v="team"]')?.classList.toggle('sel', voice.channel === 'team');
  voiceEl.querySelector('[data-v="team"] span')?.replaceChildren(t(voice.teamless ? 'voiceAll' : 'voiceTeam'));
  voiceEl.querySelector('[data-v="near"]')?.classList.toggle('sel', voice.channel === 'near');
  const names = [...voice.speaking].map((id) => state.room?.players.find((p) => p.id === id)?.name).filter(Boolean);
  const speakingEl = voiceEl.querySelector('.voice-speaking');
  if (speakingEl) speakingEl.textContent = names.length ? `🔊 ${names.join(', ')}` : '';
  voiceEl.querySelector('.ptt')?.setAttribute('title', voice.micBlocked ? t('voiceBlocked') : !voice.hasMic ? t('voiceTapMic') : t('voiceHold'));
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
        <button class="ptt${voice.hasMic ? '' : ' no-mic'}" data-v="ptt" aria-label="${t('voiceHold')}" title="${t('voiceHold')}">🎙</button>
        <button class="spk" data-v="mute" aria-label="${t('voiceMute')}" title="${t('voiceMute')}">🔊</button>
        <button class="vmore" data-v="more" aria-label="${t('settings')}" title="${t('settings')}">⋯</button>
        <span class="voice-speaking"></span>
        <div class="voice-menu" hidden>
          <div class="voice-hint"><b></b></div>
          <div class="seg"><button data-v="team">📻 <span>${t('voiceTeam')}</span></button><button data-v="near">📍 <span>${t('voiceNear')}</span></button></div>
          <button class="open-mic" data-v="open">📢 <span>${t('voiceOpen')}</span></button>
          <button class="voice-x" data-v="off">✕ <span>${t('voiceOff')}</span></button>
        </div>
      </div>`;
    default:
      return `<div class="voice-card"><button class="voice-join" data-v="join" title="${t('voiceJoin')}">🎙 <span class="vlabel">${t('voiceJoin')}</span></button>${voice.status === 'blocked' ? `<div class="voice-note">${t('voiceBlocked')}</div>` : ''}</div>`;
  }
}

voiceEl.addEventListener('click', (e) => {
  const v = (e.target as HTMLElement).closest<HTMLElement>('[data-v]')?.dataset.v;
  if (v === 'join') {
    voiceDismissed = '';
    void voice.listen();
  } else if (v === 'off') {
    voiceDismissed = state.room?.code ?? '';
    voice.disable();
  } else if (v === 'mute') voice.setMuted(!voice.muted);
  else if (v === 'more') {
    const menu = voiceEl.querySelector<HTMLElement>('.voice-menu');
    if (menu) menu.hidden = !menu.hidden;
  }
  else if (v === 'open') voice.setOpenMic(!voice.openMic);
  else if (v === 'team' || v === 'near') voice.setChannel(v);
});

const typing = (e: KeyboardEvent) => (e.target as HTMLElement)?.tagName === 'INPUT';
window.addEventListener('keydown', (e) => {
  if (typing(e) || e.repeat) return;
  if (e.code === 'KeyV') voice.setTalking(true);
  if (e.code === 'KeyM' && voice.status === 'on') voice.setOpenMic(!voice.openMic);
  if (e.code === 'KeyF') toggleFullscreen();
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
  const scope = screens.querySelector('.modal') ?? screens;
  const buttons = scope.querySelectorAll<HTMLButtonElement>('.panel-foot .primary:not([disabled])');
  const main = buttons[buttons.length - 1];
  if (!main) return;
  e.preventDefault();
  main.click();
});
setInterval(() => voice.updateGains(state.step === 'game'), 100);
if (params.has('debug')) Object.assign(window, { game, voice, sfx, net, findLocation });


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
