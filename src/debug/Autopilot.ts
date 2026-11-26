import { CONFIG } from '../config';
import { clamp, wrapAngle } from '../core/util';
import type { Truck } from '../entities/Truck';
import type { XZ } from '../world/layout';

interface PathPt { x: number; z: number; s: number; dx: number; dz: number }

/**
 * 调试用自动驾驶：纯追踪算法沿折线行驶，让箱中心停在终点。
 * 冒烟测试用它驱动完整流程。
 */
export class Autopilot {
  private pts: PathPt[] = [];
  private total = 0;
  active = false;
  done = false;

  constructor(private truck: Truck) {}

  drive(points: XZ[], vmax = 7): void {
    if (points.length < 2) return;
    this.pts = [];
    let s = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const [x0, z0] = points[i], [x1, z1] = points[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      for (let d = 0; d < len; d += 1) this.pts.push({ x: x0 + dx * d, z: z0 + dz * d, s: s + d, dx, dz });
      s += len;
    }
    const last = this.pts[this.pts.length - 1];
    const [ex, ez] = points[points.length - 1];
    this.pts.push({ x: ex, z: ez, s, dx: last.dx, dz: last.dz });
    this.total = s;
    this.vmax = vmax;
    this.active = true;
    this.done = false;
  }

  private vmax = 7;

  stop(): void {
    this.active = false;
    this.truck.override = null;
  }

  update(): void {
    if (!this.active) return;
    const t = this.truck;
    const [cx, cz] = t.deckCenter();
    let best = 0, bd = Infinity;
    this.pts.forEach((p, i) => {
      const d = (p.x - cx) ** 2 + (p.z - cz) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    const p = this.pts[best];
    const along = p.s + (cx - p.x) * p.dx + (cz - p.z) * p.dz;
    const rem = this.total - along;

    const v = t.speed;
    const ld = 7 + Math.abs(v) * 0.8;
    const target = this.pointAt(along + ld);
    const alpha = wrapAngle(Math.atan2(-(target[1] - t.z), target[0] - t.x) - t.yaw);
    const delta = Math.atan2(2 * CONFIG.truck.wheelbase * Math.sin(alpha), ld);
    const steer = (delta * (1 + Math.abs(v) / CONFIG.truck.steerFade)) / CONFIG.truck.maxSteer;

    const vt = Math.min(this.vmax, t.speedLimit, Math.sqrt(2 * 1.0 * Math.max(0, rem - 0.05)));
    const c = { up: false, down: false, hand: false, steer: clamp(steer, -1, 1) };
    if (rem < 0.1 || this.done) {
      c.hand = true;
      this.done = true;
    } else if (v < vt - 0.15) c.up = true;
    else if (v > vt + 0.25) {
      if (v > 0.6) c.down = true;
      else c.hand = true;
    }
    t.override = c;
  }

  private pointAt(s: number): XZ {
    if (s >= this.total) {
      const e = this.pts[this.pts.length - 1];
      return [e.x + e.dx * (s - this.total), e.z + e.dz * (s - this.total)];
    }
    const i = this.pts.findIndex((p) => p.s >= s);
    const p = this.pts[Math.max(0, i)];
    return [p.x, p.z];
  }
}
