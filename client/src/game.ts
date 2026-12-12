import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TEAM_COLORS, findLocation, sanitizeKite, type KiteConfig, type LocationDef, type Team } from '../../shared/config.ts';
import type { CutMsg, KiteSnap, LiveWeather, PlayerInfo, RoomInfo, Snapshot } from '../../shared/protocol.ts';
import { weatherKind } from '../../shared/weather.ts';
import { CAM_BACK, CAM_UP, CONTACT_DIST, SAFE_LINE, heightSide, stringBow, clamp, handPoint, kitePosition, pathDistance, stringPath, stringSag, newKite, stepKite, wrapAngle, type KiteState, type PlayerInput, type ReportedKite, type Vec3 } from '../../shared/sim.ts';
import { Hud, type RadarDot } from './hud.ts';
import { t, type Key } from './i18n.ts';
import { chime, setScrape, setScrapeLevel, snap, unlockSfx } from './sfx.ts';
import { Sparks } from './sparks.ts';
import { KITE_EXTENT, OUTLINES, RIBBONS, paintKite, ribbonColors, type RibbonSpec } from './kiteArt.ts';
import { animateScenery, buildRealScenery, buildScenery, disposeTree, type RealPlace } from './scenery.ts';

const INTERP_DELAY = 0.12;
const INTERP_MAX = 0.3;
const EXTRAPOLATE = 0.12;
const SMOOTH_RATE = 25;
const SNAP_DIST = 6;
const STATE_SEND_MS = 50;
const KITE_SCALE = 2.6;
const LINE_POINTS = 40;
const UP = new THREE.Vector3(0, 1, 0);
const LINE_MINE = 3;
const LINE_OTHER = 2.2;
const LINE_TOUCH = 4;

function smoothEdges(mat: LineMaterial) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'gl_FragColor = vec4( diffuseColor.rgb, alpha );',
      'float edge = fwidth( vUv.x );\n\t\t\talpha *= 1.0 - smoothstep( 1.0 - 1.5 * edge, 1.0, abs( vUv.x ) );\n\t\t\tgl_FragColor = vec4( diffuseColor.rgb, alpha );',
    );
  };
  mat.customProgramCacheKey = () => 'smooth-line';
}
const ARM_UP = 2.1;
const ARM_DOWN = 0.15;

interface KiteVisual {
  info: PlayerInfo;
  kite: THREE.Group;
  ribbons: Ribbon[];
  line: Line2;
  flyer: THREE.Group | null;
  tag: HTMLDivElement;
  tagBar: HTMLElement;
  tagHt: HTMLElement | null;
  side: 'up' | 'down' | null;
  falling: { start: number; pos: THREE.Vector3; drift: THREE.Vector3; side: THREE.Vector3; phase: number; cutAt: THREE.Vector3 } | null;
  pos: THREE.Vector3;
  shake: number;
  recoil: number;
  paint: string;
  near: { d: number; t: number } | null;
  heading: number;
}

interface Burst {
  points: THREE.Points;
  vel: Float32Array;
  start: number;
}

const BEAD_EVERY = 25;
const NEAR_START = 10;
const NEAR_SEGMENTS = 16;
const NEAR_SPREAD = 0.09;
const NEAR_SKIP = 4;
const NEAR_HOT = new THREE.Color('#ff4fd8');

function nearestIndex(path: Vec3[], p: Vec3): number {
  let best = 0;
  let bestD = Infinity;
  path.forEach((q, i) => {
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
const TINT_STOPS: [number, THREE.Color][] = [
  [0, new THREE.Color('#ffffff')],
  [0.6, new THREE.Color('#ffffff')],
  [0.75, new THREE.Color('#ffd36b')],
  [0.9, new THREE.Color('#ff7a4a')],
  [1, new THREE.Color('#ff3b30')],
];
const tint = new THREE.Color();
function lineTint(fill: number): THREE.Color {
  const f = Math.min(1, Math.max(0, fill));
  for (let i = 1; i < TINT_STOPS.length; i++) {
    const [b, cb] = TINT_STOPS[i];
    if (f <= b) {
      const [a, ca] = TINT_STOPS[i - 1];
      return tint.copy(ca).lerp(cb, (f - a) / Math.max(1e-6, b - a));
    }
  }
  return tint.copy(TINT_STOPS[TINT_STOPS.length - 1][1]);
}

let dotTex: THREE.Texture | null = null;
function dotTexture(): THREE.Texture {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  dotTex = new THREE.CanvasTexture(c);
  return dotTex;
}

const kiteTextureCache = new Map<string, THREE.Texture>();
function kiteTexture(k: KiteConfig): THREE.Texture {
  const key = `${k.shape}${k.pattern}${k.primary}${k.secondary}${k.accent}`;
  let tex = kiteTextureCache.get(key);
  if (!tex) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    paintKite(c.getContext('2d')!, k, 256);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    kiteTextureCache.set(key, tex);
  }
  return tex;
}

function kiteGeometry(k: KiteConfig): THREE.ShapeGeometry {
  const shape = new THREE.Shape(OUTLINES[k.shape].map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ShapeGeometry(shape);
  const pos = g.attributes.position;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + KITE_EXTENT) / (2 * KITE_EXTENT), (pos.getY(i) + KITE_EXTENT) / (2 * KITE_EXTENT));
  }
  return g;
}

interface Ribbon {
  mesh: THREE.Mesh;
  spec: RibbonSpec;
  offset: number;
  phase: number;
}

const RIBBON_SEGMENTS = 10;

function makeRibbon(color: string): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RIBBON_SEGMENTS + 1) * 2 * 3), 3));
  const index: number[] = [];
  for (let i = 0; i < RIBBON_SEGMENTS; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  return mesh;
}

function makeKiteMesh(k: KiteConfig): { group: THREE.Group; ribbons: Ribbon[] } {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    kiteGeometry(k),
    new THREE.MeshBasicMaterial({ map: kiteTexture(k), side: THREE.DoubleSide, transparent: true }),
  );
  group.add(mesh);
  const colors = ribbonColors(k);
  const ribbons: Ribbon[] = [];
  RIBBONS[k.shape].forEach((spec, si) => {
    for (let r = 0; r < spec.count; r++) {
      const rib = makeRibbon(colors[(r + si) % colors.length]);
      group.add(rib);
      ribbons.push({ mesh: rib, spec, offset: (r - (spec.count - 1) / 2) * spec.width * 0.9, phase: r * 1.7 + si });
    }
  });
  group.scale.setScalar(KITE_SCALE);
  return { group, ribbons };
}

function animateRibbons(ribbons: Ribbon[], time: number) {
  for (const rb of ribbons) {
    const attr = rb.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const [ax, ay] = rb.spec.at;
    const half = rb.spec.width / 2;
    for (let i = 0; i <= RIBBON_SEGMENTS; i++) {
      const f = i / RIBBON_SEGMENTS;
      const sway = Math.sin(time * 5 + f * 7 + rb.phase) * 0.12 * f * rb.spec.length;
      const x = ax + rb.offset * (1 + f * 2) + sway;
      const y = ay - f * rb.spec.length;
      const z = Math.sin(time * 4 + f * 5 + rb.phase) * 0.06 * f;
      attr.setXYZ(i * 2, x - half, y, z);
      attr.setXYZ(i * 2 + 1, x + half, y, z);
    }
    attr.needsUpdate = true;
  }
}

const longyiTextures = new Map<string, THREE.Texture>();
function longyiTexture(color: string): THREE.Texture {
  let tex = longyiTextures.get(color);
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(0,0,0,0.28)';
  for (let i = 0; i < 64; i += 16) {
    g.fillRect(i, 0, 6, 64);
    g.fillRect(0, i, 64, 6);
  }
  g.fillStyle = 'rgba(255,255,255,0.25)';
  for (let i = 8; i < 64; i += 16) g.fillRect(i, 0, 2, 64);
  tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  longyiTextures.set(color, tex);
  return tex;
}

function makeFlyer(team: Team): THREE.Group {
  const g = new THREE.Group();
  const skin = new THREE.MeshLambertMaterial({ color: '#b07a52' });
  const shirt = new THREE.MeshLambertMaterial({ color: '#f4f1e8' });
  const longyi = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.95, 12), new THREE.MeshLambertMaterial({ map: longyiTexture(TEAM_COLORS[team]) }));
  longyi.position.y = 0.48;
  g.add(longyi);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.62, 12), shirt);
  torso.position.y = 1.26;
  g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), skin);
  head.position.y = 1.78;
  g.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#1a1410' }));
  hair.position.y = 1.8;
  g.add(hair);
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8), shirt);
    upper.position.y = -0.27;
    arm.add(upper);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), skin);
    hand.position.y = -0.56;
    arm.add(hand);
    arm.position.set(side * 0.3, 1.5, 0);
    arm.rotation.set(ARM_UP, 0, side * -0.2);
    arm.name = 'arm';
    g.add(arm);
  }
  return g;
}

const TOUCH = matchMedia('(pointer: coarse)').matches;
const BG_KITES = 90;
const BG_KITES_LOW = 30;
const RAIN_DROPS = 1600;
const RAIN_BOX = 120;

export type Gfx = 'auto' | 'high' | 'low';

function weakDevice(): boolean {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return TOUCH && ((navigator.hardwareConcurrency || 8) <= 4 || (mem !== undefined && mem <= 4));
}

type TipId = 'letout' | 'cut' | 'wind' | 'voice';
const TIP_ORDER: TipId[] = ['letout', 'cut', 'wind', 'voice'];
const TIPS_KEY = 'tipsSeen';
function tipsSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(TIPS_KEY) || '[]');
  } catch {
    return [];
  }
}
function markTipSeen(id: TipId) {
  const seen = tipsSeen();
  if (!seen.includes(id)) localStorage.setItem(TIPS_KEY, JSON.stringify([...seen, id]));
}
export function resetTips() {
  localStorage.removeItem(TIPS_KEY);
  localStorage.removeItem('practiced');
}

export class Game {
  readonly hud: Hud;
  onInput: ((input: PlayerInput) => void) | null = null;
  onState: ((state: ReportedKite & { life: number }) => void) | null = null;
  inputEnabled = true;
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.3, 40000);
  private world = new THREE.Group();
  private scenery: THREE.Group | null = null;
  private bgKites: THREE.InstancedMesh | null = null;
  private bgData: { base: THREE.Vector3; phase: number; scale: number }[] = [];
  private bgDummy = new THREE.Object3D();
  private visuals = new Map<string, KiteVisual>();
  private lineResolution = new THREE.Vector2(window.innerWidth, window.innerHeight);
  private bursts: Burst[] = [];
  private sparks = new Sparks(dotTexture());
  private shake = { at: 0, amp: 0 };
  private lastBuzz = 0;
  private sun!: THREE.Sprite;
  private loc: LocationDef | null = null;
  private room: RoomInfo | null = null;
  private me = '';
  private buf: { t: number; kites: Map<string, KiteSnap> }[] = [];
  private clockOffset = 0;
  private lateEst = 0;
  private interpDelay = INTERP_DELAY;
  private span = { a: new Map<string, KiteSnap>(), b: new Map<string, KiteSnap>(), f: 0 };
  private pred: KiteState | null = null;
  private predLife = -1;
  private lastStateSent = 0;
  private lastSnap: Snapshot | null = null;
  private hudSnap: Snapshot | null = null;
  private lookTarget = new THREE.Vector3(0, 30, -60);
  private keys = new Set<string>();
  private mouse = { pull: false, letOut: false };
  private lastSent = '';
  private lastSentAt = 0;
  private playing = false;
  private tagLayer: HTMLDivElement;
  private sceneryKey = '';
  private lastFrame = performance.now();
  private touchingNow = false;
  private camPos = new THREE.Vector3();
  private camReady = false;
  private hemi: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private skyMat: THREE.ShaderMaterial | null = null;
  private cloudMat: THREE.MeshLambertMaterial | null = null;
  private weather: Record<string, LiveWeather> = {};
  private rain: THREE.LineSegments | null = null;
  private rainVel: Float32Array = new Float32Array(0);
  gfx: Gfx = (['auto', 'high', 'low'] as Gfx[]).find((g) => g === localStorage.getItem('gfx')) ?? 'auto';
  private low = this.gfx === 'low' || (this.gfx === 'auto' && weakDevice());
  private fpsWindow = { start: 0, frames: 0 };
  private coachStep = 0;
  voiceOn = false;
  private tipId: TipId | null = null;
  private tipSince = 0;
  private tipGapUntil = 0;
  private coachAcc = 0;
  private coachDoneAt = 0;

  constructor(canvas: HTMLCanvasElement, hudEl: HTMLElement) {
    const antialias = this.gfx === 'high' || (!this.low && !TOUCH);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias, powerPreference: 'high-performance' });
    this.applyQuality();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.add(this.world, this.sparks.points);
    this.scene.add(this.camera);
    this.hud = new Hud(hudEl);
    this.tagLayer = document.createElement('div');
    this.tagLayer.className = 'tags';
    hudEl.parentElement!.insertBefore(this.tagLayer, hudEl);

    this.hemi = new THREE.HemisphereLight('#dfe9ff', '#7a6a55', 1.6);
    this.scene.add(this.hemi);
    this.sunLight = new THREE.DirectionalLight('#fff1d6', 2.2);
    this.sunLight.position.set(-200, 260, -300);
    this.scene.add(this.sunLight);

    this.bindInput(canvas);
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.setLocation(findLocation('pyithu'), []);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setGfx(gfx: Gfx): void {
    this.gfx = gfx;
    localStorage.setItem('gfx', gfx);
    this.low = gfx === 'low' || (gfx === 'auto' && weakDevice());
    this.fpsWindow = { start: 0, frames: 0 };
    this.applyQuality();
  }

  private applyQuality() {
    const cap = this.low ? 1 : TOUCH ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(cap, window.devicePixelRatio));
    if (this.bgKites) this.bgKites.count = this.low ? BG_KITES_LOW : BG_KITES;
    this.resize();
  }

  private watchFps(now: number) {
    if (this.gfx !== 'auto' || this.low || !this.playing || document.hidden) {
      this.fpsWindow = { start: 0, frames: 0 };
      return;
    }
    const w = this.fpsWindow;
    if (!w.start) w.start = now;
    w.frames++;
    const elapsed = now - w.start;
    if (elapsed < 4000) return;
    if ((w.frames * 1000) / elapsed < 40) {
      this.low = true;
      this.applyQuality();
    }
    this.fpsWindow = { start: 0, frames: 0 };
  }

  setLocation(loc: LocationDef, anchors: Vec3[], facing = loc.facing): void {
    const turn = ((((facing - loc.facing) % 360) + 540) % 360) - 180;
    const key = `${loc.id}|${turn}|${anchors.map((a) => `${a.x},${a.z}`).join(';')}`;
    if (key === this.sceneryKey) return;
    this.sceneryKey = key;
    this.loc = loc;
    this.facing = facing;
    this.turn = (turn * Math.PI) / 180;
    const local = anchors.map((a) => {
      const v = new THREE.Vector3(a.x, a.y, a.z).applyAxisAngle(UP, -this.turn);
      return { x: v.x, y: v.y, z: v.z };
    });
    if (this.scenery) {
      this.world.remove(this.scenery);
      disposeTree(this.scenery);
    }
    this.scenery = buildScenery(loc, local);
    this.scenery.rotation.y = this.turn;
    this.world.add(this.scenery);
    this.buildSky(loc);
    this.buildBackgroundKites();
    if (loc.real) void this.loadReal(loc, local, key);
  }

  private facing = 0;
  private turn = 0;

  private realCache = new Map<string, Promise<RealPlace | null>>();

  private async loadReal(loc: LocationDef, anchors: Vec3[], key: string) {
    let pending = this.realCache.get(loc.id);
    if (!pending) {
      pending = fetch(`/places/${loc.id}.json`)
        .then((r) => (r.ok ? (r.json() as Promise<RealPlace>) : null))
        .catch(() => null);
      this.realCache.set(loc.id, pending);
    }
    const data = await pending;
    if (!data || key !== this.sceneryKey) return;
    const real = buildRealScenery(loc, data, anchors, this.low, this.turn);
    if (key !== this.sceneryKey) {
      disposeTree(real);
      return;
    }
    if (this.scenery) {
      this.world.remove(this.scenery);
      disposeTree(this.scenery);
    }
    real.rotation.y = this.turn;
    this.scenery = real;
    this.world.add(real);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = Math.max(1200, data.terrain.span * 0.08);
      this.scene.fog.far = Math.max(5200, data.terrain.span * 1.1);
    }
  }

  private buildSky(loc: LocationDef) {
    const old = this.scene.getObjectByName('sky');
    if (old) {
      this.scene.remove(old);
      disposeTree(old);
    }
    this.skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color(loc.skyTop) }, horizon: { value: new THREE.Color(loc.skyHorizon) } },
        vertexShader: 'varying vec3 vPos; void main(){ vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader:
          'uniform vec3 top; uniform vec3 horizon; varying vec3 vPos; void main(){ float h = clamp(vPos.y*1.6, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, pow(h, 0.7)), 1.0); }',
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), this.skyMat);
    sky.name = 'sky';
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    sky.onBeforeRender = (_r, _s, cam) => sky.position.copy(cam.position);
    this.scene.add(sky);
    this.scene.fog = new THREE.Fog(loc.skyHorizon, loc.real ? 1200 : 250, loc.real ? 5200 : 1300);

    if (this.sun) {
      this.scene.remove(this.sun);
      disposeTree(this.sun);
    }
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,250,235,1)');
    grad.addColorStop(0.3, 'rgba(255,240,210,0.9)');
    grad.addColorStop(1, 'rgba(255,220,180,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    this.sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false }));
    this.sun.scale.setScalar(160);
    this.sun.position.set(-500, 220, -1100);
    this.scene.add(this.sun);

    const oldClouds = this.scene.getObjectByName('clouds');
    if (oldClouds) {
      this.scene.remove(oldClouds);
      disposeTree(oldClouds);
    }
    const cm = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#c9c3d6', emissiveIntensity: 0.4, transparent: true, opacity: 0.85 });
    this.cloudMat = cm;
    const puffs: THREE.BufferGeometry[] = [];
    const tmp = new THREE.Object3D();
    const puff = new THREE.Object3D();
    tmp.add(puff);
    for (let i = 0; i < 16; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6;
      const d = 700 + Math.random() * 400;
      tmp.position.set(Math.cos(a) * d, 150 + Math.random() * 200, Math.sin(a) * d);
      tmp.lookAt(0, tmp.position.y, 0);
      for (let j = 0; j < 5; j++) {
        puff.position.set(j * 28 - 56, Math.random() * 10, Math.random() * 20);
        puff.scale.set(1, 0.45, 1);
        tmp.updateMatrixWorld(true);
        const geo = new THREE.SphereGeometry(20 + Math.random() * 25, 10, 8);
        geo.applyMatrix4(puff.matrixWorld);
        puffs.push(geo);
      }
    }
    const clouds = new THREE.Mesh(mergeGeometries(puffs), cm);
    puffs.forEach((p) => p.dispose());
    clouds.name = 'clouds';
    clouds.matrixAutoUpdate = false;
    this.scene.add(clouds);
    this.applyAtmosphere();
  }

  setWeather(weather: Record<string, LiveWeather>): void {
    this.weather = weather;
    this.applyAtmosphere();
  }

  private viewBearing(): number {
    const d = this.camera.getWorldDirection(this.tmpDir);
    const yaw = (Math.atan2(d.x, -d.z) * 180) / Math.PI;
    return ((this.facing + yaw) % 360 + 360) % 360;
  }

  private readonly tmpDir = new THREE.Vector3();
  private radarRange = 40;

  private liveHere(): LiveWeather | null {
    return (this.loc && this.weather[this.loc.id]) || null;
  }

  private applyAtmosphere() {
    const loc = this.loc;
    if (!loc || !this.skyMat || !this.cloudMat || !this.sun) return;
    const w = this.liveHere();
    const top = new THREE.Color(loc.skyTop);
    const hor = new THREE.Color(loc.skyHorizon);
    const sunMat = this.sun.material as THREE.SpriteMaterial;
    let hemiI = 1.6;
    let sunI = 2.2;
    let fogNear = 250;
    let fogFar = 1300;
    let showSun = true;
    let wet = false;
    let storm = false;
    this.sun.position.set(-500, 220, -1100);
    this.sun.scale.setScalar(160);
    sunMat.color.set('#ffffff');
    this.cloudMat.color.set('#ffffff');
    this.cloudMat.emissive.set('#c9c3d6');
    this.cloudMat.opacity = 0.85;
    if (w) {
      const kind = weatherKind(w.code);
      const cover = w.cloud / 100;
      storm = kind === 'storm';
      wet = storm || kind === 'rain' || w.rain > 0.1;
      if (w.phase === 'day') {
        top.lerp(new THREE.Color('#3d7fe0'), 0.5);
        hor.lerp(new THREE.Color('#cfe2f2'), 0.6);
      } else if (w.phase === 'night') {
        top.set('#070b24');
        hor.set('#262a52');
        hemiI = 0.8;
        sunI = 0.35;
        this.sun.position.set(320, 320, -1100);
        this.sun.scale.setScalar(70);
        sunMat.color.set('#cfd8ff');
        this.cloudMat.color.set('#6a7090');
        this.cloudMat.emissive.set('#2a2e48');
      } else {
        top.lerp(new THREE.Color('#34428f'), 0.3);
        hor.lerp(new THREE.Color('#f08a4b'), 0.35);
        hemiI = 1.2;
        sunI = 1.3;
        this.sun.position.set(-500, 70, -1100);
      }
      const grey = new THREE.Color(w.phase === 'night' ? '#2c3040' : '#8e98a3');
      const dull = Math.min(0.75, cover * 0.45 + (wet ? 0.3 : 0) + (kind === 'fog' ? 0.3 : 0));
      top.lerp(grey, dull);
      hor.lerp(grey, dull * 0.8);
      sunI *= 1 - 0.6 * cover;
      hemiI *= 1 - 0.15 * cover;
      showSun = cover < 0.85 && !wet;
      if (wet || kind === 'fog') {
        fogNear = 120;
        fogFar = 650;
      }
      if (wet && w.phase !== 'night') this.cloudMat.color.set('#b8bec6');
      this.cloudMat.opacity = 0.75 + 0.2 * cover;
    }
    (this.skyMat.uniforms.top.value as THREE.Color).copy(top);
    (this.skyMat.uniforms.horizon.value as THREE.Color).copy(hor);
    this.scene.fog = new THREE.Fog(hor, fogNear, fogFar);
    this.hemi.intensity = hemiI;
    this.sunLight.intensity = sunI;
    this.sun.visible = showSun;
    this.setRain(wet, storm);
    this.hud.setWeather(w);
  }

  private setRain(on: boolean, heavy: boolean) {
    if (!on) {
      if (this.rain) this.rain.visible = false;
      return;
    }
    if (!this.rain) {
      const pos = new Float32Array(RAIN_DROPS * 6);
      this.rainVel = new Float32Array(RAIN_DROPS);
      for (let i = 0; i < RAIN_DROPS; i++) {
        const x = (Math.random() - 0.5) * RAIN_BOX;
        const y = Math.random() * RAIN_BOX * 0.6;
        const z = (Math.random() - 0.5) * RAIN_BOX;
        pos.set([x, y, z, x + 0.15, y + 1.6, z], i * 6);
        this.rainVel[i] = 28 + Math.random() * 12;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.rain = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#c8d4e6', transparent: true, opacity: 0.45, fog: false }));
      this.rain.frustumCulled = false;
      this.scene.add(this.rain);
    }
    const drops = Math.round(RAIN_DROPS * (heavy ? 1 : 0.55) * (this.low ? 0.5 : 1));
    this.rain.geometry.setDrawRange(0, drops * 2);
    this.rain.visible = true;
  }

  private animateRain(dt: number) {
    const rain = this.rain;
    if (!rain?.visible) return;
    rain.position.copy(this.camera.position);
    rain.position.y -= RAIN_BOX * 0.25;
    const attr = rain.geometry.attributes.position as THREE.BufferAttribute;
    const a = attr.array as Float32Array;
    for (let i = 0; i < RAIN_DROPS; i++) {
      const fall = this.rainVel[i] * dt;
      a[i * 6 + 1] -= fall;
      a[i * 6 + 4] -= fall;
      if (a[i * 6 + 1] < 0) {
        a[i * 6 + 1] += RAIN_BOX * 0.6;
        a[i * 6 + 4] += RAIN_BOX * 0.6;
      }
    }
    attr.needsUpdate = true;
  }

  private buildBackgroundKites() {
    if (this.bgKites) {
      this.world.remove(this.bgKites);
      this.bgKites.dispose();
      disposeTree(this.bgKites);
    }
    const colors = ['#e63946', '#ffd166', '#2a9d8f', '#118ab2', '#ff6fa8', '#8e44ad', '#3fbf5f', '#f4a261', '#ffffff', '#1b1b1b'];
    const geo = new THREE.ShapeGeometry(new THREE.Shape(OUTLINES.diamond.map(([x, y]) => new THREE.Vector2(x, y))));
    const count = BG_KITES;
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), count);
    mesh.count = this.low ? BG_KITES_LOW : BG_KITES;
    mesh.frustumCulled = false;
    this.bgData = [];
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.8;
      const d = 90 + Math.random() * 320;
      this.bgData.push({ base: new THREE.Vector3(Math.cos(a) * d, 25 + Math.random() * 110, Math.sin(a) * d), phase: Math.random() * 10, scale: 1.6 + Math.random() });
      mesh.setColorAt(i, color.set(colors[i % colors.length]));
    }
    this.bgKites = mesh;
    this.world.add(mesh);
  }

  private animateBackgroundKites(time: number) {
    const mesh = this.bgKites;
    if (!mesh) return;
    const d = this.bgDummy;
    this.bgData.forEach((b, i) => {
      d.position.set(b.base.x + Math.sin(time * 0.4 + b.phase) * 3, b.base.y + Math.sin(time * 0.7 + b.phase) * 2, b.base.z);
      d.rotation.set(0, Math.atan2(-b.base.x, -b.base.z), Math.sin(time + b.phase) * 0.4);
      d.scale.setScalar(b.scale);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  enterRoom(room: RoomInfo, me: string): void {
    this.me = me;
    this.setRoom(room);
  }

  setRoom(room: RoomInfo): void {
    this.room = room;
    const loc = findLocation(room.settings.location);
    this.setLocation(loc, room.players.map((p) => p.anchor), room.facing);
    const ids = new Set(room.players.map((p) => p.id));
    for (const [id, v] of this.visuals) {
      if (!ids.has(id)) this.removeVisual(id, v);
    }
    for (const p of room.players) {
      const v = this.visuals.get(p.id);
      if (v && JSON.stringify(v.info.kite) === JSON.stringify(p.kite) && v.info.team === p.team) {
        v.info = p;
        v.tag.classList.toggle('away', p.away);
        if (v.flyer) v.flyer.position.set(p.anchor.x, p.anchor.y - 1.3, p.anchor.z);
        continue;
      }
      if (v) this.removeVisual(p.id, v);
      this.addVisual(p);
    }
    const nowPlaying = room.phase === 'playing';
    if (nowPlaying && !this.playing) {
      this.buf = [];
      this.pred = null;
      this.predLife = -1;
      this.hud.mount(room, this.me);
      this.hud.setWeather(this.liveHere());
      this.camReady = false;
      this.coachStep = 0;
      this.coachAcc = 0;
      this.coachDoneAt = 0;
    }
    if (!nowPlaying) this.setTouching(false);
    this.playing = nowPlaying;
    this.hud.setRoom(room);
    for (const v of this.visuals.values()) {
      v.kite.visible = nowPlaying;
      v.line.visible = nowPlaying;
      v.tag.hidden = !nowPlaying;
    }
  }

  positionOf(id: string): Vec3 | null {
    const v = this.visuals.get(id);
    if (!v) return null;
    const alive = this.buf.at(-1)?.kites.get(id)?.[5] === 1;
    return alive ? { x: v.pos.x, y: v.pos.y, z: v.pos.z } : v.info.anchor;
  }

  setSpeaking(ids: Set<string>): void {
    for (const [id, v] of this.visuals) v.tag.classList.toggle('talking', ids.has(id));
  }

  leaveRoom(): void {
    for (const [id, v] of this.visuals) this.removeVisual(id, v);
    this.room = null;
    this.playing = false;
    this.lastSnap = null;
    this.setTouching(false);
  }

  private setTouching(on: boolean) {
    if (on === this.touchingNow) return;
    this.touchingNow = on;
    this.hud.setTouching(on);
    setScrape(on);
    const line = this.visuals.get(this.me)?.line.material;
    line?.color.set(on ? '#ff7a5c' : '#ffffff');
    if (line) line.linewidth = on ? LINE_TOUCH : LINE_MINE;
    if (on) navigator.vibrate?.(30);
  }

  private addVisual(p: PlayerInfo) {
    const { group, ribbons } = makeKiteMesh(sanitizeKite(p.kite));
    this.world.add(group);
    const geo = new LineGeometry();
    geo.setPositions(new Float32Array(LINE_POINTS * 3));
    geo.setColors(new Float32Array(LINE_POINTS * 3).fill(1));
    const mine = p.id === this.me;
    const mat = new LineMaterial({ color: mine ? '#ffffff' : '#f4efe6', vertexColors: true, linewidth: mine ? LINE_MINE : LINE_OTHER, transparent: true, opacity: mine ? 0.95 : 0.75, worldUnits: false });
    smoothEdges(mat);
    mat.resolution.copy(this.lineResolution);
    const line = new Line2(geo, mat);
    line.frustumCulled = false;
    this.world.add(line);
    const flyer = makeFlyer(p.team);
    flyer.position.set(p.anchor.x, p.anchor.y - 1.3, p.anchor.z);
    this.world.add(flyer);
    const tag = document.createElement('div');
    tag.className = `tag ${p.team}${mine ? ' me' : ''}${p.away ? ' away' : ''}`;
    tag.innerHTML = `<span><i style="background:${TEAM_COLORS[p.team]}"></i></span><div class="bar"><b></b></div>`;
    if (!mine) tag.querySelector('span')!.append(p.name, Object.assign(document.createElement('em'), { className: 'ht' }));
    this.tagLayer.append(tag);
    this.visuals.set(p.id, {
      info: p,
      kite: group,
      ribbons,
      line,
      flyer,
      tag,
      tagBar: tag.querySelector('.bar b')!,
      tagHt: tag.querySelector('.ht'),
      side: null,
      shake: 0,
      recoil: 0,
      paint: '',
      near: null,
      falling: null,
      pos: new THREE.Vector3(),
      heading: 0,
    });
  }

  private removeVisual(id: string, v: KiteVisual) {
    this.world.remove(v.kite, v.line);
    disposeTree(v.kite);
    disposeTree(v.line);
    if (v.flyer) {
      this.world.remove(v.flyer);
      disposeTree(v.flyer);
    }
    v.tag.remove();
    this.visuals.delete(id);
  }

  applySnapshot(s: Snapshot): void {
    const local = performance.now() / 1000;
    const last = this.buf.at(-1);
    if (!last || s.time < last.t) {
      this.buf = [];
      this.clockOffset = local - s.time;
    } else {
      this.clockOffset = Math.min(local - s.time, this.clockOffset + 0.0005);
    }
    this.lateEst = Math.max(local - s.time - this.clockOffset, this.lateEst * 0.995);
    const want = clamp(0.06 + this.lateEst * 1.2, INTERP_DELAY, INTERP_MAX);
    this.interpDelay += (want - this.interpDelay) * 0.05;
    const kites = new Map(s.kites.map((k) => [k[0], k]));
    this.buf.push({ t: s.time, kites });
    if (this.buf.length > 40) this.buf.shift();
    this.lastSnap = s;
    this.syncPrediction(kites.get(this.me));
    this.setTouching(this.playing && s.touch.some(([a, b]) => a === this.me || b === this.me));
  }

  onCut(msg: CutMsg): void {
    const loser = this.visuals.get(msg.loser);
    const winner = this.visuals.get(msg.winner);
    const at = new THREE.Vector3(msg.at.x, msg.at.y, msg.at.z);
    if (loser) {
      const a = loser.info.anchor;
      const drift = new THREE.Vector3(loser.pos.x - a.x, 0, loser.pos.z - a.z);
      if (drift.lengthSq() < 0.01) drift.set(0, 0, -1);
      drift.normalize();
      loser.falling = {
        start: performance.now(),
        pos: loser.pos.clone(),
        drift: drift.clone().multiplyScalar(2.2 + Math.random()),
        side: new THREE.Vector3(-drift.z, 0, drift.x),
        phase: Math.random() * Math.PI * 2,
        cutAt: msg.winner ? at : loser.pos.clone(),
      };
    }
    if (winner) winner.recoil = performance.now();
    if (msg.winner) this.sparks.snap(at, winner ? TEAM_COLORS[winner.info.team] : '#ffffff');
    else this.burst(at, '#ffffff');
    if (msg.winner && (msg.winner === this.me || msg.loser === this.me)) {
      this.shake = { at: performance.now(), amp: msg.loser === this.me ? 0.16 : 0.08 };
      this.hud.flash(msg.winner === this.me);
    }
    if (!msg.winner && msg.loser === this.me) {
      this.hud.cheer(t('crashed'), t('respawn'), 'lose');
      navigator.vibrate?.([40, 40, 80]);
    }
    if (!winner || !loser) return;
    this.hud.feed(winner.info.name, loser.info.name, winner.info.team);
    const myTeam = this.visuals.get(this.me)?.info.team;
    if (msg.winner === this.me || msg.loser === this.me) chime(msg.winner === this.me);
    else snap();
    if (msg.winner === this.me && this.coachStep >= 3 && this.coachStep < 5) {
      this.coachStep = 5;
      this.coachDoneAt = performance.now();
    }
    if (msg.winner === this.me) {
      this.hud.cheer(t('cheer'), msg.streak > 1 ? t('streak', { n: msg.streak, p: msg.points }) : `${t('cheerSub')} +${msg.points}`, 'win');
      navigator.vibrate?.(60);
    } else if (msg.loser === this.me) {
      this.hud.cheer(t('youWereCut'), t('respawn'), 'lose');
      navigator.vibrate?.([40, 40, 80]);
    } else if (winner.info.team === myTeam) {
      this.hud.cheer(t('cheer'), `${winner.info.name} ✂ ${loser.info.name}`, 'team');
    }
  }

  private burst(at: THREE.Vector3, color: string) {
    const n = 40;
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos.set([at.x, at.y, at.z], i * 3);
      const v = new THREE.Vector3().randomDirection().multiplyScalar(4 + Math.random() * 8);
      vel.set([v.x, v.y, v.z], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.35, map: dotTexture(), transparent: true, depthWrite: false }));
    this.world.add(points);
    this.bursts.push({ points, vel, start: performance.now() });
  }

  private syncPrediction(k: KiteSnap | undefined) {
    if (!k) {
      this.pred = null;
      return;
    }
    if (k[5] !== 1) {
      if (this.pred) this.pred.alive = false;
      this.predLife = k[10];
      return;
    }
    if (!this.pred || !this.pred.alive || this.predLife !== k[10]) {
      this.pred = { ...newKite(), phi: k[1], theta: k[2], len: k[3], heading: k[4], spinDir: k[11] || 1 };
      this.predLife = k[10];
    } else if (Math.hypot(k[1] - this.pred.phi, k[2] - this.pred.theta) > 0.25) {
      this.pred.phi += (k[1] - this.pred.phi) * 0.3;
      this.pred.theta += (k[2] - this.pred.theta) * 0.3;
    }
    this.pred.hooked = k[9] === 1;
  }

  private updateSpan() {
    const buf = this.buf;
    const empty = new Map<string, KiteSnap>();
    if (!buf.length) {
      this.span = { a: empty, b: empty, f: 0 };
      return;
    }
    const rt = performance.now() / 1000 - this.clockOffset - this.interpDelay;
    const last = buf.length - 1;
    if (last > 0 && rt >= buf[last].t) {
      const a = buf[last - 1];
      const b = buf[last];
      const gap = b.t - a.t;
      this.span = { a: a.kites, b: b.kites, f: gap > 0 ? Math.min((rt - a.t) / gap, 1 + EXTRAPOLATE / gap) : 1 };
      return;
    }
    let i = last;
    while (i > 0 && buf[i].t > rt) i--;
    const a = buf[i];
    const b = buf[Math.min(i + 1, last)];
    this.span = { a: a.kites, b: b.kites, f: b.t > a.t ? clamp((rt - a.t) / (b.t - a.t), 0, 1) : 0 };
  }

  private kiteState(id: string): { phi: number; theta: number; len: number; heading: number; alive: boolean; wear: number; pulling: boolean; lettingOut: boolean } | null {
    const latest = this.buf.at(-1)?.kites.get(id);
    if (!latest) return null;
    if (id === this.me && this.pred) {
      const p = this.pred;
      return { phi: p.phi, theta: p.theta, len: p.len, heading: p.heading, alive: p.alive, wear: latest[6], pulling: p.pulling, lettingOut: p.lettingOut };
    }
    const b = this.span.b.get(id) ?? latest;
    let a = this.span.a.get(id) ?? b;
    if (a[5] !== b[5] || a[10] !== b[10]) a = b;
    const f = this.span.f;
    const lerp = (x: number, y: number) => x + (y - x) * f;
    return {
      phi: lerp(a[1], b[1]),
      theta: lerp(a[2], b[2]),
      len: lerp(a[3], b[3]),
      heading: a[4] + wrapAngle(b[4] - a[4]) * f,
      alive: b[5] === 1,
      wear: latest[6],
      pulling: b[7] === 1,
      lettingOut: b[8] === 1,
    };
  }

  private stepPrediction(now: number, dt: number, maxLine: number) {
    const p = this.pred;
    if (!p?.alive || !this.lastSnap) return;
    stepKite(p, this.currentInput(), dt, this.lastSnap.wind, maxLine, this.lastSnap.cross ?? 0);
    if (now - this.lastStateSent < STATE_SEND_MS) return;
    this.lastStateSent = now;
    this.onState?.({ life: this.predLife, phi: p.phi, theta: p.theta, len: p.len, heading: p.heading, pulling: p.pulling, letOut: p.lettingOut });
  }

  readonly perf = { frames: 0, worstMs: 0 };

  get lowMode(): boolean {
    return this.low;
  }

  private frame() {
    const now = performance.now();
    const time = now / 1000;
    this.perf.frames++;
    this.perf.worstMs = Math.max(this.perf.worstMs, now - this.lastFrame);
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.watchFps(now);
    this.animateRain(dt);

    this.animateBackgroundKites(time);
    if (this.scenery) animateScenery(this.scenery, time);

    if (this.playing && this.room) this.updatePlay(now, time, dt);
    else this.updateMenuCamera(time);

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      const age = (now - b.start) / 1000;
      const attr = b.points.geometry.attributes.position as THREE.BufferAttribute;
      for (let j = 0; j < attr.count; j++) {
        attr.setXYZ(j, attr.getX(j) + b.vel[j * 3] * dt, attr.getY(j) + (b.vel[j * 3 + 1] - age * 6) * dt, attr.getZ(j) + b.vel[j * 3 + 2] * dt);
      }
      attr.needsUpdate = true;
      (b.points.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - age);
      if (age > 1) {
        this.world.remove(b.points);
        b.points.geometry.dispose();
        this.bursts.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  capture(): string | null {
    try {
      this.renderer.render(this.scene, this.camera);
      return this.renderer.domElement.toDataURL('image/jpeg', 0.85);
    } catch {
      return null;
    }
  }

  private updateMenuCamera(time: number) {
    const sh = this.loc?.standHeight ?? 0;
    const a = this.visuals.get(this.me)?.info.anchor;
    if (a) this.camera.position.set(a.x, a.y + CAM_UP, a.z + CAM_BACK);
    else this.camera.position.set(Math.sin(time * 0.05) * 4, sh + 2.5, 2);
    this.camera.lookAt(this.camera.position.x + Math.sin(time * 0.07) * 40, sh + 28, -80);
  }

  private updatePlay(now: number, time: number, dt: number) {
    const meV = this.visuals.get(this.me);
    const tmp = new THREE.Vector3();
    this.updateSpan();
    if (meV) this.stepPrediction(now, dt, meV.info.maxLine);

    if (meV) {
      const a = meV.info.anchor;
      const st = this.kiteState(this.me);
      const target = st?.alive ? meV.pos : new THREE.Vector3(a.x, a.y + 25, a.z - 45);
      const flat = new THREE.Vector3(target.x - a.x, 0, target.z - a.z);
      if (flat.lengthSq() < 1) flat.set(0, 0, -1);
      flat.normalize();
      const eye = new THREE.Vector3(a.x - flat.x * CAM_BACK, a.y + CAM_UP, a.z - flat.z * CAM_BACK);
      if (!this.camReady) {
        this.camPos.copy(eye);
        this.camReady = true;
      }
      this.camPos.lerp(eye, 0.05);
      this.camera.position.copy(this.camPos);
      const to = target.clone().sub(this.camPos);
      const yaw = Math.atan2(to.x, -to.z);
      const elev = Math.atan2(to.y, Math.hypot(to.x, to.z));
      const pitch = Math.min(0.8, Math.max(0.24, elev - 0.06));
      const desired = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(50).add(this.camPos);
      this.lookTarget.lerp(desired, 0.08);
      this.camera.lookAt(this.lookTarget);

      if (this.lastSnap && this.lastSnap !== this.hudSnap) {
        this.hudSnap = this.lastSnap;
        this.hud.update(this.lastSnap, st?.len ?? 0, meV.info.maxLine);
        this.hud.setSafe(!!st?.alive && st.len < SAFE_LINE && !this.room?.settings.practice && this.tipId !== 'letout');
        this.hud.setCompass(this.viewBearing(), this.liveHere()?.dir ?? null, this.lastSnap.wind * 18);
      }
    } else {
      this.updateMenuCamera(time);
    }

    this.updateNear();
    const tags: { v: KiteVisual; x: number; y: number; depth: number }[] = [];
    for (const v of this.visuals.values()) {
      const st = this.kiteState(v.info.id);
      if (!st) {
        v.kite.visible = v.line.visible = false;
        v.tag.hidden = true;
        continue;
      }
      if (st.alive && v.falling) v.falling = null;

      if (st.alive) {
        const p = kitePosition(v.info.anchor, st);
        const mine = v.info.id === this.me;
        const jump = (v.pos.x - p.x) ** 2 + (v.pos.y - p.y) ** 2 + (v.pos.z - p.z) ** 2 > SNAP_DIST * SNAP_DIST;
        if (mine || jump || !v.kite.visible) v.pos.set(p.x, p.y, p.z);
        else v.pos.lerp(tmp.set(p.x, p.y, p.z), 1 - Math.exp(-dt * SMOOTH_RATE));
        v.heading = st.heading;
        this.orientKite(v, st.phi, st.theta, st.heading, time);
        if (v.flyer) v.flyer.rotation.y = Math.atan2(-(p.x - v.info.anchor.x), -(p.z - v.info.anchor.z));
        v.kite.visible = true;
      } else if (v.falling) {
        const f = v.falling;
        const age = (now - f.start) / 1000;
        const sway = Math.sin(age * 2.3 + f.phase);
        v.pos.copy(f.pos).addScaledVector(f.drift, age).addScaledVector(f.side, sway * 1.4);
        v.pos.y -= 1.3 * age + 0.6 * Math.abs(sway);
        v.kite.position.copy(v.pos);
        v.kite.rotation.z = sway * 0.7;
        v.kite.rotation.x = 0.3 + Math.cos(age * 2.3 + f.phase) * 0.35;
        v.kite.visible = v.pos.y > -2;
      } else {
        v.kite.visible = false;
      }

      const mine = v.info.id === this.me;
      const hand = handPoint(v.info.anchor);
      const start = new THREE.Vector3(hand.x, hand.y, hand.z);
      if (st.alive) {
        const rec = (now - v.recoil) / 1000;
        const flick = rec < 0.7 ? Math.sin(rec * 28) * Math.exp(-rec * 6) : 0;
        this.drawLine(v.line, start, v.pos, stringSag(st) * (1 + flick * 1.6), stringBow(this.lastSnap?.cross ?? 0) + flick * 0.03, v.shake);
        this.paintLine(v, st.len);
        v.line.visible = true;
      } else {
        const cutAt = v.falling?.cutAt ?? v.pos;
        const dir = new THREE.Vector3(cutAt.x - start.x, 0, cutAt.z - start.z);
        if (dir.lengthSq() < 0.01) dir.set(0, 0, -1);
        dir.normalize();
        const lower = new THREE.Vector3(start.x, start.y - 1.15, start.z);
        const rest = lower.clone().addScaledVector(dir, 3.5).setY(0.06);
        const k = v.falling ? Math.min(1, (now - v.falling.start) / 1400) : 1;
        const ease = k * k;
        this.paintLine(v, 0);
        this.drawLine(v.line, start.clone().lerp(lower, ease), cutAt.clone().lerp(rest, ease), 0.02 + 0.22 * Math.sin(Math.PI * Math.min(1, k * 1.4)));
        v.line.visible = true;
      }
      if (v.flyer) this.poseFlyer(v.flyer, st.alive, dt);

      const screen = v.pos.clone().add(new THREE.Vector3(0, KITE_SCALE * 0.9, 0)).project(this.camera);
      const visible = st.alive && screen.z < 1 && Math.abs(screen.x) < 1.1 && Math.abs(screen.y) < 1.1;
      v.tag.hidden = !visible;
      if (visible) {
        tags.push({ v, x: ((screen.x + 1) / 2) * innerWidth, y: ((1 - screen.y) / 2) * innerHeight, depth: screen.z });
        v.tagBar.style.width = `${Math.max(0, 1 - st.wear) * 100}%`;
        this.markHeight(v, meV);
      }
    }
    this.placeTags(tags);
    this.updateFight(now, dt, meV);
    this.updatePointer(meV);
    this.updateRadar(meV);
    this.updateCoach(now, dt);

    this.sendInput(now);
  }

  private updateFight(now: number, dt: number, meV: KiteVisual | undefined) {
    const pairs = this.playing ? (this.lastSnap?.touch ?? []) : [];
    const shaking = new Set<string>();
    let mine: { me: number; foe: number } | null = null;
    const bow = stringBow(this.lastSnap?.cross ?? 0);
    for (const [ia, ib] of pairs) {
      const a = this.visuals.get(ia);
      const b = this.visuals.get(ib);
      const sa = this.kiteState(ia);
      const sb = this.kiteState(ib);
      if (!a || !b || !sa?.alive || !sb?.alive) continue;
      const wear = Math.max(sa.wear, sb.wear);
      a.shake = 0.03 + sa.wear * 0.15;
      b.shake = 0.03 + sb.wear * 0.15;
      shaking.add(ia).add(ib);
      const pa = stringPath(handPoint(a.info.anchor), a.pos, stringSag(sa), 16, bow);
      const pb = stringPath(handPoint(b.info.anchor), b.pos, stringSag(sb), 16, bow);
      const hit = pathDistance(pa, pb).point;
      this.sparks.rub(new THREE.Vector3(hit.x, hit.y, hit.z), 25 + 110 * wear, dt, [TEAM_COLORS[a.info.team], TEAM_COLORS[b.info.team]]);
      if (ia === this.me) mine = { me: sa.wear, foe: sb.wear };
      else if (ib === this.me) mine = { me: sb.wear, foe: sa.wear };
    }
    for (const v of this.visuals.values()) if (!shaking.has(v.info.id)) v.shake = 0;
    this.sparks.update(dt);
    this.hud.setTug(mine ? (1 - mine.me) / Math.max(0.01, 2 - mine.me - mine.foe) : null);
    setScrapeLevel(mine ? mine.me : 0);
    if (mine && now - this.lastBuzz > 380 - 300 * Math.max(mine.me, mine.foe)) {
      this.lastBuzz = now;
      navigator.vibrate?.(12);
    }
    const age = (now - this.shake.at) / 1000;
    if (age < 0.35 && meV) {
      const amp = this.shake.amp * (1 - age / 0.35);
      this.camera.position.x += (Math.random() - 0.5) * amp;
      this.camera.position.y += (Math.random() - 0.5) * amp;
    }
  }

  private markHeight(v: KiteVisual, meV: KiteVisual | undefined) {
    if (!v.tagHt || !meV || v.info.team === meV.info.team) return;
    const side = this.kiteState(this.me)?.alive ? heightSide(v.pos.y, meV.pos.y) : null;
    if (side === v.side) return;
    v.side = side;
    v.tagHt.textContent = side === 'up' ? '▲' : side === 'down' ? '▼' : '';
    v.tagHt.className = `ht${side ? ` ${side}` : ''}`;
  }

  private updateRadar(meV: KiteVisual | undefined) {
    if (!meV || !this.playing) return;
    const d = this.camera.getWorldDirection(this.tmpDir);
    const yaw = Math.atan2(d.x, -d.z);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const me = meV.info.anchor;
    const pts: { x: number; y: number; v: KiteVisual }[] = [];
    let far = 0;
    for (const v of this.visuals.values()) {
      if (!this.kiteState(v.info.id)?.alive) continue;
      const dx = v.pos.x - me.x;
      const dz = v.pos.z - me.z;
      const x = dx * cos + dz * sin;
      const y = dx * sin - dz * cos;
      far = Math.max(far, Math.hypot(x, y));
      pts.push({ x, y, v });
    }
    this.radarRange += (Math.max(25, far * 1.15) - this.radarRange) * 0.05;
    const dots: RadarDot[] = pts.map(({ x, y, v }) => ({ x: x / this.radarRange, y: y / this.radarRange, team: v.info.team, mine: v.info.id === this.me }));
    const touch = this.touchingNow ? this.lastSnap?.touch.find(([a, b]) => a === this.me || b === this.me) : undefined;
    const foe = touch ? this.visuals.get(touch[0] === this.me ? touch[1] : touch[0]) : undefined;
    this.hud.setTouchSide(foe ? heightSide(meV.pos.y, foe.pos.y) : null);
    this.hud.radar(dots);
  }

  private updatePointer(meV: KiteVisual | undefined) {
    if (!meV || !this.kiteState(this.me)?.alive) return this.hud.pointer(null);
    let best: KiteVisual | null = null;
    let bestD = Infinity;
    for (const v of this.visuals.values()) {
      if (v.info.team === meV.info.team || !this.kiteState(v.info.id)?.alive) continue;
      const d = v.pos.distanceTo(meV.pos);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    if (!best) return this.hud.pointer(null);
    const p = best.pos.clone().project(this.camera);
    const behind = p.z > 1;
    let x = behind ? -p.x : p.x;
    let y = behind ? -p.y : p.y;
    const side = heightSide(best.pos.y, meV.pos.y);
    const mark = side === 'up' ? ' ▲' : side === 'down' ? ' ▼' : '';
    const label = `${best.info.name} · ${Math.round(bestD)} m${mark}`;
    const toScreen = (nx: number, ny: number) => [((nx + 1) / 2) * innerWidth, ((1 - ny) / 2) * innerHeight];
    if (!behind && Math.abs(x) < 0.9 && Math.abs(y) < 0.85) {
      const [sx, sy] = toScreen(x, y);
      return this.hud.pointer({ x: sx, y: sy, angle: 0, onScreen: true, label: `${Math.round(bestD)} m${mark}` });
    }
    if (Math.abs(x) + Math.abs(y) < 1e-3) y = -1;
    const m = Math.max(Math.abs(x) / 0.85, Math.abs(y) / 0.7);
    x /= m;
    y /= m;
    const [sx, sy] = toScreen(x, y);
    this.hud.pointer({ x: sx, y: sy, angle: Math.atan2(-y, x), onScreen: false, label });
  }

  private updateCoach(now: number, dt: number) {
    if (!this.room?.settings.practice) return this.updateTips(now);
    const input = this.currentInput();
    const alive = !!this.kiteState(this.me)?.alive;
    const step = this.coachStep;
    if ((step === 0 && input.pull && alive) || (step === 1 && input.steer !== 0) || (step === 2 && input.letOut)) this.coachAcc += dt;
    if (step <= 2 && this.coachAcc > 1.2) {
      this.coachStep++;
      this.coachAcc = 0;
    }
    if (step === 3 && this.touchingNow) this.coachStep = 4;
    if (step === 4) {
      this.coachAcc = this.touchingNow ? 0 : this.coachAcc + dt;
      if (this.coachAcc > 1.5) {
        this.coachStep = 3;
        this.coachAcc = 0;
      }
    }
    if (this.coachStep === 5 && now - this.coachDoneAt > 7000) return this.hud.coach(null);
    const keys: Key[] = TOUCH ? ['coach1t', 'coach2t', 'coach3t', 'coach4', 'coach5', 'coach6'] : ['coach1', 'coach2', 'coach3', 'coach4', 'coach5', 'coach6'];
    this.hud.coach(t(keys[this.coachStep]), this.coachStep < 5 ? this.coachStep + 1 : 0, 5);
  }

  private updateTips(now: number) {
    const room = this.room;
    const st = this.kiteState(this.me);
    if (!room || !st) return this.hud.coach(null);
    const seen = tipsSeen();
    const humans = room.players.filter((p) => !p.bot).length;
    const cross = Math.abs(this.lastSnap?.cross ?? 0);
    const wanted: Record<TipId, boolean> = {
      letout: st.alive && st.len < SAFE_LINE,
      cut: st.alive && st.len >= SAFE_LINE,
      wind: st.alive && st.len >= SAFE_LINE && cross > 0.005,
      voice: humans > 1 && !this.voiceOn,
    };
    if (this.tipId) {
      const shown = now - this.tipSince;
      const done =
        (this.tipId === 'letout' && !wanted.letout && shown > 1500) ||
        (this.tipId === 'cut' && (this.touchingNow || shown > 9000)) ||
        (this.tipId === 'wind' && shown > 8000) ||
        (this.tipId === 'voice' && (this.voiceOn || shown > 8000));
      if (done) {
        markTipSeen(this.tipId);
        this.tipId = null;
        this.tipGapUntil = now + 2500;
        this.hud.highlight('compass', false);
        return this.hud.coach(null);
      }
    } else if (now > this.tipGapUntil) {
      this.tipId = TIP_ORDER.find((id) => !seen.includes(id) && wanted[id]) ?? null;
      this.tipSince = now;
    }
    if (!this.tipId) return this.hud.coach(null);
    this.hud.highlight('compass', this.tipId === 'wind');
    const key: Key = this.tipId === 'letout' ? (TOUCH ? 'tipLetoutT' : 'tipLetout') : this.tipId === 'cut' ? 'tipCut' : this.tipId === 'wind' ? 'tipWind' : 'tipVoice';
    this.hud.coach(t(key), TIP_ORDER.indexOf(this.tipId) + 1, TIP_ORDER.length);
  }

  private placeTags(tags: { v: KiteVisual; x: number; y: number; depth: number }[]) {
    const placed: { x: number; y: number; w: number }[] = [];
    tags.sort((a, b) => a.depth - b.depth);
    for (const tag of tags) {
      const w = tag.v.tag.offsetWidth || 80;
      const h = (tag.v.tag.offsetHeight || 22) + 2;
      let y = tag.y;
      for (let guard = 0; guard < 6; guard++) {
        const hit = placed.find((p) => Math.abs(p.x - tag.x) < (p.w + w) / 2 && Math.abs(p.y - y) < h);
        if (!hit) break;
        y = hit.y - h;
      }
      placed.push({ x: tag.x, y, w });
      tag.v.tag.style.transform = `translate(${tag.x}px, ${y}px) translate(-50%, -100%)`;
      tag.v.tag.style.zIndex = String(100 - placed.length);
    }
  }

  private orientKite(v: KiteVisual, phi: number, theta: number, heading: number, time: number) {
    const a = v.info.anchor;
    const n = new THREE.Vector3(a.x, a.y, a.z).sub(v.pos).normalize();
    const eTheta = new THREE.Vector3(-Math.sin(phi) * Math.sin(theta), Math.cos(theta), Math.cos(phi) * Math.sin(theta));
    const ePhi = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi));
    const nose = eTheta.multiplyScalar(Math.cos(heading)).add(ePhi.multiplyScalar(Math.sin(heading))).normalize();
    const right = new THREE.Vector3().crossVectors(nose, n).normalize();
    const up = new THREE.Vector3().crossVectors(n, right).normalize();
    const m = new THREE.Matrix4().makeBasis(right, up, n);
    v.kite.quaternion.setFromRotationMatrix(m);
    v.kite.rotateY(Math.sin(time * 3 + a.x) * 0.12);
    v.kite.position.copy(v.pos);
    v.kite.scale.setScalar(KITE_SCALE * clamp(0.6 + (v.pos.y - a.y) / 30, 0.6, 1));
    animateRibbons(v.ribbons, time + a.x);
  }

  private poseFlyer(flyer: THREE.Group, holding: boolean, dt: number) {
    const target = holding ? ARM_UP : ARM_DOWN;
    const k = Math.min(1, dt * 6);
    for (const arm of flyer.children) {
      if (arm.name !== 'arm') continue;
      arm.rotation.x += (target - arm.rotation.x) * k;
    }
  }

  private updateNear() {
    const bow = stringBow(this.lastSnap?.cross ?? 0);
    const paths = new Map<string, Vec3[]>();
    for (const v of this.visuals.values()) {
      v.near = null;
      const st = this.kiteState(v.info.id);
      if (this.playing && st?.alive && v.kite.visible) paths.set(v.info.id, stringPath(handPoint(v.info.anchor), v.pos, stringSag(st), NEAR_SEGMENTS, bow));
    }
    const list = [...paths.keys()];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = this.visuals.get(list[i])!;
        const b = this.visuals.get(list[j])!;
        if (a.info.team === b.info.team) continue;
        const pa = paths.get(list[i])!;
        const pb = paths.get(list[j])!;
        const hit = pathDistance(pa.slice(NEAR_SKIP), pb.slice(NEAR_SKIP));
        if (hit.dist > NEAR_START) continue;
        for (const [v, path] of [[a, pa], [b, pb]] as const) {
          if (v.near && v.near.d <= hit.dist) continue;
          v.near = { d: hit.dist, t: nearestIndex(path, hit.point) / NEAR_SEGMENTS };
        }
      }
    }
  }

  private paintLine(v: KiteVisual, len: number) {
    const fill = len > 0 ? len / Math.max(1, v.info.maxLine) : 0;
    const glow = v.near && len > 0 ? Math.min(1, Math.max(0, (NEAR_START - v.near.d) / (NEAR_START - CONTACT_DIST))) : 0;
    const key = len > 0 ? `${Math.round(len)}|${Math.round(glow * 10)}|${v.near ? Math.round(v.near.t * 20) : -1}` : '0';
    if (v.paint === key) return;
    v.paint = key;
    const mine = v.info.id === this.me;
    if (!(mine && this.touchingNow)) v.line.material.linewidth = (mine ? LINE_MINE : LINE_OTHER) * (1 + glow * 0.9);
    const attr = v.line.geometry.attributes.instanceColorStart as THREE.InterleavedBufferAttribute;
    const arr = attr.data.array as Float32Array;
    const base = lineTint(fill);
    const bead = this.tmpColor.set(TEAM_COLORS[v.info.team]);
    const n = LINE_POINTS - 1;
    for (let i = 0; i < n; i++) {
      const d0 = len - (i / n) * len;
      const d1 = len - ((i + 1) / n) * len;
      let c = len > 0 && Math.floor(d0 / BEAD_EVERY) > Math.floor(d1 / BEAD_EVERY) && d1 > 1 ? bead : base;
      if (glow > 0 && v.near) {
        const off = (i + 0.5) / n - v.near.t;
        const w = Math.min(1, glow * 1.3) * Math.exp(-(off * off) / (2 * NEAR_SPREAD * NEAR_SPREAD));
        if (w > 0.02) c = this.glowColor.copy(c).lerp(NEAR_HOT, w);
      }
      arr.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
    }
    attr.data.needsUpdate = true;
  }

  private readonly tmpColor = new THREE.Color();
  private readonly glowColor = new THREE.Color();

  private drawLine(line: Line2, from: THREE.Vector3, to: THREE.Vector3, sag: number, bow = 0, shake = 0) {
    const start = line.geometry.attributes.instanceStart as THREE.InterleavedBufferAttribute;
    const buf = start.data;
    const arr = buf.array as Float32Array;
    const pts = stringPath(from, to, sag, LINE_POINTS - 1, bow);
    if (shake > 0) {
      const n = pts.length - 1;
      for (let i = 1; i < n; i++) {
        const w = Math.sin((Math.PI * i) / n) * shake;
        pts[i] = { x: pts[i].x + (Math.random() - 0.5) * w, y: pts[i].y + (Math.random() - 0.5) * w, z: pts[i].z + (Math.random() - 0.5) * w };
      }
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      arr.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
    }
    buf.needsUpdate = true;
  }

  private bindInput(canvas: HTMLCanvasElement) {
    window.addEventListener('pointerdown', unlockSfx, { once: true });
    window.addEventListener('keydown', unlockSfx, { once: true });
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (this.playing && ['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouse.pull = this.mouse.letOut = false;
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (e.button === 0) this.mouse.pull = true;
      if (e.button === 2) this.mouse.letOut = true;
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.mouse.pull = false;
      if (e.button === 2) this.mouse.letOut = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private currentInput(): PlayerInput {
    if (!this.inputEnabled) return { steer: 0, pull: false, letOut: false };
    const k = this.keys;
    const c = this.hud.controls;
    let steer = c.steer;
    if (k.has('KeyA') || k.has('ArrowLeft')) steer -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) steer += 1;
    const pull = c.pull || this.mouse.pull || k.has('Space') || k.has('KeyW') || k.has('ArrowUp');
    const letOut = c.letOut || this.mouse.letOut || k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyS') || k.has('ArrowDown');
    return { steer: Math.max(-1, Math.min(1, steer)), pull, letOut };
  }

  private sendInput(now: number) {
    const input = this.currentInput();
    this.hud.setPressed(input.pull, input.letOut && !input.pull);
    const key = `${input.steer}|${input.pull}|${input.letOut}`;
    if (key !== this.lastSent || now - this.lastSentAt > 250) {
      this.lastSent = key;
      this.lastSentAt = now;
      this.onInput?.(input);
    }
  }

  private resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.lineResolution.set(w, h);
    for (const v of this.visuals.values()) v.line.material.resolution.set(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 75 : 62;
    this.camera.updateProjectionMatrix();
  }
}
