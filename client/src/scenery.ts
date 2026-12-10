import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LocationDef } from '../../shared/config.ts';

type Rng = () => number;

function mulberry(seed: number): Rng {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let windowTex: THREE.CanvasTexture | null = null;
function getWindowTexture(): THREE.CanvasTexture {
  if (windowTex) return windowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#6b7a8f';
  g.fillRect(16, 14, 32, 30);
  g.fillStyle = '#c9d4de';
  g.fillRect(18, 16, 13, 26);
  g.fillStyle = '#4c5666';
  g.fillRect(33, 16, 13, 26);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(12, 44, 40, 4);
  windowTex = new THREE.CanvasTexture(c);
  windowTex.wrapS = windowTex.wrapT = THREE.RepeatWrapping;
  windowTex.colorSpace = THREE.SRGBColorSpace;
  windowTex.magFilter = THREE.LinearFilter;
  windowTex.userData.shared = true;
  return windowTex;
}

const matCache = new Map<string, THREE.Material>();
function lambert(color: string, opts: { windows?: boolean; flat?: boolean } = {}): THREE.Material {
  const key = `${color}|${opts.windows ? 1 : 0}|${opts.flat ? 1 : 0}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, map: opts.windows ? getWindowTexture() : null, flatShading: opts.flat });
    m.userData.shared = true;
    matCache.set(key, m);
  }
  return m;
}

const gold = () => {
  const key = 'gold';
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: '#e7b53c', metalness: 0.75, roughness: 0.3, emissive: '#6a4400', emissiveIntensity: 0.35 });
    m.userData.shared = true;
    matCache.set(key, m);
  }
  return m;
};

function windowBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const faces: [number, number][] = [[d, h], [d, h], [0, 0], [0, 0], [w, h], [w, h]];
  faces.forEach(([fw, fh], f) => {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      if (fw === 0) uv.setXY(i, 0.02, 0.02);
      else uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(fw / 3.2)), uv.getY(i) * Math.max(1, Math.round(fh / 3.4)));
    }
  });
  return g;
}

const BUILDING_COLORS = ['#e8c9a0', '#d98e73', '#f1e3c6', '#b9c9d6', '#e7b0b9', '#c9d8a8', '#f0cf8a', '#a7b8c8', '#dba57c'];

function building(group: THREE.Group, x: number, z: number, w: number, h: number, d: number, color: string, rng: Rng) {
  const m = new THREE.Mesh(windowBox(w, h, d), lambert(color, { windows: true }));
  m.position.set(x, h / 2, z);
  group.add(m);
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.6, d + 0.3), lambert(shade(color, -0.12)));
  parapet.position.set(x, h + 0.3, z);
  group.add(parapet);
  if (rng() < 0.45) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.4, 10), lambert(rng() < 0.5 ? '#2f5fb3' : '#222831'));
    tank.position.set(x + (rng() - 0.5) * w * 0.5, h + 1.3, z + (rng() - 0.5) * d * 0.5);
    group.add(tank);
  }
  if (rng() < 0.3) {
    const shed = new THREE.Mesh(new THREE.BoxGeometry(w * 0.3, 2.2, d * 0.3), lambert(shade(color, 0.08)));
    shed.position.set(x - w * 0.2, h + 1.1, z - d * 0.2);
    group.add(shed);
  }
}

function shade(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amt)));
  return `#${c.getHexString()}`;
}

function stupa(group: THREE.Group, x: number, z: number, s: number, y = 0) {
  const g = new THREE.Group();
  const base = lambert('#f4ead2');
  for (let i = 0; i < 3; i++) {
    const w = (6 - i * 1.4) * s;
    const step = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9 * s, w), i === 0 ? base : gold());
    step.position.y = (0.45 + i * 0.9) * s;
    g.add(step);
  }
  const profile: THREE.Vector2[] = [
    [0, 0], [2.4, 0], [2.4, 0.3], [2.1, 0.6], [2.3, 1.2], [2.1, 2.4], [1.6, 3.4], [1.0, 4.0], [1.05, 4.4],
    [0.8, 4.7], [0.85, 5.1], [0.6, 5.4], [0.45, 6.4], [0.3, 7.4], [0.18, 8.2], [0.32, 8.4], [0.08, 9.4], [0, 9.8],
  ].map(([a, b]) => new THREE.Vector2(a * s, b * s));
  const bell = new THREE.Mesh(new THREE.LatheGeometry(profile, 24), gold());
  bell.position.y = 2.7 * s;
  g.add(bell);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22 * s, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff6d8' }));
  orb.position.y = 12.6 * s;
  g.add(orb);
  for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const mini = new THREE.Mesh(new THREE.ConeGeometry(0.35 * s, 2 * s, 8), gold());
    mini.position.set(dx * 2.6 * s, 3.7 * s, dz * 2.6 * s);
    g.add(mini);
  }
  g.position.set(x, y, z);
  group.add(g);
}

function tree(group: THREE.Group, x: number, z: number, s: number, rng: Rng, y = 0) {
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * s, 0.25 * s, 2 * s, 6), lambert('#6b4a2b'));
  trunk.position.set(x, y + s, z);
  group.add(trunk);
  const greens = ['#3f7d3a', '#4f8f3f', '#2e6b35', '#5a9a46'];
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 * s, 0), lambert(greens[Math.floor(rng() * greens.length)], { flat: true }));
  crown.position.set(x, y + 2.8 * s, z);
  crown.scale.y = 0.85;
  crown.rotation.y = rng() * 3;
  group.add(crown);
}

function palm(group: THREE.Group, x: number, z: number, s: number, rng: Rng) {
  const h = 7 * s;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * s, 0.25 * s, h, 6), lambert('#8a6a43'));
  trunk.position.set(x, h / 2, z);
  trunk.rotation.z = (rng() - 0.5) * 0.2;
  group.add(trunk);
  for (let i = 0; i < 6; i++) {
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.4 * s, 3.2 * s, 4), lambert('#3c8a3a', { flat: true }));
    leaf.position.set(x, h, z);
    leaf.rotation.set(Math.PI / 2 - 0.5, (i / 6) * Math.PI * 2, 0, 'YXZ');
    leaf.translateY(1.4 * s);
    group.add(leaf);
  }
}

function water(group: THREE.Group, x: number, z: number, w: number, d: number, color: string, y = 0.05) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshPhongMaterial({ color, shininess: 80, specular: '#ffffff', transparent: true, opacity: 0.92 }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  group.add(m);
  return m;
}

function boat(group: THREE.Group, x: number, z: number, rot: number, color: string) {
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 7), lambert(color));
  hull.position.set(x, 0.3, z);
  hull.rotation.y = rot;
  group.add(hull);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 2.5), lambert('#d8c79a'));
  roof.position.set(x, 1.3, z);
  roof.rotation.y = rot;
  group.add(roof);
}

function pyatthat(group: THREE.Group, x: number, z: number, s: number, y = 0, color = '#7a2e1f') {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(4 * s, 3 * s, 4 * s), lambert('#a8452d'));
  base.position.y = 1.5 * s;
  g.add(base);
  for (let i = 0; i < 5; i++) {
    const r = (3.4 - i * 0.55) * s;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(r, 1.2 * s, 4), lambert(color, { flat: true }));
    roof.rotation.y = Math.PI / 4;
    roof.position.y = (3.6 + i * 1.1) * s;
    g.add(roof);
  }
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.25 * s, 2.4 * s, 8), gold());
  spire.position.y = 9.9 * s;
  g.add(spire);
  g.position.set(x, y, z);
  group.add(g);
}

const TRAIN_SPEED = 9;
const TRAIN_SPAN = 1400;
const TRACKS = [-24, -38];

function stationSign(group: THREE.Group, x: number, z: number) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const draw = () => {
    g.fillStyle = '#f5d33b';
    g.fillRect(0, 0, 512, 160);
    g.strokeStyle = '#1b1b1b';
    g.lineWidth = 10;
    g.strokeRect(5, 5, 502, 150);
    g.fillStyle = '#1b1b1b';
    g.textAlign = 'center';
    g.font = 'bold 54px Padauk, sans-serif';
    g.fillText('ကြည့်မြင်တိုင်', 256, 72);
    g.font = 'bold 40px sans-serif';
    g.fillText('KYIMYINDAING', 256, 128);
    tex.needsUpdate = true;
  };
  draw();
  void document.fonts?.ready.then(draw);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(7, 2.2), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  board.position.set(x, 4.2, z);
  group.add(board);
  for (const sx of [-3, 3]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.2, 6), lambert('#2b2b2b'));
    post.position.set(x + sx, 2.1, z - 0.05);
    group.add(post);
  }
}

function railTrack(group: THREE.Group, z: number) {
  const bed = new THREE.Mesh(new THREE.BoxGeometry(TRAIN_SPAN + 200, 0.25, 5), lambert('#6b6156'));
  bed.position.set(0, 0.12, z);
  group.add(bed);
  for (const off of [-0.75, 0.75]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(TRAIN_SPAN + 200, 0.18, 0.12), lambert('#a9a9a9'));
    rail.position.set(0, 0.34, z + off);
    group.add(rail);
  }
}

function train(group: THREE.Group, z: number, cars: number, phase: number) {
  const t = new THREE.Group();
  for (let i = 0; i < cars; i++) {
    const car = new THREE.Group();
    const lower = new THREE.Mesh(new THREE.BoxGeometry(17, 1.5, 3), lambert('#2f5fa8'));
    lower.position.y = 1.35;
    car.add(lower);
    const upper = new THREE.Mesh(windowBox(17, 1.9, 3), lambert('#efe6cf', { windows: true }));
    upper.position.y = 3.05;
    car.add(upper);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.4, 3.2), lambert('#8d8f93'));
    roof.position.y = 4.2;
    car.add(roof);
    car.position.x = i * 18;
    t.add(car);
  }
  t.position.set(0, 0.4, z);
  t.name = 'train';
  t.userData = { phase, length: cars * 18 };
  group.add(t);
}

function station(g: THREE.Group, rng: Rng) {
  for (const z of TRACKS) railTrack(g, z);
  const platform = new THREE.Mesh(new THREE.BoxGeometry(170, 0.9, 7), lambert('#c9b99c'));
  platform.position.set(0, 0.45, -31);
  g.add(platform);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(170, 0.05, 7.2), lambert('#e8c547'));
  edge.position.set(0, 0.92, -31);
  g.add(edge);
  for (let x = -70; x <= 70; x += 14) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3.6, 6), lambert('#4a4a4a'));
    post.position.set(x, 2.7, -31);
    g.add(post);
  }
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(150, 0.25, 6), lambert('#3f6b4a'));
  canopy.position.set(0, 4.6, -31);
  canopy.rotation.x = 0.06;
  g.add(canopy);
  stationSign(g, -12, -27.2);

  const hall = new THREE.Mesh(windowBox(34, 7, 10), lambert('#ecdcb8', { windows: true }));
  hall.position.set(-25, 3.5, -50);
  g.add(hall);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(21, 4, 4), lambert('#8f2f22', { flat: true }));
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1.15, 1, 0.38);
  roof.position.set(-25, 9, -50);
  g.add(roof);
  pyatthat(g, -25, -50, 0.55, 10.5, '#8f2f22');

  for (const z of [-17, -45]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(4, 8, 4), lambert('#9aa1a6'));
    tower.position.set(45, 4, z);
    g.add(tower);
  }
  const span = new THREE.Mesh(new THREE.BoxGeometry(4, 1.2, 32), lambert('#7d878c'));
  span.position.set(45, 8.4, -31);
  g.add(span);

  for (let x = -600; x <= 600; x += 45) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 9, 6), lambert('#5a5a5a'));
    pole.position.set(x, 4.5, -43);
    g.add(pole);
  }

  train(g, TRACKS[1], 6, 0);
  train(g, TRACKS[0], 5, 0.55);

  for (let i = 0; i < 60; i++) {
    const x = (rng() - 0.5) * 700;
    const z = -60 - rng() * 160;
    if (Math.abs(x + 25) < 26 && z > -62) continue;
    if (rng() < 0.35) palm(g, x, z, 1 + rng() * 0.4, rng);
    else tree(g, x, z, 1.1 + rng() * 1.3, rng);
  }
  for (let i = 0; i < 18; i++) tree(g, (rng() - 0.5) * 200, 18 + rng() * 50, 1 + rng(), rng);
  const hill = new THREE.Mesh(new THREE.SphereGeometry(70, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), lambert('#4a7d36', { flat: true }));
  hill.scale.y = 0.35;
  hill.position.set(380, 0, -620);
  g.add(hill);
  stupa(g, 380, -620, 5, 23);
}

function temple(group: THREE.Group, x: number, z: number, s: number, rng: Rng) {
  const brick = rng() < 0.5 ? '#a85a3a' : '#b8693f';
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const w = (9 - i * 2.2) * s;
    const step = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2 * s, w), lambert(shade(brick, i * 0.03), { flat: true }));
    step.position.y = (1.1 + i * 2.2) * s;
    g.add(step);
  }
  const top = new THREE.Mesh(new THREE.ConeGeometry(1.8 * s, 6 * s, 8), lambert(brick, { flat: true }));
  top.position.y = 9.6 * s;
  g.add(top);
  if (rng() < 0.3) {
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.4 * s, 2 * s, 8), gold());
    tip.position.y = 13.4 * s;
    g.add(tip);
  }
  g.position.set(x, 0, z);
  g.rotation.y = rng() * 0.3;
  group.add(g);
}

function balloon(group: THREE.Group, x: number, y: number, z: number, color: string) {
  const g = new THREE.Group();
  const env = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 12), lambert(color));
  env.scale.y = 1.2;
  g.add(env);
  const basket = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 1.4), lambert('#6b4a2b'));
  basket.position.y = -6.4;
  g.add(basket);
  g.position.set(x, y, z);
  g.userData.bob = Math.random() * 6;
  g.name = 'balloon';
  group.add(g);
}

function mountain(group: THREE.Group, x: number, z: number, r: number, h: number, color: string) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), lambert(color, { flat: true }));
  m.position.set(x, h / 2 - 2, z);
  m.rotation.y = x * 0.1;
  group.add(m);
}

function stiltHouse(group: THREE.Group, x: number, z: number, rng: Rng, floor = 2.2) {
  const wood = rng() < 0.5 ? '#8a6038' : '#a07246';
  for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, floor, 5), lambert('#4f3a22'));
    pole.position.set(x + dx, floor / 2, z + dz);
    group.add(pole);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 2.4, 4), lambert(wood, { flat: true }));
  body.position.set(x, floor + 1.2, z);
  group.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2.2, 4), lambert('#c7a35b', { flat: true }));
  roof.rotation.y = Math.PI / 4;
  roof.position.set(x, floor + 3.5, z);
  group.add(roof);
}

function karaweik(group: THREE.Group, x: number, z: number) {
  const g = new THREE.Group();
  for (const side of [-1, 1]) {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 34), gold());
    hull.position.set(side * 4, 1, 0);
    g.add(hull);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.2, 9, 8), gold());
    neck.position.set(side * 4, 5, -18);
    neck.rotation.x = -0.35;
    g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.3, 10, 8), gold());
    head.position.set(side * 4, 9.4, -19.8);
    g.add(head);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.4, 2.2, 6), lambert('#c43d2e'));
    beak.rotation.x = -Math.PI / 2;
    beak.position.set(side * 4, 9.2, -21.4);
    g.add(beak);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(1.6, 7, 6), gold());
    tail.position.set(side * 4, 4.5, 17);
    tail.rotation.x = 0.7;
    g.add(tail);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(11, 3, 24), lambert('#c43d2e'));
  deck.position.y = 3;
  g.add(deck);
  g.position.set(x, 0, z);
  g.rotation.y = 1.1;
  group.add(g);
  pyatthat(group, x, z, 1.1, 4.5, '#b88a2a');
}

function teakBridge(group: THREE.Group, z: number, span: number, rng: Rng) {
  const deckY = 4.2;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 0.35, 2.6), lambert('#6e4a2c'));
  deck.position.set(0, deckY, z);
  group.add(deck);
  for (const side of [-1.2, 1.2]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(span, 0.12, 0.12), lambert('#5a3b22'));
    rail.position.set(0, deckY + 1, z + side);
    group.add(rail);
  }
  for (let x = -span / 2; x <= span / 2; x += 3.2) {
    for (const side of [-1.2, 1.2]) {
      const h = deckY + 1 + rng() * 0.4;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, h, 5), lambert('#4f3420'));
      post.position.set(x + (rng() - 0.5) * 0.3, h / 2 - 0.2, z + side);
      group.add(post);
    }
  }
  for (const px of [-span / 4, 0, span / 4]) {
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2, 4), lambert('#7a4a2a', { flat: true }));
    roof.rotation.y = Math.PI / 4;
    roof.position.set(px, deckY + 3.2, z);
    group.add(roof);
    for (const [dx, dz] of [[-2, -1.2], [2, -1.2], [-2, 1.2], [2, 1.2]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.4, 5), lambert('#4f3420'));
      pole.position.set(px + dx, deckY + 1.2, z + dz);
      group.add(pole);
    }
  }
}

function karst(group: THREE.Group, x: number, z: number, r: number, h: number, rng: Rng) {
  const rock = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.25, r, h, 7, 3), lambert(rng() < 0.5 ? '#5d7350' : '#6b7d5c', { flat: true }));
  const pos = rock.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > -h / 2 + 0.1) {
      pos.setX(i, pos.getX(i) * (0.8 + rng() * 0.4));
      pos.setZ(i, pos.getZ(i) * (0.8 + rng() * 0.4));
    }
  }
  rock.geometry.computeVertexNormals();
  rock.position.set(x, h / 2 - 1, z);
  rock.rotation.y = rng() * 3;
  group.add(rock);
}

function paddy(group: THREE.Group, rng: Rng) {
  const greens = ['#7fb04a', '#8cbf52', '#6fa43f', '#9cc95e', '#5e9a4a'];
  for (let ix = -8; ix <= 8; ix++) {
    for (let iz = 0; iz < 14; iz++) {
      const x = ix * 26;
      const z = 20 - iz * 22;
      if (Math.abs(x) < 20 && z > -6) continue;
      const plot = new THREE.Mesh(new THREE.BoxGeometry(24, 0.15, 20), lambert(greens[Math.floor(rng() * greens.length)]));
      plot.position.set(x, 0.08, z);
      group.add(plot);
    }
  }
}

function hut(group: THREE.Group, x: number, z: number, rng: Rng) {
  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 2.4, 3.4), lambert(rng() < 0.5 ? '#a07246' : '#b88a5a', { flat: true }));
  body.position.set(x, 1.6, z);
  group.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2.2, 4), lambert('#9c8a5c', { flat: true }));
  roof.rotation.y = Math.PI / 4;
  roof.position.set(x, 3.9, z);
  group.add(roof);
}

const MAT_COLORS: Partial<Record<LocationDef['scenery'], string>> = { moat: '#b79e74', beach: '#f3e4bd', ubein: '#a9a065', karst: '#9a8a5c' };

function casuarina(group: THREE.Group, x: number, z: number, s: number) {
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.2 * s, 3 * s, 5), lambert('#6b4a2b'));
  trunk.position.set(x, 1.5 * s, z);
  group.add(trunk);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(1.3 * s, 6 * s, 7), lambert('#3f6b3a', { flat: true }));
  crown.position.set(x, 5.5 * s, z);
  group.add(crown);
}

function monStupa(group: THREE.Group, x: number, z: number, s: number, y = 0) {
  const g = new THREE.Group();
  const white = lambert('#f4efe2');
  for (let i = 0; i < 3; i++) {
    const w = (5 - i * 1.3) * s;
    const step = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8 * s, w), white);
    step.position.y = (0.4 + i * 0.8) * s;
    g.add(step);
  }
  const bell = new THREE.Mesh(
    new THREE.LatheGeometry([[0, 0], [1.9, 0], [1.8, 0.8], [1.4, 2], [0.8, 2.8], [0.5, 3.6], [0.25, 4.6], [0, 5.2]].map(([a, b]) => new THREE.Vector2(a * s, b * s)), 20),
    white,
  );
  bell.position.y = 2.4 * s;
  g.add(bell);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.28 * s, 2.6 * s, 8), gold());
  spire.position.y = 8.6 * s;
  g.add(spire);
  g.position.set(x, y, z);
  group.add(g);
}

function dryingRack(group: THREE.Group, x: number, z: number, rot: number) {
  const g = new THREE.Group();
  for (const dx of [-2, 2]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 4), lambert('#6b4a2b'));
    post.position.set(dx, 0.7, 0);
    g.add(post);
  }
  const mat = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.08, 1.6), lambert('#b99a5e'));
  mat.position.y = 1.4;
  g.add(mat);
  const fish = new THREE.Mesh(new THREE.BoxGeometry(4, 0.06, 1.3), lambert('#c9c2b0'));
  fish.position.y = 1.48;
  g.add(fish);
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  group.add(g);
}

function snowPeak(group: THREE.Group, x: number, z: number, r: number, h: number) {
  const rock = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), lambert('#6b7480', { flat: true }));
  rock.position.set(x, h / 2 - 2, z);
  rock.rotation.y = x * 0.07;
  group.add(rock);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.42, h * 0.42, 8), lambert('#f4f8fc', { flat: true }));
  cap.position.set(x, h - 2 - h * 0.21 + 0.5, z);
  cap.rotation.y = x * 0.07;
  group.add(cap);
}

function caneBridge(group: THREE.Group, x: number, z: number, span: number) {
  const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 0.2, 1.4), lambert('#9c7a4a'));
  deck.position.set(x, 5, z);
  group.add(deck);
  for (const side of [-0.8, 0.8]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(span, 0.08, 0.08), lambert('#5a4128'));
    rail.position.set(x, 6.2, z + side);
    group.add(rail);
  }
  for (const end of [-1, 1]) {
    for (const side of [-0.8, 0.8]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 8, 5), lambert('#5a4128'));
      tower.position.set(x + end * span * 0.5, 4, z + side);
      group.add(tower);
    }
  }
}

function fireBalloon(group: THREE.Group, x: number, y: number, z: number, color: string) {
  const g = new THREE.Group();
  const env = new THREE.Mesh(new THREE.SphereGeometry(3, 12, 10), new THREE.MeshBasicMaterial({ color }));
  env.scale.set(1, 1.5, 1);
  g.add(env);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd36b' }));
  flame.position.y = -4.6;
  g.add(flame);
  g.position.set(x, y, z);
  g.userData.bob = Math.random() * 6;
  g.userData.rise = 0.6 + Math.random() * 0.8;
  g.name = 'balloon';
  group.add(g);
}

function islet(group: THREE.Group, x: number, z: number, r: number, rng: Rng) {
  const rock = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), lambert('#4f7a46', { flat: true }));
  rock.scale.y = 0.6;
  rock.position.set(x, 0, z);
  group.add(rock);
  for (let i = 0; i < 4; i++) tree(group, x + (rng() - 0.5) * r, z + (rng() - 0.5) * r * 0.6, 1.4 + rng(), rng, r * 0.4);
}

function flyerSpot(group: THREE.Group, x: number, z: number, standHeight: number, scenery: LocationDef['scenery'], rng: Rng) {
  if (standHeight <= 0.5) {
    const mat = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.6, 0.3, 16), lambert(MAT_COLORS[scenery] ?? '#6fa04a'));
    mat.position.set(x, 0.15, z);
    group.add(mat);
    return;
  }
  if (scenery === 'inle') {
    stiltHouse(group, x, z + 2, rng, standHeight - 2.4);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(5, 0.3, 4), lambert('#7a5534'));
    deck.position.set(x, standHeight - 0.15, z);
    group.add(deck);
    return;
  }
  if (scenery === 'bagan') {
    const terrace = new THREE.Mesh(new THREE.BoxGeometry(6, standHeight, 6), lambert('#a85a3a', { flat: true }));
    terrace.position.set(x, standHeight / 2, z + 1);
    group.add(terrace);
    return;
  }
  const color = BUILDING_COLORS[Math.floor(rng() * BUILDING_COLORS.length)];
  const roof = new THREE.Mesh(windowBox(6.5, standHeight, 7), lambert(color, { windows: true }));
  roof.position.set(x, standHeight / 2, z + 1.5);
  group.add(roof);
  const top = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.15, 7), lambert('#8d8178'));
  top.position.set(x, standHeight + 0.07, z + 1.5);
  group.add(top);
  for (const sx of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1, 7), lambert(shade(color, -0.15)));
    wall.position.set(x + sx * 3.2, standHeight + 0.5, z + 1.5);
    group.add(wall);
  }
}

export function buildScenery(loc: LocationDef, anchors: { x: number; y: number; z: number }[]): THREE.Group {
  const g = new THREE.Group();
  const rng = mulberry(loc.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0));

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), lambert(loc.ground));
  ground.rotation.x = -Math.PI / 2;
  g.add(ground);

  for (const a of anchors) flyerSpot(g, a.x, a.z, loc.standHeight, loc.scenery, rng);

  const cityRing = (count: number, zMin: number, zMax: number, xSpan: number, hMin: number, hMax: number, avoid: (x: number, z: number) => boolean) => {
    for (let i = 0; i < count; i++) {
      const x = (rng() - 0.5) * xSpan;
      const z = zMin + rng() * (zMax - zMin);
      if (avoid(x, z)) continue;
      const w = 7 + rng() * 9;
      const d = 7 + rng() * 9;
      const h = hMin + rng() * (hMax - hMin);
      building(g, x, z, w, h, d, BUILDING_COLORS[Math.floor(rng() * BUILDING_COLORS.length)], rng);
    }
  };

  switch (loc.scenery) {
    case 'park': {
      water(g, 30, -90, 120, 60, '#4f8fb0');
      for (let i = 0; i < 90; i++) {
        const x = (rng() - 0.5) * 400;
        const z = -20 - rng() * 220;
        if (Math.abs(x - 30) < 62 && z < -58 && z > -122) continue;
        tree(g, x, z, 1 + rng() * 1.4, rng);
      }
      for (let i = 0; i < 25; i++) tree(g, (rng() - 0.5) * 120, 20 + rng() * 60, 1 + rng(), rng);
      const hill = new THREE.Mesh(new THREE.SphereGeometry(70, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), lambert('#4a7d36', { flat: true }));
      hill.scale.y = 0.35;
      hill.position.set(-40, 0, -330);
      g.add(hill);
      stupa(g, -40, -330, 5.5, 23);
      cityRing(70, -480, -260, 900, 10, 40, (x) => Math.abs(x + 40) < 90);
      cityRing(40, 80, 260, 700, 8, 30, () => false);
      break;
    }
    case 'jetty': {
      water(g, 0, -260, 1600, 470, '#6b8b8a', 0.1);
      const bank = new THREE.Mesh(new THREE.BoxGeometry(1600, 1, 40), lambert('#4f7a3a'));
      bank.position.set(0, 0.4, -510);
      g.add(bank);
      for (let i = 0; i < 40; i++) tree(g, (rng() - 0.5) * 1400, -500 - rng() * 20, 2 + rng() * 2, rng);
      const jetty = new THREE.Mesh(new THREE.BoxGeometry(8, 0.6, 70), lambert('#7b5a3a'));
      jetty.position.set(18, 1.2, -50);
      g.add(jetty);
      for (let i = 0; i < 14; i++) {
        const x = (rng() - 0.5) * 500;
        const z = -60 - rng() * 380;
        boat(g, x, z, rng() * Math.PI, rng() < 0.5 ? '#c43d2e' : '#2b5c9e');
      }
      stupa(g, -70, -10, 3.2);
      cityRing(60, 8, 160, 400, 7, 24, (x, z) => Math.abs(x + 70) < 18 && z < 30);
      cityRing(20, -20, 8, 500, 7, 18, (x) => Math.abs(x) < 70 || Math.abs(x + 70) < 18);
      break;
    }
    case 'moat': {
      water(g, 0, -34, 1400, 26, '#3f7fa6');
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1400, 9, 4), lambert('#b4513a', { flat: true }));
      wall.position.set(0, 4.5, -56);
      g.add(wall);
      for (let x = -600; x <= 600; x += 15) {
        const cren = new THREE.Mesh(new THREE.BoxGeometry(5, 2, 4.2), lambert('#a5452f'));
        cren.position.set(x, 10, -56);
        g.add(cren);
      }
      for (let x = -560; x <= 560; x += 80) pyatthat(g, x, -58, 1.1, 0, '#5c2a1c');
      pyatthat(g, 0, -62, 1.8, 0, '#3b2a1a');
      for (let i = 0; i < 40; i++) tree(g, (rng() - 0.5) * 900, -70 - rng() * 200, 1.4 + rng() * 1.5, rng);
      const hill = new THREE.Mesh(new THREE.ConeGeometry(130, 90, 9), lambert('#557a3c', { flat: true }));
      hill.position.set(120, 43, -520);
      g.add(hill);
      stupa(g, 120, -520, 2.4, 86);
      for (let i = 0; i < 30; i++) palm(g, (rng() - 0.5) * 300, 15 + rng() * 60, 1 + rng() * 0.4, rng);
      cityRing(30, 60, 220, 700, 6, 18, () => false);
      break;
    }
    case 'bagan': {
      for (let i = 0; i < 70; i++) {
        const x = (rng() - 0.5) * 1100;
        const z = -40 - rng() * 700;
        temple(g, x, z, 0.8 + rng() * 2.2, rng);
      }
      for (let i = 0; i < 120; i++) {
        const x = (rng() - 0.5) * 900;
        const z = 30 - rng() * 500;
        if (Math.abs(x) < 50 && z > -20) continue;
        if (rng() < 0.5) palm(g, x, z, 0.9 + rng() * 0.5, rng);
        else tree(g, x, z, 1 + rng(), rng);
      }
      const colors = ['#e94f37', '#f6c445', '#3fa7d6', '#f28fb0', '#7bc950'];
      for (let i = 0; i < 9; i++) balloon(g, (rng() - 0.5) * 600, 70 + rng() * 80, -220 - rng() * 400, colors[i % colors.length]);
      mountain(g, -300, -900, 260, 120, '#8d7a8f');
      mountain(g, 200, -950, 300, 90, '#977f8f');
      break;
    }
    case 'station': {
      station(g, rng);
      cityRing(60, -460, -240, 900, 8, 32, (x) => Math.abs(x - 380) < 90);
      cityRing(35, 80, 240, 700, 7, 24, () => false);
      break;
    }
    case 'kandawgyi': {
      water(g, 0, -150, 900, 230, '#4d86a8');
      for (let i = 0; i < 50; i++) tree(g, (rng() - 0.5) * 800, -275 - rng() * 60, 1.6 + rng() * 1.6, rng);
      karaweik(g, 70, -120);
      const hill = new THREE.Mesh(new THREE.SphereGeometry(90, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), lambert('#4a7d36', { flat: true }));
      hill.scale.y = 0.4;
      hill.position.set(-60, 0, -380);
      g.add(hill);
      stupa(g, -60, -380, 9, 34);
      for (const [dx, dz] of [[-30, -10], [30, -10], [-22, 20], [22, 20]]) stupa(g, -60 + dx, -380 + dz, 1.4, 30);
      for (let i = 0; i < 30; i++) {
        const x = (rng() - 0.5) * 220;
        const z = 15 + rng() * 60;
        if (rng() < 0.4) palm(g, x, z, 1 + rng() * 0.4, rng);
        else tree(g, x, z, 1 + rng(), rng);
      }
      for (let i = 0; i < 6; i++) boat(g, (rng() - 0.5) * 400, -60 - rng() * 150, rng() * Math.PI, '#e7e2d0');
      cityRing(60, -560, -330, 1000, 10, 40, (x) => Math.abs(x + 60) < 120);
      cityRing(30, 90, 260, 700, 8, 26, () => false);
      break;
    }
    case 'ubein': {
      water(g, 0, -170, 1600, 280, '#c98a5a', 0.06);
      teakBridge(g, -90, 900, rng);
      for (let i = 0; i < 16; i++) boat(g, (rng() - 0.5) * 500, -40 - rng() * 230, rng() * Math.PI, '#5a3b22');
      const bank = new THREE.Mesh(new THREE.BoxGeometry(1600, 1, 40), lambert('#6f8a44'));
      bank.position.set(0, 0.3, -325);
      g.add(bank);
      for (let i = 0; i < 70; i++) {
        const x = (rng() - 0.5) * 1400;
        const z = -320 - rng() * 60;
        if (rng() < 0.5) palm(g, x, z, 1.1 + rng() * 0.5, rng);
        else tree(g, x, z, 1.6 + rng() * 1.5, rng);
      }
      stupa(g, 260, -380, 2.6);
      pyatthat(g, -180, -370, 1.4, 0, '#6b2a1c');
      for (let i = 0; i < 6; i++) mountain(g, (rng() - 0.5) * 2000, -900 - rng() * 200, 220 + rng() * 120, 70 + rng() * 60, '#9b7a8f');
      for (let i = 0; i < 24; i++) tree(g, (rng() - 0.5) * 240, 20 + rng() * 60, 1 + rng(), rng);
      break;
    }
    case 'beach': {
      const sea = water(g, 0, -420, 3000, 780, '#2f8fb5', 0.04);
      sea.renderOrder = 1;
      const shallow = water(g, 0, -40, 3000, 30, '#5fc3cf', 0.05);
      shallow.renderOrder = 1;
      for (let i = 0; i < 6; i++) {
        const foam = new THREE.Mesh(new THREE.BoxGeometry(260 + rng() * 300, 0.08, 0.6), lambert('#ffffff'));
        foam.position.set((rng() - 0.5) * 600, 0.1, -26 - i * 7 - rng() * 4);
        g.add(foam);
      }
      for (let i = 0; i < 80; i++) {
        const x = (rng() - 0.5) * 900;
        const z = 25 + rng() * 80;
        if (Math.abs(x) < 25 && z < 40) continue;
        palm(g, x, z, 1.1 + rng() * 0.6, rng);
      }
      const colors = ['#2b5c9e', '#c43d2e', '#2e8a5a', '#e0a83a'];
      for (let i = 0; i < 10; i++) boat(g, (rng() - 0.5) * 300, 8 + rng() * 12, Math.PI / 2 + (rng() - 0.5) * 0.4, colors[i % colors.length]);
      for (let i = 0; i < 14; i++) boat(g, (rng() - 0.5) * 900, -120 - rng() * 500, rng() * Math.PI, colors[i % colors.length]);
      for (let i = 0; i < 8; i++) hut(g, (rng() - 0.5) * 500, 60 + rng() * 40, rng);
      mountain(g, -700, -200, 180, 80, '#4e7a52');
      mountain(g, 750, -260, 220, 95, '#56805a');
      break;
    }
    case 'kohdoot': {
      water(g, 0, -470, 3000, 820, '#3d8fb0', 0.04).renderOrder = 1;
      water(g, 0, -58, 3000, 26, '#6cc0c4', 0.05).renderOrder = 1;
      for (let i = 0; i < 5; i++) {
        const foam = new THREE.Mesh(new THREE.BoxGeometry(300 + rng() * 300, 0.08, 0.6), lambert('#ffffff'));
        foam.position.set((rng() - 0.5) * 600, 0.1, -46 - i * 6 - rng() * 3);
        g.add(foam);
      }
      water(g, -170, 40, 36, 260, '#5b97a0', 0.06);
      const ferry = new THREE.Mesh(new THREE.BoxGeometry(4, 0.8, 10), lambert('#7a5534'));
      ferry.position.set(-170, 0.5, -20);
      g.add(ferry);
      const ferryRoof = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.2, 6), lambert('#2b5c9e'));
      ferryRoof.position.set(-170, 2.2, -20);
      g.add(ferryRoof);
      const hx = 130;
      const hz = -150;
      const hr = 46;
      const hh = 30;
      const headland = new THREE.Mesh(new THREE.SphereGeometry(hr, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), lambert('#7d7a5e', { flat: true }));
      headland.scale.set(1, hh / hr, 0.8);
      headland.position.set(hx, 0, hz);
      g.add(headland);
      const onHill = (dx: number, dz: number) => hh * Math.sqrt(Math.max(0, 1 - (dx / hr) ** 2 - (dz / (hr * 0.8)) ** 2));
      for (let i = 0; i < 14; i++) {
        const a = rng() * Math.PI * 2;
        const r = 12 + rng() * 22;
        const dx = Math.cos(a) * r;
        const dz = Math.sin(a) * r * 0.8;
        tree(g, hx + dx, hz + dz, 1.2 + rng() * 0.8, rng, onHill(dx, dz) - 0.5);
      }
      monStupa(g, hx, hz, 2, hh - 0.3);
      monStupa(g, hx - 14, hz + 10, 0.8, onHill(-14, 10) - 0.2);
      const colors = ['#2b5c9e', '#c43d2e', '#e0a83a', '#2e8a5a', '#7a5534'];
      for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) stiltHouse(g, side * (45 + i * 18 + rng() * 6), -8 - rng() * 10, rng, 1.6);
        for (let i = 0; i < 6; i++) dryingRack(g, side * (30 + rng() * 90), -22 - rng() * 12, rng() * 0.4);
        for (let i = 0; i < 6; i++) boat(g, side * (28 + rng() * 110), -38 - rng() * 6, Math.PI / 2 + (rng() - 0.5) * 0.5, colors[(i + (side > 0 ? 2 : 0)) % colors.length]);
        for (let i = 0; i < 24; i++) {
          const x = side * (40 + rng() * 420);
          const z = 5 - rng() * 30;
          if (Math.abs(x + 170) < 24) continue;
          if (rng() < 0.6) casuarina(g, x, z, 1.1 + rng() * 0.6);
          else palm(g, x, z, 1 + rng() * 0.5, rng);
        }
      }
      for (let i = 0; i < 60; i++) {
        const x = (rng() - 0.5) * 900;
        const z = 30 + rng() * 120;
        if (Math.abs(x) < 25 && z < 45) continue;
        if (Math.abs(x + 170) < 24) continue;
        if (rng() < 0.55) casuarina(g, x, z, 1 + rng() * 0.6);
        else palm(g, x, z, 1 + rng() * 0.5, rng);
      }
      for (let i = 0; i < 16; i++) boat(g, (rng() - 0.5) * 900, -110 - rng() * 500, rng() * Math.PI, colors[i % colors.length]);
      mountain(g, -620, -260, 200, 90, '#4f7a52');
      for (let i = 0; i < 5; i++) mountain(g, (rng() - 0.5) * 1600, 420 + rng() * 200, 180 + rng() * 80, 90 + rng() * 60, '#4f7a52');
      break;
    }
    case 'thanlwin': {
      water(g, 0, -260, 2400, 440, '#7f8f7c', 0.05);
      const farBank = new THREE.Mesh(new THREE.BoxGeometry(2400, 1, 60), lambert('#557a3a'));
      farBank.position.set(0, 0.4, -505);
      g.add(farBank);
      for (let i = 0; i < 50; i++) tree(g, (rng() - 0.5) * 1800, -490 - rng() * 30, 2 + rng() * 2, rng);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(10, 1.2, 470), lambert('#9aa1a6'));
      deck.position.set(260, 11, -265);
      g.add(deck);
      for (let z = -40; z >= -490; z -= 45) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(6, 11, 4), lambert('#8b9196'));
        pier.position.set(260, 5.5, z);
        g.add(pier);
        const truss = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6, 45), lambert('#c43d2e'));
        for (const side of [-4.5, 4.5]) {
          const tr = truss.clone();
          tr.position.set(260 + side, 15, z - 22);
          g.add(tr);
        }
      }
      const ridge = new THREE.Mesh(new THREE.SphereGeometry(140, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), lambert('#4a7d36', { flat: true }));
      ridge.scale.set(1, 0.3, 0.45);
      ridge.position.set(-240, 0, -170);
      g.add(ridge);
      stupa(g, -240, -170, 3.6, 40);
      for (const dx of [-80, -40, 40, 80]) stupa(g, -240 + dx, -170, 1.3, 42 * Math.sqrt(1 - (dx / 140) ** 2) - 2);
      for (let i = 0; i < 10; i++) boat(g, (rng() - 0.5) * 500, -60 - rng() * 380, rng() * Math.PI, rng() < 0.5 ? '#2b5c9e' : '#7a5534');
      for (let i = 0; i < 30; i++) palm(g, (rng() - 0.5) * 300, 14 + rng() * 40, 1 + rng() * 0.4, rng);
      cityRing(45, 30, 200, 900, 7, 22, () => false);
      break;
    }
    case 'cove': {
      water(g, 0, -420, 3000, 760, '#2a8fb8', 0.04).renderOrder = 1;
      water(g, 0, -48, 3000, 24, '#68c9d0', 0.05).renderOrder = 1;
      for (let i = 0; i < 5; i++) {
        const foam = new THREE.Mesh(new THREE.BoxGeometry(280 + rng() * 260, 0.08, 0.6), lambert('#ffffff'));
        foam.position.set((rng() - 0.5) * 500, 0.1, -38 - i * 6 - rng() * 3);
        g.add(foam);
      }
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) mountain(g, side * (190 + i * 70), -60 - i * 60, 110 + rng() * 40, 70 + rng() * 40, rng() < 0.5 ? '#3f7a40' : '#4a8648');
        for (let i = 0; i < 4; i++) hut(g, side * (40 + i * 16 + rng() * 4), -14 - rng() * 8, rng);
        for (let i = 0; i < 20; i++) {
          const x = side * (35 + rng() * 260);
          const z = 6 - rng() * 30;
          if (rng() < 0.7) palm(g, x, z, 1.1 + rng() * 0.6, rng);
          else casuarina(g, x, z, 1 + rng() * 0.5);
        }
      }
      islet(g, -90, -380, 26, rng);
      islet(g, 60, -460, 34, rng);
      islet(g, 170, -330, 16, rng);
      const colors = ['#2b5c9e', '#c43d2e', '#e0a83a', '#2e8a5a'];
      for (let i = 0; i < 10; i++) boat(g, (rng() - 0.5) * 260, -36 - rng() * 6, Math.PI / 2 + (rng() - 0.5) * 0.5, colors[i % colors.length]);
      for (let i = 0; i < 12; i++) boat(g, (rng() - 0.5) * 700, -120 - rng() * 400, rng() * Math.PI, colors[i % colors.length]);
      for (let i = 0; i < 50; i++) palm(g, (rng() - 0.5) * 700, 30 + rng() * 100, 1 + rng() * 0.5, rng);
      break;
    }
    case 'snow': {
      water(g, 0, -140, 1800, 30, '#8fc3d8', 0.08);
      caneBridge(g, -40, -140, 46);
      for (let i = 0; i < 9; i++) snowPeak(g, (rng() - 0.5) * 2200, -600 - rng() * 300, 160 + rng() * 120, 220 + rng() * 160);
      snowPeak(g, 120, -760, 260, 420);
      for (let i = 0; i < 6; i++) mountain(g, (rng() < 0.5 ? -1 : 1) * (380 + rng() * 300), -260 - rng() * 200, 150, 90 + rng() * 60, '#4f7d4a');
      for (let i = 0; i < 80; i++) {
        const x = (rng() - 0.5) * 900;
        const z = -30 - rng() * 400;
        if (Math.abs(z + 140) < 22) continue;
        casuarina(g, x, z, 1.2 + rng() * 0.8);
      }
      for (let i = 0; i < 10; i++) {
        const x = (rng() < 0.5 ? -1 : 1) * (40 + rng() * 120);
        stiltHouse(g, x, -20 - rng() * 60, rng, 1.2);
      }
      for (let i = 0; i < 30; i++) casuarina(g, (rng() - 0.5) * 300, 20 + rng() * 60, 1 + rng() * 0.6);
      break;
    }
    case 'balloons': {
      for (let i = 0; i < 14; i++) mountain(g, (rng() - 0.5) * 2000, -300 - rng() * 500, 160 + rng() * 120, 60 + rng() * 70, rng() < 0.5 ? '#5d7f55' : '#6b8a5e');
      water(g, -200, -700, 260, 120, '#8fb6c4', 0.5);
      for (let i = 0; i < 70; i++) {
        const x = (rng() - 0.5) * 800;
        const z = -20 - rng() * 260;
        if (rng() < 0.6) casuarina(g, x, z, 1.1 + rng() * 0.6);
        else tree(g, x, z, 1.2 + rng(), rng);
      }
      stupa(g, 150, -180, 2.6);
      pyatthat(g, -120, -140, 1.2, 0, '#7a2e1f');
      const colors = ['#ff6a3d', '#ffb347', '#ff4f7a', '#ffd166', '#f25c54', '#c77dff'];
      for (let i = 0; i < 22; i++) fireBalloon(g, (rng() - 0.5) * 700, 40 + rng() * 160, -150 - rng() * 450, colors[i % colors.length]);
      cityRing(40, 30, 220, 700, 6, 18, () => false);
      break;
    }
    case 'karst': {
      paddy(g, rng);
      water(g, 60, -90, 70, 46, '#5b9aa0', 0.2);
      const rock = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 4.4, 26, 7), lambert('#6b6b5c', { flat: true }));
      rock.position.set(60, 12.8, -90);
      g.add(rock);
      stupa(g, 60, -90, 0.7, 25.8);
      karst(g, -40, -420, 120, 230, rng);
      stupa(g, -40, -420, 1.4, 228);
      for (let i = 0; i < 16; i++) {
        const x = (rng() - 0.5) * 1600;
        const z = -250 - rng() * 600;
        if (Math.abs(x + 40) < 180) continue;
        karst(g, x, z, 30 + rng() * 60, 60 + rng() * 140, rng);
      }
      for (let i = 0; i < 40; i++) {
        const x = (rng() - 0.5) * 500;
        const z = 30 - rng() * 300;
        if (Math.abs(x) < 25 && z > -10) continue;
        if (rng() < 0.4) palm(g, x, z, 0.9 + rng() * 0.5, rng);
        else if (rng() < 0.15) hut(g, x, z, rng);
        else tree(g, x, z, 1 + rng(), rng);
      }
      break;
    }
    case 'inle': {
      for (let i = 0; i < 28; i++) {
        const x = (rng() - 0.5) * 500;
        const z = -40 - rng() * 300;
        stiltHouse(g, x, z, rng);
      }
      for (let i = 0; i < 18; i++) boat(g, (rng() - 0.5) * 400, -30 - rng() * 300, rng() * Math.PI, '#4a3524');
      for (let i = 0; i < 12; i++) {
        mountain(g, (rng() - 0.5) * 1800, -500 - rng() * 300, 120 + rng() * 120, 80 + rng() * 90, rng() < 0.5 ? '#5f7f6a' : '#6d8a7a');
        mountain(g, (rng() < 0.5 ? -1 : 1) * (600 + rng() * 300), (rng() - 0.5) * 900, 160, 90 + rng() * 60, '#6d8a7a');
      }
      stupa(g, -120, -260, 1.8, 2);
      for (let i = 0; i < 30; i++) {
        const plot = new THREE.Mesh(new THREE.BoxGeometry(14, 0.2, 4), lambert('#5a9a46'));
        plot.position.set((rng() - 0.5) * 600, 0.2, -40 - rng() * 300);
        g.add(plot);
      }
      break;
    }
  }
  return bakeStatic(g);
}

function bakeStatic(root: THREE.Group): THREE.Group {
  root.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const keep: THREE.Object3D[] = [];
  for (const child of [...root.children]) {
    if (child.name === 'balloon' || child.name === 'train') {
      keep.push(child);
      continue;
    }
    child.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      let geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrixWorld);
      for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((geo.attributes.position.count) * 2), 2));
      const mat = mesh.material as THREE.Material;
      if (!buckets.has(mat)) buckets.set(mat, []);
      buckets.get(mat)!.push(geo);
      mesh.geometry.dispose();
    });
  }
  const out = new THREE.Group();
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    for (const geo of geos) geo.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.matrixAutoUpdate = false;
    out.add(mesh);
  }
  for (const k of keep) out.add(k);
  return out;
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
    for (const m of mats) {
      if (m.userData.shared) continue;
      const map = (m as THREE.MeshBasicMaterial).map;
      if (map && !map.userData.shared) map.dispose();
      m.dispose();
    }
  });
}

export function animateScenery(group: THREE.Group, time: number) {
  for (const child of group.children) {
    if (child.name === 'train') {
      const { phase, length } = child.userData as { phase: number; length: number };
      const loop = TRAIN_SPAN + length;
      const d = (time * TRAIN_SPEED + phase * loop) % loop;
      child.position.x = phase ? TRAIN_SPAN / 2 - d : -TRAIN_SPAN / 2 - length + d;
      continue;
    }
    if (child.name === 'balloon') {
      const rise = child.userData.rise as number | undefined;
      if (rise) {
        child.position.y += rise * 0.03;
        child.position.x += 0.015;
        if (child.position.y > 320) child.position.y = 30;
        continue;
      }
      child.position.y += Math.sin(time * 0.3 + child.userData.bob) * 0.02;
      child.position.x += 0.01;
    }
  }
}
