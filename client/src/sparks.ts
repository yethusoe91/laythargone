import * as THREE from 'three';

const COUNT = 320;
const HIDDEN = -1e4;

export class Sparks {
  readonly points: THREE.Points;
  private pos = new Float32Array(COUNT * 3);
  private col = new Float32Array(COUNT * 3);
  private vel = new Float32Array(COUNT * 3);
  private life = new Float32Array(COUNT);
  private age = new Float32Array(COUNT);
  private drag = new Float32Array(COUNT);
  private next = 0;
  private carry = 0;
  private tmp = new THREE.Color();

  constructor(map: THREE.Texture) {
    for (let i = 0; i < COUNT; i++) this.pos[i * 3 + 1] = HIDDEN;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 7, sizeAttenuation: false, map, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.points.frustumCulled = false;
  }

  rub(at: THREE.Vector3, rate: number, dt: number, threads: [string, string]) {
    this.carry += rate * dt;
    while (this.carry >= 1) {
      this.carry -= 1;
      const thread = Math.random() < 0.3;
      const speed = thread ? 1 + Math.random() * 1.5 : 3 + Math.random() * 5;
      const dir = new THREE.Vector3().randomDirection();
      this.emit(at, dir.multiplyScalar(speed), thread ? threads[Math.random() < 0.5 ? 0 : 1] : Math.random() < 0.5 ? '#fff2c4' : '#ffb347', thread ? 1.4 : 0.35, thread ? 2.2 : 0.4);
    }
  }

  snap(at: THREE.Vector3, color: string) {
    for (let i = 0; i < 70; i++) {
      const dir = new THREE.Vector3().randomDirection();
      const thread = i % 3 === 0;
      this.emit(at, dir.multiplyScalar(thread ? 2 + Math.random() * 3 : 6 + Math.random() * 10), thread ? color : '#fff6d8', thread ? 2.2 : 0.6, thread ? 1.8 : 0.5);
    }
  }

  private emit(at: THREE.Vector3, v: THREE.Vector3, color: string, life: number, drag: number) {
    const i = this.next;
    this.next = (this.next + 1) % COUNT;
    this.pos.set([at.x, at.y, at.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.tmp.set(color).toArray(this.col, i * 3);
    this.life[i] = life * (0.7 + Math.random() * 0.6);
    this.age[i] = 0;
    this.drag[i] = drag;
  }

  update(dt: number) {
    let live = false;
    for (let i = 0; i < COUNT; i++) {
      if (this.pos[i * 3 + 1] === HIDDEN) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.pos[i * 3 + 1] = HIDDEN;
        continue;
      }
      live = true;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= k;
      this.vel[i * 3 + 2] *= k;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - (this.drag[i] > 1 ? 0.5 : 5) * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const fade = 1 - this.age[i] / this.life[i];
      this.col[i * 3] *= 0.98 + 0.02 * fade;
      this.col[i * 3 + 1] *= 0.97 + 0.03 * fade;
      this.col[i * 3 + 2] *= 0.96 + 0.04 * fade;
    }
    this.points.visible = live;
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}
