import * as THREE from 'three';
import { ColliderWorld, OBB2, obbOverlap } from '../core/collision';
import type { Container } from '../entities/Container';
import { CONTAINER } from './layout';

export type SurfaceKind = 'stack' | 'truck' | 'wagon';
export type Zone = 'A' | 'B' | 'RS' | 'GANTRY' | 'NONE';

/** 落箱面：堆位列、集卡平台、平车。anchor 的原点为第一层箱底中心，+X 为箱长方向。 */
export class LandingSurface {
  readonly containers: Container[] = [];
  readonly anchor = new THREE.Group();
  /** 平车车号 */
  wagonNo?: string;

  constructor(
    readonly id: string,
    readonly kind: SurfaceKind,
    readonly label: string,
    readonly zone: Zone,
    readonly maxTier: number,
  ) {}

  get count(): number { return this.containers.length; }
  get full(): boolean { return this.containers.length >= this.maxTier; }
  top(): Container | undefined { return this.containers[this.containers.length - 1]; }

  /** 世界坐标下的中心和朝向 */
  pose(): { x: number; y: number; z: number; yaw: number } {
    this.anchor.updateWorldMatrix(true, false);
    const e = this.anchor.matrixWorld.elements;
    return { x: e[12], y: e[13], z: e[14], yaw: Math.atan2(-e[2], e[0]) };
  }

  /** 当前顶面高度（世界） */
  topY(): number {
    return this.pose().y + this.containers.reduce((s, c) => s + c.height, 0);
  }

  /** 第 n 层（从 0 起）箱底高度 */
  levelY(n: number): number {
    return this.pose().y + this.containers.slice(0, n).reduce((s, c) => s + c.height, 0);
  }

  footprint(shrink = 0): OBB2 {
    const p = this.pose();
    return { cx: p.x, cz: p.z, hx: CONTAINER.L / 2 - shrink, hz: CONTAINER.W / 2 - shrink, yaw: p.yaw };
  }

  /** 直接放入（无动画） */
  push(c: Container): void {
    const y = this.containers.reduce((s, k) => s + k.height, 0);
    this.containers.push(c);
    this.anchor.add(c.group);
    c.group.position.set(0, y, 0);
    c.group.rotation.set(0, 0, 0);
  }

  pop(): Container | undefined {
    return this.containers.pop();
  }

  /** 接收吊来的箱子：保持世界位姿挂到 anchor 下，返回目标局部高度 */
  adopt(c: Container): number {
    const y = this.containers.reduce((s, k) => s + k.height, 0);
    this.containers.push(c);
    this.anchor.attach(c.group);
    return y;
  }

  /** 槽位显示名，例如 A-1-2 */
  slotName(tier = this.containers.length + 1): string {
    return this.kind === 'stack' ? `${this.label}-${tier}` : this.label;
  }
}

/** 额外的高度障碍物（驾驶室、机车），吊具不能降到其顶面以下 */
export interface HeightObstacle { obb(): OBB2; top(): number }

export class Stacks {
  readonly surfaces: LandingSurface[] = [];
  readonly obstacles: HeightObstacle[] = [];

  add(s: LandingSurface): LandingSurface {
    this.surfaces.push(s);
    return s;
  }

  find(id: string): LandingSurface | undefined {
    return this.surfaces.find((s) => s.id === id);
  }

  surfaceOf(c: Container): LandingSurface | undefined {
    return this.surfaces.find((s) => s.containers.includes(c));
  }

  /** 吊具（或所吊箱）投影下方的最高顶面 */
  floorUnder(foot: OBB2): number {
    let y = 0;
    for (const s of this.surfaces) {
      if (obbOverlap(foot, s.footprint(0.2))) y = Math.max(y, s.topY());
    }
    for (const o of this.obstacles) if (obbOverlap(foot, o.obb())) y = Math.max(y, o.top());
    return y;
  }

  /** 堆位列作为地面车辆的碰撞体 */
  syncColliders(colliders: ColliderWorld): void {
    for (const s of this.surfaces) {
      if (s.kind !== 'stack') continue;
      colliders.set(`stack-${s.id}`, s.footprint(-0.1), s.count > 0);
    }
  }
}
