import type { KiteConfig, KiteShape } from '../../shared/config.ts';

export const KITE_EXTENT = 0.75;

type Pt = [number, number];

const mirror = (half: Pt[]): Pt[] => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y] as Pt)];

const arc = (cx: number, cy: number, r: number, from: number, to: number, n: number): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as Pt;
  });

const star = (outer: number, inner: number): Pt[] =>
  Array.from({ length: 10 }, (_, i) => {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? inner : outer;
    return [Math.cos(a) * r, Math.sin(a) * r - 0.04] as Pt;
  });

const heart = (): Pt[] =>
  Array.from({ length: 40 }, (_, i) => {
    const t = (i / 40) * Math.PI * 2;
    return [0.04 * 16 * Math.sin(t) ** 3, 0.04 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) + 0.1] as Pt;
  });

export const OUTLINES: Record<KiteShape, Pt[]> = {
  fighter: [[0, 0.6], [0.6, 0], [0.04, -0.56], [0.15, -0.72], [-0.15, -0.72], [-0.04, -0.56], [-0.6, 0]],
  hexagon: [[0, 0.55], [0.48, 0.28], [0.48, -0.28], [0, -0.55], [-0.48, -0.28], [-0.48, 0.28]],
  diamond: [[0, 0.68], [0.44, 0.18], [0, -0.64], [-0.44, 0.18]],
  butterfly: mirror([[0, 0.38], [0.14, 0.5], [0.42, 0.62], [0.66, 0.5], [0.6, 0.18], [0.36, 0.02], [0.5, -0.2], [0.44, -0.46], [0.22, -0.5], [0.08, -0.3], [0, -0.42]]),
  bird: mirror([[0, 0.6], [0.1, 0.38], [0.36, 0.34], [0.72, 0.18], [0.3, 0.02], [0.16, -0.12], [0.34, -0.62], [0.06, -0.3], [0, -0.36]]),
  delta: mirror([[0, 0.62], [0.66, -0.3], [0.5, -0.26], [0.36, -0.4], [0.2, -0.3], [0, -0.44]]),
  star: star(0.7, 0.3),
  heart: heart(),
  fish: mirror([[0, 0.64], [0.18, 0.54], [0.3, 0.34], [0.34, 0.1], [0.28, -0.14], [0.16, -0.34], [0.1, -0.42], [0.44, -0.7], [0.22, -0.66], [0, -0.52]]),
  crescent: [...arc(0, 0.02, 0.66, Math.PI * 0.88, Math.PI * 2.12, 28), ...arc(0, 0.26, 0.52, Math.PI * 2.04, Math.PI * 0.96, 24)],
  rokkaku: [[-0.4, 0.66], [0.4, 0.66], [0.56, 0.3], [0.4, -0.66], [-0.4, -0.66], [-0.56, 0.3]],
  lotus: mirror([[0, 0.68], [0.12, 0.34], [0.4, 0.54], [0.36, 0.16], [0.68, 0.2], [0.46, -0.2], [0.22, -0.36], [0, -0.4]]),
};

export interface RibbonSpec {
  at: Pt;
  count: number;
  length: number;
  width: number;
}

export const RIBBONS: Record<KiteShape, RibbonSpec[]> = {
  fighter: [],
  hexagon: [
    { at: [-0.3, -0.44], count: 4, length: 2.6, width: 0.05 },
    { at: [0.3, -0.44], count: 4, length: 2.6, width: 0.05 },
  ],
  diamond: [
    { at: [0, -0.64], count: 3, length: 1.6, width: 0.09 },
    { at: [-0.44, 0.18], count: 3, length: 0.22, width: 0.03 },
    { at: [0.44, 0.18], count: 3, length: 0.22, width: 0.03 },
  ],
  butterfly: [
    { at: [-0.3, -0.46], count: 2, length: 0.7, width: 0.04 },
    { at: [0.3, -0.46], count: 2, length: 0.7, width: 0.04 },
  ],
  bird: [],
  delta: [{ at: [0, -0.44], count: 3, length: 1.4, width: 0.08 }],
  star: [
    { at: [-0.38, -0.56], count: 2, length: 1.2, width: 0.05 },
    { at: [0.38, -0.56], count: 2, length: 1.2, width: 0.05 },
  ],
  heart: [{ at: [0, -0.58], count: 3, length: 1.5, width: 0.07 }],
  fish: [],
  crescent: [
    { at: [-0.52, 0.42], count: 2, length: 0.9, width: 0.04 },
    { at: [0.52, 0.42], count: 2, length: 0.9, width: 0.04 },
  ],
  rokkaku: [{ at: [0, -0.66], count: 2, length: 1.8, width: 0.08 }],
  lotus: [{ at: [0, -0.4], count: 3, length: 1.3, width: 0.06 }],
};

export function ribbonColors(k: KiteConfig): string[] {
  return [k.primary, k.secondary, k.accent, '#ffd400'];
}

const BAMBOO = '#c9a46a';
const PAPER_WHITE = '#f7f4ec';
const INK = '#1b1b1b';

function trace(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function poly(ctx: CanvasRenderingContext2D, color: string, pts: Pt[]) {
  ctx.fillStyle = color;
  trace(ctx, pts);
  ctx.fill();
}

function circle(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, r: number) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function paintPattern(ctx: CanvasRenderingContext2D, k: KiteConfig) {
  const { primary: P, secondary: S, accent: A } = k;
  const E = 1;
  ctx.fillStyle = P;
  ctx.fillRect(-E, -E, 2 * E, 2 * E);
  switch (k.pattern) {
    case 'quarters': {
      const c: Pt = [0, 0.02];
      poly(ctx, A, [c, [-E, E], [E, E]]);
      poly(ctx, PAPER_WHITE, [c, [E, E], [E, -E]]);
      poly(ctx, S, [c, [E, -E], [-E, -E]]);
      break;
    }
    case 'cross':
      poly(ctx, INK, [[-E, 0.2], [-E, E], [E, E], [E, 0.2]]);
      ctx.fillStyle = S;
      ctx.fillRect(-0.16, -E, 0.32, E + 0.2);
      ctx.fillStyle = A;
      ctx.fillRect(-0.16, 0.2, 0.32, E);
      break;
    case 'moon':
      ctx.fillStyle = S;
      ctx.beginPath();
      ctx.moveTo(-0.3, -0.02);
      ctx.lineTo(0.3, -0.02);
      ctx.arc(0, -0.02, 0.3, 0, Math.PI, true);
      ctx.fill();
      ctx.fillStyle = A;
      ctx.beginPath();
      ctx.moveTo(0, 0.3);
      ctx.bezierCurveTo(0.1, 0.16, 0.08, 0.04, 0, 0.04);
      ctx.bezierCurveTo(-0.08, 0.04, -0.1, 0.16, 0, 0.3);
      ctx.fill();
      break;
    case 'face':
      ctx.fillStyle = S;
      ctx.fillRect(-E, -E, 2 * E, E);
      for (const dx of [-0.18, 0.18]) {
        circle(ctx, PAPER_WHITE, dx, 0.16, 0.1);
        circle(ctx, '#1565ff', dx, 0.15, 0.065);
        circle(ctx, INK, dx, 0.15, 0.035);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 0.02;
        for (const a of [-0.5, 0, 0.5]) {
          ctx.beginPath();
          ctx.moveTo(dx + Math.sin(a) * 0.1, 0.16 + Math.cos(a) * 0.1);
          ctx.lineTo(dx + Math.sin(a) * 0.16, 0.16 + Math.cos(a) * 0.16);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = A;
      ctx.lineWidth = 0.07;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, -0.02, 0.24, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
      break;
    case 'rays': {
      const top: Pt = [0, 0.75];
      const colors = [P, S, A];
      for (let i = 0; i < 9; i++) {
        const a0 = -0.9 + (i * 1.8) / 9;
        const a1 = -0.9 + ((i + 1) * 1.8) / 9;
        poly(ctx, colors[i % 3], [top, [top[0] + Math.sin(a0) * 3, top[1] - Math.cos(a0) * 3], [top[0] + Math.sin(a1) * 3, top[1] - Math.cos(a1) * 3]]);
      }
      break;
    }
    case 'stripes': {
      const colors = [P, S, A];
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = colors[i % 3];
        ctx.fillRect(-E, E - i * 0.22, 2 * E, 0.22);
      }
      break;
    }
    case 'spots':
      for (const [dx, dy, r] of [[0.32, 0.28, 0.13], [0.26, -0.2, 0.09]] as [number, number, number][]) {
        for (const sx of [-1, 1]) {
          circle(ctx, S, sx * dx, dy, r);
          circle(ctx, A, sx * dx, dy, r * 0.55);
        }
      }
      ctx.fillStyle = A;
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.07, 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'solid':
      break;
    case 'checker': {
      const n = 6;
      const size = (2 * E) / n;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          ctx.fillStyle = (i + j) % 2 ? S : P;
          ctx.fillRect(-E + i * size, -E + j * size, size, size);
        }
      break;
    }
    case 'zigzag': {
      const colors = [S, A];
      for (let band = 0; band < 5; band++) {
        const y = 0.5 - band * 0.28;
        const pts: Pt[] = [[-E, y]];
        for (let i = 0; i <= 10; i++) pts.push([-E + i * 0.2, y + (i % 2 ? 0.12 : 0)]);
        pts.push([E, y - 0.12], [-E, y - 0.12]);
        poly(ctx, colors[band % 2], pts);
      }
      break;
    }
    case 'peacock':
      for (const [x, y, r] of [[0, 0.3, 0.17], [-0.32, 0.08, 0.13], [0.32, 0.08, 0.13], [-0.16, -0.24, 0.11], [0.16, -0.24, 0.11]] as [number, number, number][]) {
        circle(ctx, A, x, y, r);
        circle(ctx, S, x, y, r * 0.7);
        circle(ctx, '#1565ff', x, y, r * 0.42);
        circle(ctx, INK, x, y, r * 0.2);
      }
      break;
    case 'sun': {
      ctx.fillStyle = S;
      for (let i = 0; i < 16; i++) {
        const a0 = (i / 16) * Math.PI * 2;
        const a1 = a0 + Math.PI / 16;
        poly(ctx, i % 2 ? S : A, [[0, 0.06], [Math.cos(a0) * 1.2, 0.06 + Math.sin(a0) * 1.2], [Math.cos(a1) * 1.2, 0.06 + Math.sin(a1) * 1.2]]);
      }
      circle(ctx, A, 0, 0.06, 0.26);
      circle(ctx, S, 0, 0.06, 0.18);
      break;
    }
    case 'stars':
      for (const [x, y, r] of [[0, 0.3, 0.22], [-0.34, 0.02, 0.15], [0.34, 0.02, 0.15], [0, -0.26, 0.17], [-0.2, -0.52, 0.09], [0.2, -0.52, 0.09], [-0.38, 0.38, 0.09], [0.38, 0.38, 0.09]] as [number, number, number][]) {
        poly(
          ctx,
          r > 0.1 ? S : A,
          Array.from({ length: 10 }, (_, i) => {
            const a = Math.PI / 2 + (i * Math.PI) / 5;
            const rr = i % 2 ? r * 0.42 : r;
            return [x + Math.cos(a) * rr, y + Math.sin(a) * rr] as Pt;
          }),
        );
      }
      break;
    case 'waves': {
      const colors = [S, A, PAPER_WHITE];
      for (let band = 0; band < 6; band++) {
        const y = 0.6 - band * 0.26;
        ctx.fillStyle = colors[band % 3];
        ctx.beginPath();
        ctx.moveTo(-E, y);
        for (let i = 0; i <= 20; i++) {
          const x = -E + i * 0.1;
          ctx.lineTo(x, y + Math.sin(x * 9) * 0.05);
        }
        ctx.lineTo(E, y - 0.13);
        for (let i = 20; i >= 0; i--) {
          const x = -E + i * 0.1;
          ctx.lineTo(x, y - 0.13 + Math.sin(x * 9) * 0.05);
        }
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'halves':
      ctx.fillStyle = S;
      ctx.fillRect(0, -E, E, 2 * E);
      circle(ctx, A, 0, 0.08, 0.18);
      circle(ctx, PAPER_WHITE, 0, 0.08, 0.08);
      break;
    case 'fireworks': {
      ctx.fillStyle = INK;
      ctx.fillRect(-E, -E, 2 * E, 2 * E);
      const bursts: [number, number, number, string][] = [[0, 0.3, 0.3, A], [-0.3, -0.12, 0.22, S], [0.32, -0.05, 0.2, P], [0.05, -0.4, 0.16, '#ffd400']];
      ctx.lineCap = 'round';
      for (const [x, y, r, c] of bursts) {
        ctx.strokeStyle = c;
        ctx.lineWidth = 0.025;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.25);
          ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
          ctx.stroke();
        }
        circle(ctx, '#fff6d8', x, y, r * 0.12);
      }
      break;
    }
    case 'water': {
      ctx.fillStyle = '#2f86d6';
      ctx.fillRect(-E, -E, 2 * E, 2 * E);
      for (let band = 0; band < 4; band++) {
        const y = 0.5 - band * 0.36;
        ctx.fillStyle = band % 2 ? '#8fd3ff' : PAPER_WHITE;
        ctx.beginPath();
        ctx.moveTo(-E, y);
        for (let i = 0; i <= 20; i++) ctx.lineTo(-E + i * 0.1, y + Math.sin(i * 1.2) * 0.05);
        ctx.lineTo(E, y - 0.07);
        for (let i = 20; i >= 0; i--) ctx.lineTo(-E + i * 0.1, y - 0.07 + Math.sin(i * 1.2) * 0.05);
        ctx.fill();
      }
      for (const [x, y] of [[-0.3, 0.25], [0.28, 0.05], [-0.1, -0.3], [0.2, -0.45], [0, 0.45]] as [number, number][]) {
        for (let i = 0; i < 5; i++) circle(ctx, '#ffd400', x + Math.cos((i / 5) * Math.PI * 2) * 0.05, y + Math.sin((i / 5) * Math.PI * 2) * 0.05, 0.035);
        circle(ctx, '#e8a000', x, y, 0.025);
      }
      break;
    }
    case 'lantern': {
      ctx.fillStyle = '#2b1440';
      ctx.fillRect(-E, -E, 2 * E, 2 * E);
      ctx.strokeStyle = '#e8b04b';
      ctx.lineWidth = 0.012;
      ctx.beginPath();
      ctx.moveTo(-E, 0.5);
      ctx.quadraticCurveTo(0, 0.25, E, 0.5);
      ctx.stroke();
      for (const [x, c] of [[-0.45, A], [-0.15, S], [0.15, '#ffd400'], [0.45, P]] as [number, string][]) {
        const y = 0.5 - (1 - Math.abs(x) / 0.9) * 0.18 - 0.12;
        circle(ctx, 'rgba(255, 214, 120, 0.35)', x, y, 0.13);
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.ellipse(x, y, 0.07, 0.1, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const [x, y] of [[-0.25, -0.2], [0.25, -0.25], [0, -0.45]] as [number, number][]) {
        circle(ctx, 'rgba(255, 214, 120, 0.3)', x, y, 0.09);
        circle(ctx, '#ffd36b', x, y, 0.035);
      }
      break;
    }
    case 'chula': {
      ctx.fillStyle = '#b3122e';
      ctx.fillRect(-E, -E, 2 * E, 2 * E);
      for (const [r, c] of [[0.62, '#f5f1e6'], [0.5, '#1f3f9e'], [0.36, '#f5f1e6']] as [number, string][]) {
        poly(
          ctx,
          c,
          Array.from({ length: 16 }, (_, i) => {
            const a = Math.PI / 2 + (i * Math.PI) / 8;
            const rr = i % 2 ? r * 0.55 : r;
            return [Math.cos(a) * rr, Math.sin(a) * rr] as Pt;
          }),
        );
      }
      circle(ctx, '#e8b04b', 0, 0, 0.12);
      break;
    }
    case 'balloon': {
      ctx.fillStyle = '#1f2a66';
      ctx.fillRect(-E, -E, 2 * E, 2 * E);
      for (const [x, y, r, c] of [[0, 0.22, 0.22, A], [-0.33, -0.12, 0.14, S], [0.33, -0.1, 0.15, P], [0.02, -0.42, 0.1, '#ffd400']] as [number, number, number, string][]) {
        circle(ctx, 'rgba(255, 160, 60, 0.25)', x, y, r * 1.5);
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.ellipse(x, y, r * 0.75, r, 0, 0, Math.PI * 2);
        ctx.fill();
        circle(ctx, '#ffd36b', x, y - r * 1.05, r * 0.18);
      }
      break;
    }
    case 'sash':
      poly(ctx, S, [[-E, 0.65], [-E, 1.35], [E, -0.65], [E, -1.35]]);
      poly(ctx, A, [[-E, 0.88], [-E, 1.12], [E, -0.88], [E, -1.12]]);
      circle(ctx, S, -0.34, 0.4, 0.12);
      circle(ctx, S, 0.34, -0.4, 0.12);
      break;
  }
}

function paintFrame(ctx: CanvasRenderingContext2D, k: KiteConfig) {
  ctx.strokeStyle = BAMBOO;
  ctx.lineCap = 'round';
  ctx.lineWidth = 0.022;
  const line = (a: Pt, b: Pt) => {
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
  };
  switch (k.shape) {
    case 'fighter':
      line([0, 0.6], [0, -0.56]);
      ctx.lineWidth = 0.026;
      ctx.beginPath();
      ctx.moveTo(-0.6, 0);
      ctx.quadraticCurveTo(0, 0.44, 0.6, 0);
      ctx.stroke();
      poly(ctx, INK, [[0, -0.5], [0.15, -0.72], [-0.15, -0.72]]);
      break;
    case 'hexagon':
      line([0, 0.55], [0, -0.55]);
      line([-0.48, 0.28], [0.48, -0.28]);
      line([0.48, 0.28], [-0.48, -0.28]);
      break;
    case 'diamond':
      line([0, 0.68], [0, -0.64]);
      ctx.beginPath();
      ctx.moveTo(-0.44, 0.18);
      ctx.quadraticCurveTo(0, 0.26, 0.44, 0.18);
      ctx.stroke();
      break;
    case 'delta':
      line([0, 0.62], [0, -0.44]);
      line([-0.4, -0.04], [0.4, -0.04]);
      break;
    case 'butterfly':
    case 'bird':
      line([0, 0.5], [0, -0.36]);
      break;
    case 'star':
      line([0, 0.66], [0, -0.3]);
      line([-0.66, 0.18], [0.66, 0.18]);
      break;
    case 'heart':
      line([0, 0.3], [0, -0.58]);
      line([-0.6, 0.3], [0.6, 0.3]);
      break;
    case 'fish':
      line([0, 0.64], [0, -0.52]);
      circle(ctx, PAPER_WHITE, 0, 0.42, 0.075);
      circle(ctx, INK, 0, 0.42, 0.04);
      break;
    case 'crescent':
      ctx.beginPath();
      ctx.arc(0, 0.02, 0.6, Math.PI * 0.92, Math.PI * 2.08);
      ctx.stroke();
      break;
    case 'rokkaku':
      line([0, 0.66], [0, -0.66]);
      line([-0.56, 0.3], [0.56, 0.3]);
      line([-0.48, -0.18], [0.48, -0.18]);
      break;
    case 'lotus':
      line([0, 0.66], [0, -0.4]);
      line([-0.6, 0.16], [0.6, 0.16]);
      break;
  }
}

export function paintKite(ctx: CanvasRenderingContext2D, k: KiteConfig, size: number): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const s = size / (2 * KITE_EXTENT);
  ctx.setTransform(s, 0, 0, -s, size / 2, size / 2);
  ctx.save();
  trace(ctx, OUTLINES[k.shape]);
  ctx.clip();
  paintPattern(ctx, k);
  ctx.restore();
  paintFrame(ctx, k);
  trace(ctx, OUTLINES[k.shape]);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 0.014;
  ctx.stroke();
  ctx.restore();
}

export function drawKitePreview(canvas: HTMLCanvasElement, kite: KiteConfig, time = 0): void {
  const ctx = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const kiteSize = Math.min(W, H) * 0.72;
  const off = document.createElement('canvas');
  off.width = off.height = Math.round(kiteSize);
  paintKite(off.getContext('2d')!, kite, off.width);
  const ox = (W - kiteSize) / 2;
  const oy = H * 0.04;
  const s = kiteSize / (2 * KITE_EXTENT);
  const colors = ribbonColors(kite);
  for (const spec of RIBBONS[kite.shape]) {
    for (let r = 0; r < spec.count; r++) {
      const x0 = ox + kiteSize / 2 + spec.at[0] * s + (r - (spec.count - 1) / 2) * spec.width * s * 0.6;
      const y0 = oy + kiteSize / 2 - spec.at[1] * s;
      const len = Math.min(H - y0 - 4, spec.length * s * 0.45);
      ctx.strokeStyle = colors[(r + (spec.at[0] > 0 ? 1 : 0)) % colors.length];
      ctx.lineWidth = Math.max(1.5, spec.width * s * 0.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      for (let i = 1; i <= 12; i++) {
        const f = i / 12;
        ctx.lineTo(x0 + Math.sin(time * 3 + f * 6 + r) * 6 * f + (r - 1) * f * 8, y0 + f * len);
      }
      ctx.stroke();
    }
  }
  ctx.drawImage(off, ox, oy, kiteSize, kiteSize);
}
