import { TEAM_COLORS, findLocation, type Team } from '../../shared/config.ts';

export interface RadarDot {
  x: number;
  y: number;
  team: Team;
  mine: boolean;
}
import { weatherIcon } from '../../shared/weather.ts';
import type { LiveWeather, RoomInfo, ScoreLine, Snapshot } from '../../shared/protocol.ts';
import { t } from './i18n.ts';

export interface HudControls {
  pull: boolean;
  letOut: boolean;
  steer: number;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const label = (word: string, text: string) => (text === word ? '' : `<small>${text}</small>`);
const HELP_MATCHES = 2;

export class Hud {
  readonly controls: HudControls = { pull: false, letOut: false, steer: 0 };
  onMenu: (() => void) | null = null;
  onFullscreen: (() => void) | null = null;
  fsIcon: () => string = () => '';
  private el: HTMLElement;
  private room: RoomInfo | null = null;
  private me = '';
  private refs: Record<string, HTMLElement> = {};
  private cheerTimer = 0;
  private feedItems: HTMLElement[] = [];
  private safeSeen = false;
  private touchSide: 'up' | 'down' | null = null;
  private tugShown = -1;

  constructor(el: HTMLElement) {
    this.el = el;
    const peek = (e: KeyboardEvent) => {
      if (e.code !== 'Tab' || !this.room || (e.target as HTMLElement).closest?.('input, textarea')) return;
      if (!this.el.contains(this.refs.board ?? null)) return;
      e.preventDefault();
      this.refs.board?.classList.toggle('peek', e.type === 'keydown');
    };
    addEventListener('keydown', peek);
    addEventListener('keyup', peek);
  }

  mount(room: RoomInfo, me: string): void {
    this.room = room;
    this.me = me;
    const loc = findLocation(room.settings.location);
    const helpSeen = Number(localStorage.getItem('hudHelpSeen')) || 0;
    if (helpSeen < HELP_MATCHES) localStorage.setItem('hudHelpSeen', String(helpSeen + 1));
    this.safeSeen = false;
    this.touchSide = null;
    this.tugShown = -1;
    this.el.innerHTML = `
      <div class="hud-score" title="${esc(loc.name)} · ${t('firstTo', { n: room.settings.targetCuts })}">
        <div class="s-team blue" title="${t('blue')}"><b data-ref="blue">0</b><span class="s-pips" data-ref="bluePips"></span></div>
        <div class="s-mid">
          <div class="s-clock" data-ref="clock">0:00</div>
          <div class="s-info"><span class="s-wind" data-ref="compass" title="${t('compass')}"><i data-ref="windArrow">↑</i><b data-ref="windSpeed"></b></span><span data-ref="weather" title="${esc(loc.weather)}">☀ ${loc.tempC}°</span></div>
        </div>
        <div class="s-team red" title="${t('red')}"><span class="s-pips" data-ref="redPips"></span><b data-ref="red">0</b></div>
      </div>
      ${document.fullscreenEnabled ? `<button class="hud-fs fs-toggle" data-ref="fs" aria-label="${t('fullscreen')}" title="${t('fullscreen')} (F)">${this.fsIcon()}</button>` : ''}
      <button class="hud-menu" data-ref="menu" aria-label="${t('menu')}">☰</button>
      <div class="hud-radar" title="${esc(loc.name)}"><canvas data-ref="radar" width="96" height="96"></canvas><small>${esc(loc.name)}</small></div>
      <div class="hud-roster${room.settings.teamSize > 1 ? ' teams' : ''}" data-ref="board"></div>
      <div class="hud-feed" data-ref="feed"></div>
      <div class="hud-banner" data-ref="cheer"><div class="cheer-main"></div><div class="cheer-sub"></div></div>
      <div class="hud-steer" data-ref="pad" aria-label="steer"><i class="pad-arc"></i><i class="pad-hint">◀ ▶</i><b class="pad-knob" data-ref="knob"></b></div>
      <div class="hud-actions">
        <div class="hud-line" title="${t('lineOut')}"><span>🧵 <b data-ref="line">0 m</b></span><i class="l-bar"><i data-ref="lineBar"></i></i></div>
        <button class="hud-btn pull" data-ref="pull"><b class="my">ဆွဲ</b>${label('ဆွဲ', t('pull'))}</button>
        <button class="hud-btn letout" data-ref="letout"><b class="my">လွှတ်</b>${label('လွှတ်', t('letOut'))}</button>
      </div>
      <div class="hud-safe" data-ref="safe">🛡 ${t('safeLine')}</div>
      <div class="hud-touch" data-ref="touch"><b>✂ ${t('touching')}</b><span data-ref="touchSub">${t('touchingSub')}</span><i class="tug"><i data-ref="tug"></i></i></div>
      <div class="hud-flash" data-ref="flash"></div>
      <div class="hud-pointer" data-ref="pointer"><i class="arrow">➤</i><span data-ref="pointerLabel"></span></div>
      <div class="hud-coach" data-ref="coach" hidden><span class="coach-icon">💡</span><div data-ref="coachText"></div><small data-ref="coachStep"></small></div>
      ${helpSeen < HELP_MATCHES ? `<div class="hud-help" data-ref="help">${t('helpShort')}</div>` : ''}
      <div class="hud-rotate${sessionStorage.getItem('rotateSeen') ? ' gone' : ''}" data-ref="rotate"><span>📱↻</span><p>${t('rotate')}</p><button data-ref="rotateX" aria-label="close">✕</button></div>`;
    const pips = (n: number) => Array.from({ length: n }, () => '<i></i>').join('');
    this.el.querySelector('[data-ref="bluePips"]')!.innerHTML = pips(room.settings.targetCuts);
    this.el.querySelector('[data-ref="redPips"]')!.innerHTML = pips(room.settings.targetCuts);
    this.refs = {};
    this.el.querySelectorAll<HTMLElement>('[data-ref]').forEach((n) => (this.refs[n.dataset.ref!] = n));
    const hideRotate = () => {
      sessionStorage.setItem('rotateSeen', '1');
      this.refs.rotate.classList.add('gone');
    };
    this.refs.rotateX.onclick = hideRotate;
    if (matchMedia('(pointer: coarse) and (orientation: portrait)').matches) setTimeout(hideRotate, 8000);
    this.bindHold(this.refs.pull, (v) => (this.controls.pull = v));
    this.bindHold(this.refs.letout, (v) => (this.controls.letOut = v));
    this.bindPad(this.refs.pad, this.refs.knob);
    this.refs.menu.onclick = () => this.onMenu?.();
    if (this.refs.fs) this.refs.fs.onclick = () => this.onFullscreen?.();
    setTimeout(() => this.refs.help?.classList.add('fade'), 5000);
    this.setRoom(room);
  }

  setWeather(w: LiveWeather | null): void {
    const el = this.refs.weather;
    if (!el || !this.room) return;
    const loc = findLocation(this.room.settings.location);
    el.textContent = w ? `${weatherIcon(w)} ${w.temp}°` : `☀ ${loc.tempC}°`;
    el.title = w ? `${t('live')} · ${w.wind} km/h` : loc.weather;
  }

  private compassState = { wind: NaN, kmh: NaN };

  setCompass(heading: number, windFrom: number | null, kmh: number): void {
    const c = this.compassState;
    const r = Math.round;
    const to = windFrom === null ? null : windFrom + 180 - heading;
    if (to === null) this.refs.windArrow?.classList.add('off');
    else if (r(to) !== r(c.wind) && this.refs.windArrow) {
      this.refs.windArrow.classList.remove('off');
      this.refs.windArrow.style.transform = `rotate(${to}deg)`;
    }
    if (r(kmh) !== r(c.kmh) && this.refs.windSpeed) this.refs.windSpeed.textContent = `${r(kmh)} km/h`;
    this.compassState = { wind: to ?? NaN, kmh };
  }

  highlight(ref: string, on: boolean): void {
    this.refs[ref]?.classList.toggle('pulse', on);
  }

  setRoom(room: RoomInfo): void {
    this.room = room;
  }

  update(snap: Snapshot, lineOut: number, maxLine: number): void {
    if (!this.room) return;
    this.refs.blue.textContent = String(snap.scores.blue);
    this.refs.red.textContent = String(snap.scores.red);
    for (const team of ['blue', 'red'] as const) {
      this.refs[`${team}Pips`].querySelectorAll('i').forEach((pip, i) => pip.classList.toggle('on', i < snap.scores[team]));
    }
    this.refs.lineBar.style.width = `${Math.min(100, (lineOut / Math.max(1, maxLine)) * 100)}%`;
    const m = Math.floor(snap.timeLeft / 60);
    const s = String(snap.timeLeft % 60).padStart(2, '0');
    this.refs.clock.textContent = `${m}:${s}`;
    this.refs.clock.classList.toggle('low', snap.timeLeft <= 15);
    this.refs.line.textContent = `${Math.round(lineOut)}/${maxLine} m`;
    if (snap.board) this.renderBoard(snap.board);
  }

  private renderBoard(board: ScoreLine[]): void {
    const byId = new Map(board.map((b) => [b.id, b]));
    const rows = (['blue', 'red'] as Team[])
      .map((team) =>
        this.room!.players
          .filter((p) => p.team === team)
          .sort((a, b) => (byId.get(b.id)?.cuts ?? 0) - (byId.get(a.id)?.cuts ?? 0) || (byId.get(b.id)?.points ?? 0) - (byId.get(a.id)?.points ?? 0))
          .map((p) => {
            const mine = p.id === this.me;
            return `<div class="r ${team}${mine ? ' me' : ''}${p.away ? ' away' : ''}"><span class="nm">${mine ? t('you') : esc(p.name)}</span><b>${byId.get(p.id)?.cuts ?? 0}</b></div>`;
          })
          .join(''),
      )
      .join('<hr>');
    if (this.refs.board.innerHTML !== rows) this.refs.board.innerHTML = rows;
  }

  cheer(main: string, sub: string, kind: 'win' | 'lose' | 'team'): void {
    const el = this.refs.cheer;
    if (!el) return;
    el.querySelector('.cheer-main')!.textContent = main;
    el.querySelector('.cheer-sub')!.textContent = sub;
    el.className = `hud-banner show ${kind}`;
    clearTimeout(this.cheerTimer);
    this.cheerTimer = window.setTimeout(() => (el.className = 'hud-banner'), 2000);
  }

  feed(winner: string, loser: string, winTeam: Team): void {
    const item = document.createElement('div');
    item.innerHTML = `<i style="background:${TEAM_COLORS[winTeam]}"></i>${esc(winner)} <span>✂</span> ${esc(loser)}`;
    this.refs.feed.prepend(item);
    this.feedItems.unshift(item);
    while (this.feedItems.length > 4) this.feedItems.pop()!.remove();
    setTimeout(() => item.classList.add('fade'), 4000);
  }

  setSafe(on: boolean): void {
    const el = this.refs.safe;
    if (!el) return;
    if (!on) {
      el.classList.remove('show');
      return;
    }
    if (this.safeSeen || el.classList.contains('show')) return;
    this.safeSeen = true;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 5000);
  }

  setTug(share: number | null): void {
    const r = Math.round((share ?? 0.5) * 50) * 2;
    if (r === this.tugShown) return;
    this.tugShown = r;
    if (this.refs.tug) this.refs.tug.style.width = `${r}%`;
    this.refs.touch?.classList.toggle('winning', r > 55);
    this.refs.touch?.classList.toggle('losing', r < 45);
  }

  flash(win: boolean): void {
    const f = this.refs.flash;
    if (!f) return;
    f.className = `hud-flash ${win ? 'win' : 'lose'}`;
    void f.offsetWidth;
    f.classList.add('go');
  }

  setTouchSide(side: 'up' | 'down' | null): void {
    if (side === this.touchSide) return;
    this.touchSide = side;
    this.refs.touch?.classList.toggle('up', side === 'up');
    this.refs.touch?.classList.toggle('down', side === 'down');
    this.refs.touchSub?.replaceChildren(t(side === 'up' ? 'touchUp' : side === 'down' ? 'touchDown' : 'touchingSub'));
  }

  radar(dots: RadarDot[]): void {
    const c = this.refs.radar as HTMLCanvasElement | undefined;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const size = c.clientWidth || 96;
    if (c.width !== Math.round(size * dpr)) c.width = c.height = Math.round(size * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const h = size / 2;
    const r = h - 6;
    g.clearRect(0, 0, size, size);
    g.strokeStyle = 'rgba(255, 243, 223, 0.18)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(h, h, r / 2, 0, Math.PI * 2);
    g.moveTo(h, h - r);
    g.lineTo(h, h + r);
    g.moveTo(h - r, h);
    g.lineTo(h + r, h);
    g.stroke();
    g.fillStyle = 'rgba(255, 243, 223, 0.08)';
    g.beginPath();
    g.moveTo(h, h);
    g.arc(h, h, r, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
    g.fill();
    const sorted = [...dots].sort((a, b) => Number(a.mine) - Number(b.mine));
    for (const d of sorted) {
      const len = Math.hypot(d.x, d.y);
      const k = len > 1 ? 1 / len : 1;
      const x = h + d.x * k * r;
      const y = h - d.y * k * r;
      g.fillStyle = d.mine ? '#ffc83d' : TEAM_COLORS[d.team];
      g.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      g.beginPath();
      g.arc(x, y, d.mine ? 4.5 : 3.5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.fillStyle = '#fff3df';
    g.beginPath();
    g.moveTo(h, h - 5);
    g.lineTo(h + 4, h + 4);
    g.lineTo(h - 4, h + 4);
    g.closePath();
    g.fill();
  }

  setTouching(on: boolean): void {
    this.refs.touch?.classList.toggle('show', on);
  }

  pointer(target: { x: number; y: number; angle: number; onScreen: boolean; label: string } | null): void {
    const el = this.refs.pointer;
    if (!el) return;
    if (!target) {
      el.classList.remove('show');
      return;
    }
    el.classList.add('show');
    el.classList.toggle('edge', !target.onScreen);
    el.style.transform = `translate(${Math.round(target.x)}px, ${Math.round(target.y)}px)`;
    (el.firstElementChild as HTMLElement).style.transform = `rotate(${target.angle}rad)`;
    if (this.refs.pointerLabel.textContent !== target.label) this.refs.pointerLabel.textContent = target.label;
  }

  coach(html: string | null, step = 0, total = 0): void {
    const el = this.refs.coach;
    if (!el) return;
    el.hidden = !html;
    const root = el.parentElement as HTMLElement;
    if (!html) {
      root.style.removeProperty('--coach-h');
      return;
    }
    const stepText = step ? `${step}/${total}` : '';
    if (this.refs.coachText.innerHTML !== html) {
      this.refs.coachText.innerHTML = html;
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
    }
    this.refs.coachStep.textContent = stepText;
    root.style.setProperty('--coach-h', `${el.offsetHeight}px`);
  }

  setPressed(pull: boolean, letOut: boolean): void {
    this.refs.pull?.classList.toggle('active', pull);
    this.refs.letout?.classList.toggle('active', letOut);
  }

  private bindPad(pad: HTMLElement | undefined, knob: HTMLElement | undefined): void {
    if (!pad || !knob) return;
    const move = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      const radius = r.width / 2;
      const dx = e.clientX - (r.left + radius);
      const dy = e.clientY - (r.top + radius);
      const d = Math.hypot(dx, dy);
      const reach = radius - knob.offsetWidth / 2;
      const k = d > reach ? reach / d : 1;
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      const steer = d < radius * 0.2 ? 0 : Math.max(-1, Math.min(1, Math.atan2(dx, -dy) / (Math.PI / 2)));
      this.controls.steer = Math.round(steer * 10) / 10;
      pad.classList.toggle('on', this.controls.steer !== 0);
    };
    const end = () => {
      this.controls.steer = 0;
      knob.style.transform = '';
      pad.classList.remove('on', 'held');
    };
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      pad.classList.add('held');
      move(e);
    });
    pad.addEventListener('pointermove', (e) => {
      if (pad.hasPointerCapture(e.pointerId)) move(e);
    });
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    pad.addEventListener('lostpointercapture', end);
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private bindHold(btn: HTMLElement, set: (v: boolean) => void): void {
    const on = (e: PointerEvent) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      set(true);
    };
    const off = () => set(false);
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointercancel', off);
    btn.addEventListener('lostpointercapture', off);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
