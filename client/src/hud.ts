import { TEAM_COLORS, findLocation, type Team } from '../../shared/config.ts';
import { weatherIcon } from '../../shared/weather.ts';
import type { LiveWeather, RoomInfo, ScoreLine, Snapshot } from '../../shared/protocol.ts';
import { t } from './i18n.ts';

export interface HudControls {
  pull: boolean;
  letOut: boolean;
  steer: number;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function clampFlow(kmh: number): number {
  return Math.min(2.6, Math.max(0.5, 3 - kmh * 0.1));
}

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

  constructor(el: HTMLElement) {
    this.el = el;
  }

  mount(room: RoomInfo, me: string): void {
    this.room = room;
    this.me = me;
    const loc = findLocation(room.settings.location);
    this.el.innerHTML = `
      <div class="hud-match">
        <div class="m-head"><span class="m-place">${esc(loc.name)}</span><span class="m-count" data-ref="count"></span></div>
        <div class="m-clock" data-ref="clock">0:00</div>
        <div class="m-team blue"><span class="m-name">${t('blue')}</span><div class="pips" data-ref="bluePips"></div><b data-ref="blue">0</b></div>
        <div class="m-team red"><span class="m-name">${t('red')}</span><div class="pips" data-ref="redPips"></div><b data-ref="red">0</b></div>
        <div class="m-goal">${t('firstTo', { n: room.settings.targetCuts })}</div>
      </div>
      <div class="hud-compass" data-ref="compass" title="${t('compass')}">
        <div class="c-ring" data-ref="ring"><b class="c-n">N</b><i class="c-e">E</i><i class="c-s">S</i><i class="c-w">W</i></div>
        <div class="c-arrow" data-ref="windArrow"><span></span><i class="c-flow"></i><i class="c-flow"></i><i class="c-flow"></i></div>
        <div class="c-speed" data-ref="windSpeed"></div>
      </div>
      ${document.fullscreenEnabled ? `<button class="hud-fs fs-toggle" data-ref="fs" aria-label="${t('fullscreen')}" title="${t('fullscreen')} (F)">${this.fsIcon()}</button>` : ''}
      <button class="hud-menu" data-ref="menu" aria-label="${t('menu')}">☰</button>
      <div class="hud-roster" data-ref="board"></div>
      <div class="hud-feed" data-ref="feed"></div>
      <div class="hud-banner" data-ref="cheer"><div class="cheer-main"></div><div class="cheer-sub"></div></div>
      <div class="hud-gauge">
        <div class="g-line"><span>🧵 ${t('lineOut')}</span><b data-ref="line">0 m</b><div class="g-bar"><i data-ref="lineBar"></i></div></div>
        <div class="g-row">
          <span title="${t('altitude')}">⛰ <b data-ref="alt">0 m</b></span>
          <span data-ref="weather" title="${esc(loc.weather)}">☀ <b>${loc.tempC}°</b></span>
        </div>
      </div>
      <div class="hud-steer" data-ref="pad" aria-label="steer"><i class="pad-arc"></i><i class="pad-hint">◀ ▶</i><b class="pad-knob" data-ref="knob"></b></div>
      <div class="hud-actions">
        <button class="hud-btn pull" data-ref="pull"><b class="my">ဆွဲ</b><small>${t('pull')}</small></button>
        <button class="hud-btn letout" data-ref="letout"><b class="my">လွှတ်</b><small>${t('letOut')}</small></button>
      </div>
      <div class="hud-safe" data-ref="safe">🛡 ${t('safeLine')}</div>
      <div class="hud-touch" data-ref="touch"><b>✂ ${t('touching')}</b><span>${t('touchingSub')}</span></div>
      <div class="hud-pointer" data-ref="pointer"><i class="arrow">➤</i><span data-ref="pointerLabel"></span></div>
      <div class="hud-coach" data-ref="coach" hidden><span class="coach-icon">💡</span><div data-ref="coachText"></div><small data-ref="coachStep"></small></div>
      <div class="hud-help" data-ref="help">${t('helpShort')}</div>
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
    setTimeout(() => this.refs.help?.classList.add('fade'), 8000);
    this.setRoom(room);
  }

  setWeather(w: LiveWeather | null): void {
    const el = this.refs.weather;
    if (!el || !this.room) return;
    const loc = findLocation(this.room.settings.location);
    el.innerHTML = w ? `${weatherIcon(w)} <b>${w.temp}°</b>` : `☀ <b>${loc.tempC}°</b>`;
    el.title = w ? `${t('live')} · ${w.wind} km/h` : loc.weather;
  }

  private compassState = { heading: NaN, wind: NaN, kmh: NaN };

  setCompass(heading: number, windFrom: number | null, kmh: number): void {
    const c = this.compassState;
    const r = Math.round;
    if (r(heading) !== r(c.heading) && this.refs.ring) {
      this.refs.ring.style.transform = `rotate(${-heading}deg)`;
      this.refs.ring.style.setProperty('--h', `${heading}deg`);
    }
    const to = windFrom === null ? null : windFrom + 180 - heading;
    if (to === null) this.refs.windArrow?.classList.add('off');
    else if (r(to) !== r(c.wind) && this.refs.windArrow) {
      this.refs.windArrow.classList.remove('off');
      this.refs.windArrow.style.transform = `rotate(${to}deg)`;
    }
    if (r(kmh) !== r(c.kmh) && this.refs.windSpeed) {
      this.refs.windSpeed.innerHTML = `${r(kmh)}<small>km/h</small>`;
      this.refs.compass?.style.setProperty('--flow', `${clampFlow(kmh).toFixed(2)}s`);
    }
    this.compassState = { heading, wind: to ?? NaN, kmh };
  }

  highlight(ref: string, on: boolean): void {
    this.refs[ref]?.classList.toggle('pulse', on);
  }

  setRoom(room: RoomInfo): void {
    this.room = room;
    if (!this.refs.count) return;
    const humans = room.players.filter((p) => !p.bot).length;
    this.refs.count.textContent = `👥 ${humans}/${room.settings.teamSize * 2}`;
  }

  update(snap: Snapshot, alt: number, lineOut: number, maxLine: number, windKmh: number): void {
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
    this.refs.alt.textContent = `${Math.max(0, Math.round(alt))} m`;
    this.refs.line.textContent = `${Math.round(lineOut)} / ${maxLine} m`;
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
    this.refs.safe?.classList.toggle('show', on);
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
