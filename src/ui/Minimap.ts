import { BUILDINGS, CONTAINER, GATE, RAIL, ROADS, STACK_A, STACK_B, XZ, YARD } from '../world/layout';
import { el } from './Hud';

const X0 = -160, Z0 = -100, X1 = 420, Z1 = 220;
const SIZE = 220, VIEW = 260;

export interface MapMarker { x: number; z: number; yaw: number; color: string; label?: string; arrow?: boolean }

/** 右上角小地图：静态底图 + 路线 + 机械位置（北向上） */
export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private base = document.createElement('canvas');

  constructor(parent: HTMLElement) {
    const root = el('div', 'panel minimap', parent);
    const c = el('canvas', '', root);
    c.width = c.height = SIZE * 2;
    c.style.width = c.style.height = `${SIZE}px`;
    this.ctx = c.getContext('2d')!;
    this.ctx.scale(2, 2);
    this.drawBase();
  }

  private drawBase(): void {
    const b = this.base;
    const k = 2;
    b.width = (X1 - X0) * k;
    b.height = (Z1 - Z0) * k;
    const g = b.getContext('2d')!;
    g.scale(k, k);
    g.translate(-X0, -Z0);
    g.fillStyle = '#3d4a33';
    g.fillRect(X0, Z0, X1 - X0, Z1 - Z0);
    g.fillStyle = '#8c8a82';
    g.fillRect(YARD.x0, YARD.z0, YARD.x1 - YARD.x0, YARD.z1 - YARD.z0);
    g.fillStyle = '#4a4d52';
    for (const [x0, z0, x1, z1] of ROADS) g.fillRect(x0, z0, x1 - x0, z1 - z0);
    g.fillStyle = '#b7b2a6';
    for (const [x0, z0, x1, z1] of BUILDINGS) g.fillRect(x0, z0, x1 - x0, z1 - z0);
    g.fillStyle = '#5c4033';
    g.fillRect(RAIL.x0, RAIL.z - 1.6, RAIL.x1 - RAIL.x0, 3.2);
    g.fillStyle = '#2f6fb0';
    for (const x of STACK_A.rows) g.fillRect(x - CONTAINER.W / 2, STACK_A.z - CONTAINER.L / 2, CONTAINER.W, CONTAINER.L);
    for (const x of STACK_B.bays) for (const z of STACK_B.rows) g.fillRect(x - CONTAINER.L / 2, z - CONTAINER.W / 2, CONTAINER.L, CONTAINER.W);
    g.fillStyle = '#d8c25a';
    g.fillRect(GATE.x0, -GATE.islandHalf, GATE.x1 - GATE.x0, GATE.islandHalf * 2);
    g.font = 'bold 9px sans-serif';
    g.fillStyle = '#fff';
    for (const [t, x, z] of [['门禁', 8, -12], ['正面吊区', 110, -48], ['龙门吊区', 225, -40], ['A 堆', 170, -63], ['铁路', 330, -68]] as const) g.fillText(t, x, z);
  }

  draw(center: XZ, route: XZ[], stop: XZ | null, markers: MapMarker[]): void {
    const g = this.ctx;
    const s = SIZE / VIEW;
    const ox = center[0] - VIEW / 2, oz = center[1] - VIEW / 2;
    g.fillStyle = '#3d4a33';
    g.fillRect(0, 0, SIZE, SIZE);
    g.drawImage(this.base, (ox - X0) * 2, (oz - Z0) * 2, VIEW * 2, VIEW * 2, 0, 0, SIZE, SIZE);
    const px = (x: number): number => (x - ox) * s, pz = (z: number): number => (z - oz) * s;
    if (route.length > 1) {
      g.strokeStyle = '#22d3ee';
      g.lineWidth = 2.5;
      g.setLineDash([6, 4]);
      g.beginPath();
      route.forEach(([x, z], i) => (i ? g.lineTo(px(x), pz(z)) : g.moveTo(px(x), pz(z))));
      g.stroke();
      g.setLineDash([]);
    }
    if (stop) {
      g.fillStyle = '#ffd400';
      g.beginPath();
      g.arc(px(stop[0]), pz(stop[1]), 4, 0, Math.PI * 2);
      g.fill();
    }
    for (const m of markers) {
      g.save();
      g.translate(px(m.x), pz(m.z));
      g.rotate(-m.yaw);
      g.fillStyle = m.color;
      g.beginPath();
      if (m.arrow) {
        g.moveTo(8, 0); g.lineTo(-6, 5); g.lineTo(-3, 0); g.lineTo(-6, -5);
      } else g.rect(-4, -4, 8, 8);
      g.closePath();
      g.fill();
      g.restore();
      if (m.label) {
        g.fillStyle = '#fff';
        g.font = '10px sans-serif';
        g.fillText(m.label, px(m.x) + 7, pz(m.z) - 6);
      }
    }
    g.fillStyle = '#fff';
    g.font = 'bold 11px sans-serif';
    g.fillText('N ↑', SIZE - 30, 14);
  }
}
