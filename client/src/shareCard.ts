import type { KiteConfig } from '../../shared/config.ts';
import { paintKite } from './kiteArt.ts';

export interface CardData {
  background: string | null;
  title: string;
  score: { blue: number; red: number };
  lines: string[];
  kite: KiteConfig;
  cta: string;
  link: string;
}

const W = 1200;
const H = 630;
const FONT = `Lexend, Padauk, 'Noto Sans Thai', system-ui, sans-serif`;
const GOLD = '#e8b04b';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
}

function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement) {
  const scale = Math.max(W / img.width, H / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
}

function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, max: number): number {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (s > 14 && ctx.measureText(text).width > max) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${FONT}`;
  }
  return s;
}

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
}

export async function drawShareCard(d: CardData): Promise<Blob> {
  const texts = [d.title, d.cta, ...d.lines].join(' ');
  await Promise.all([800, 600].map((w) => document.fonts.load(`${w} 40px ${FONT}`, texts).catch(() => undefined)));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const bg = d.background ? await loadImage(d.background) : null;
  if (bg) cover(ctx, bg);
  else {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#2c4fa8');
    sky.addColorStop(0.62, '#f2b980');
    sky.addColorStop(0.62, '#4f7a35');
    sky.addColorStop(1, '#3b5e28');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
  }
  const shade = ctx.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, 'rgba(30, 12, 8, 0.94)');
  shade.addColorStop(0.5, 'rgba(30, 12, 8, 0.78)');
  shade.addColorStop(1, 'rgba(30, 12, 8, 0.05)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  const kiteSize = 300;
  const kiteCanvas = document.createElement('canvas');
  kiteCanvas.width = kiteCanvas.height = kiteSize;
  paintKite(kiteCanvas.getContext('2d')!, d.kite, kiteSize);
  const kx = 940;
  const ky = 250;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(kx, ky + 40);
  ctx.quadraticCurveTo(kx - 40, ky + 260, kx - 140, H + 10);
  ctx.stroke();
  ctx.translate(kx, ky);
  ctx.rotate(-0.18);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  ctx.drawImage(kiteCanvas, -kiteSize / 2, -kiteSize / 2);
  ctx.restore();

  const left = 64;
  const textMax = 620;
  ctx.textBaseline = 'alphabetic';
  const logo = 56;
  ctx.drawImage(kiteCanvas, left, 40, logo, logo);
  ctx.fillStyle = GOLD;
  ctx.font = `800 34px ${FONT}`;
  ctx.fillText('Laythargone', left + logo + 14, 81);

  ctx.fillStyle = '#fff3df';
  fit(ctx, d.title, 800, 64, textMax);
  ctx.fillText(d.title, left, 190);

  ctx.font = `800 120px ${FONT}`;
  const blue = String(d.score.blue);
  const dash = ' – ';
  let x = left;
  ctx.fillStyle = '#8fb0ff';
  ctx.fillText(blue, x, 320);
  x += ctx.measureText(blue).width;
  ctx.fillStyle = 'rgba(255, 243, 223, 0.6)';
  ctx.fillText(dash, x, 320);
  x += ctx.measureText(dash).width;
  ctx.fillStyle = '#ff8a8f';
  ctx.fillText(String(d.score.red), x, 320);

  ctx.fillStyle = 'rgba(255, 243, 223, 0.88)';
  d.lines.forEach((line, i) => {
    fit(ctx, line, 600, 30, textMax);
    ctx.fillText(line, left, 382 + i * 44);
  });

  const ctaSize = fit(ctx, d.cta, 800, 30, textMax - 60);
  const ctaW = ctx.measureText(d.cta).width + 60;
  const ctaY = 490;
  const red = ctx.createLinearGradient(0, ctaY, 0, ctaY + 64);
  red.addColorStop(0, '#c9362a');
  red.addColorStop(1, '#8d1d14');
  ctx.fillStyle = red;
  pill(ctx, left, ctaY, ctaW, 64);
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#fff3df';
  ctx.font = `800 ${ctaSize}px ${FONT}`;
  ctx.fillText(d.cta, left + 30, ctaY + 32 + ctaSize * 0.36);

  ctx.fillStyle = GOLD;
  const link = d.link.replace(/^https?:\/\//, '');
  fit(ctx, link, 600, 22, textMax);
  ctx.fillText(link, left, ctaY + 104);

  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('card'))), 'image/png'));
}
