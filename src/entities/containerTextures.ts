import * as THREE from 'three';
import type { DamageType } from '../data/generators';

/** 箱体图集布局（画布像素，y 向下），所有同色箱共享一张 */
export const ATLAS = { w: 1024, h: 512 };
export const REGION = {
  side: [0, 0, 1024, 224],
  roof: [0, 224, 1024, 384],
  front: [0, 384, 256, 512],
  door: [256, 384, 512, 512],
  bottom: [512, 384, 640, 512],
} as const;

function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l * k)));
  return `#${c.getHexString()}`;
}

/** 波纹：沿 x 方向的明暗条 */
function ribs(g: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, base: string, n: number, vertical = true): void {
  g.fillStyle = base;
  g.fillRect(x0, y0, w, h);
  const step = (vertical ? w : h) / n;
  for (let i = 0; i < n; i++) {
    const p = (vertical ? x0 : y0) + i * step;
    const grad = vertical ? g.createLinearGradient(p, 0, p + step, 0) : g.createLinearGradient(0, p, 0, p + step);
    grad.addColorStop(0, shade(base, 1.18));
    grad.addColorStop(0.45, shade(base, 1.0));
    grad.addColorStop(0.55, shade(base, 0.78));
    grad.addColorStop(1, shade(base, 0.95));
    g.fillStyle = grad;
    if (vertical) g.fillRect(p, y0, step, h);
    else g.fillRect(x0, p, w, step);
  }
}

function frame(g: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, base: string, t: number): void {
  g.fillStyle = shade(base, 0.7);
  g.fillRect(x0, y0, w, t);
  g.fillRect(x0, y0 + h - t, w, t);
  g.fillRect(x0, y0, t * 1.4, h);
  g.fillRect(x0 + w - t * 1.4, y0, t * 1.4, h);
}

const bodyCache = new Map<string, THREE.CanvasTexture>();

export function bodyTexture(color: string): THREE.CanvasTexture {
  const hit = bodyCache.get(color);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = ATLAS.w;
  c.height = ATLAS.h;
  const g = c.getContext('2d')!;
  const [sx, sy, sx1, sy1] = REGION.side;
  ribs(g, sx, sy, sx1 - sx, sy1 - sy, color, 44);
  frame(g, sx, sy, sx1 - sx, sy1 - sy, color, 12);
  const [rx, ry, rx1, ry1] = REGION.roof;
  ribs(g, rx, ry, rx1 - rx, ry1 - ry, shade(color, 1.05), 60);
  frame(g, rx, ry, rx1 - rx, ry1 - ry, color, 8);
  const [fx, fy, fx1, fy1] = REGION.front;
  ribs(g, fx, fy, fx1 - fx, fy1 - fy, color, 8, false);
  frame(g, fx, fy, fx1 - fx, fy1 - fy, color, 10);
  // 箱门端：两扇门、四根锁杆
  const [dx, dy, dx1, dy1] = REGION.door;
  const dw = dx1 - dx, dh = dy1 - dy;
  g.fillStyle = shade(color, 0.95);
  g.fillRect(dx, dy, dw, dh);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = shade(color, i % 2 ? 0.85 : 1.08);
    g.fillRect(dx + 14, dy + 12 + i * ((dh - 24) / 6), dw - 28, (dh - 24) / 6);
  }
  frame(g, dx, dy, dw, dh, color, 10);
  g.fillStyle = shade(color, 0.6);
  g.fillRect(dx + dw / 2 - 1.5, dy, 3, dh);
  g.fillStyle = '#9aa3ab';
  for (const f of [0.18, 0.36, 0.64, 0.82]) g.fillRect(dx + dw * f - 2, dy + 8, 4, dh - 16);
  for (const f of [0.36, 0.64]) {
    g.fillStyle = '#c0c6cc';
    g.fillRect(dx + dw * f - 8, dy + dh * 0.55, 16, 5);
  }
  const [bx, by, bx1, by1] = REGION.bottom;
  g.fillStyle = '#1d1f22';
  g.fillRect(bx, by, bx1 - bx, by1 - by);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  bodyCache.set(color, t);
  return t;
}

/** 箱号标记贴图：两行，箱号（校验位加框）+ 箱型代码 */
export function markingTexture(no: string, sizeType: string, dark: boolean): THREE.CanvasTexture {
  // 与标记平面 1.3 × 0.5 同比例
  const c = document.createElement('canvas');
  c.width = 400;
  c.height = 154;
  const g = c.getContext('2d')!;
  const ink = dark ? '#f4f4f4' : '#151515';
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.textBaseline = 'middle';
  g.font = 'bold 50px "Arial Black", Arial, Helvetica, sans-serif';
  const main = `${no.slice(0, 4)} ${no.slice(4, 10)}`;
  const w = g.measureText(main).width, cw = g.measureText(no[10]).width;
  // 超宽时整体横向压缩
  const total = w + cw + 34;
  g.save();
  g.scale(Math.min(1, 384 / total), 1);
  g.fillText(main, 8, 46);
  g.fillText(no[10], 8 + w + 22, 46);
  g.lineWidth = 4;
  g.strokeRect(8 + w + 12, 16, cw + 20, 60);
  g.restore();
  g.font = 'bold 40px "Arial Black", Arial, Helvetica, sans-serif';
  g.fillText(sizeType, 8, 116);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 箱损贴图集：每种损伤 128×128 一格 */
export const DAMAGE_SLOTS: Record<DamageType, number> = { dent: 0, hole: 1, rust: 2, deform: 3, scratch: 4 };
let damageTex: THREE.CanvasTexture | null = null;

export function damageTexture(): THREE.CanvasTexture {
  if (damageTex) return damageTex;
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 128;
  const g = c.getContext('2d')!;
  // 凹陷
  let grad = g.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.75)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.35)');
  grad.addColorStop(0.85, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // 破洞
  g.save();
  g.translate(192, 64);
  g.beginPath();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, r = 34 + ((i * 37) % 17);
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = '#050505';
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(200,200,200,0.8)';
  g.stroke();
  g.restore();
  // 锈蚀
  for (let i = 0; i < 90; i++) {
    const a = i * 2.399, r = Math.sqrt(i) * 5.6;
    g.fillStyle = `rgba(${120 + (i % 5) * 18},${50 + (i % 3) * 14},${20},${0.35 + (i % 4) * 0.12})`;
    g.beginPath();
    g.arc(320 + Math.cos(a) * r, 64 + Math.sin(a) * r, 6 + (i % 6), 0, Math.PI * 2);
    g.fill();
  }
  // 变形：波浪状明暗
  for (let i = 0; i < 6; i++) {
    g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.55)';
    g.lineWidth = 9;
    g.beginPath();
    for (let x = 0; x <= 110; x += 5) g.lineTo(394 + x, 22 + i * 16 + Math.sin(x / 12 + i) * 9);
    g.stroke();
  }
  // 划痕
  g.strokeStyle = 'rgba(235,235,235,0.9)';
  for (let i = 0; i < 7; i++) {
    g.lineWidth = 1.5 + (i % 3);
    g.beginPath();
    g.moveTo(522, 30 + i * 11);
    g.lineTo(630, 18 + i * 13);
    g.stroke();
  }
  damageTex = new THREE.CanvasTexture(c);
  damageTex.colorSpace = THREE.SRGBColorSpace;
  return damageTex;
}
