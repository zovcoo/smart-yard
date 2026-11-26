import * as THREE from 'three';
import { CONFIG } from '../config';
import { ColliderWorld, OBB2 } from '../core/collision';
import { Input } from '../core/Input';
import { clamp, lerp } from '../core/util';
import { VisionCamera } from '../vision/VisionCamera';
import { CONTAINER, GANTRY } from '../world/layout';
import type { Stacks } from '../world/Stacks';
import type { Container } from './Container';
import { Crane, GuideHint, LockState, downwardQuat, forwardQuat, heightHint } from './Crane';
import { GantryModel, buildGantryModel } from './gantryModel';

const C = CONFIG.gantry;

/** 轨道式龙门吊：大车沿 X，小车沿 Z，吊具方向固定沿 X */
export class GantryCrane implements Crane {
  readonly id = 'gantry' as const;
  readonly label = '龙门吊';
  readonly cameras: VisionCamera[];
  carried: Container | null = null;
  gx: number = GANTRY.start.x;
  tz: number = GANTRY.start.trolley;
  h: number = GANTRY.start.hoist;
  private v = { g: 0, t: 0, h: 0 };
  /** 作业结束后自动起升到该高度，让出下方通道 */
  raiseTo: number | null = null;
  goal: THREE.Vector3 | null = null;
  private align: { g0: number; t0: number; g1: number; t1: number; t: number; dur: number } | null = null;
  private m: GantryModel;

  constructor(private stacks: Stacks, scene: THREE.Scene, colliders: ColliderWorld) {
    this.m = buildGantryModel();
    scene.add(this.m.group);
    const top = new VisionCamera('龙门吊-吊具相机', 40, ['container'], 60);
    top.cam.position.set(1.6, GANTRY.beamH + 0.6, 0);
    top.cam.quaternion.copy(downwardQuat());
    this.m.trolley.add(top.cam);
    const side = new VisionCamera('龙门吊-车号相机', 80, ['wagon'], 30);
    side.cam.position.set(0, 1.4, GANTRY.railZN + 1.0);
    side.cam.quaternion.copy(forwardQuat(new THREE.Vector3(0, 0, 1)));
    this.m.group.add(side.cam);
    this.cameras = [top, side];
    this.sync();
    this.syncColliders(colliders);
  }

  get spreader(): THREE.Object3D { return this.m.spreader; }

  keyHints(): [string, string][] {
    return [['A / D', '大车行走（沿轨道）'], ['W / S', '小车行走（跨内）'], ['I / K', '吊具起升 / 下降'],
      ['空格', '闭锁 / 开锁'], ['Tab', '切换回集卡']];
  }

  speedKmh(): number | null { return null; }

  /** 龙门吊自己维护门腿碰撞体，不作为普通机械碰撞体 */
  colliderBoxes(): OBB2[] { return []; }

  private syncColliders(colliders: ColliderWorld): void {
    let i = 0;
    for (const z of [GANTRY.railZN, GANTRY.railZS]) for (const sx of [-1, 1]) {
      colliders.set(`gantry-leg-${i++}`, { cx: this.gx + sx * GANTRY.legHalfX, cz: z, hx: 1.4, hz: 0.8, yaw: 0 });
    }
  }

  spreaderPose(): { x: number; y: number; z: number; yaw: number } {
    return { x: this.gx, y: this.h, z: this.tz, yaw: 0 };
  }

  /** 吊具（或所吊箱）底面到下方最高顶面的净空，负值表示穿模 */
  private clearance(): number {
    const foot: OBB2 = { cx: this.gx, cz: this.tz, hx: CONTAINER.L / 2, hz: CONTAINER.W / 2, yaw: 0 };
    return this.h - (this.carried?.height ?? 0) - this.stacks.floorUnder(foot);
  }

  get aligning(): boolean { return !!this.align; }

  alignTo(x: number, z: number, _yaw: number, seconds: number): void {
    this.align = {
      g0: this.gx, t0: this.tz, t: 0, dur: seconds,
      g1: clamp(x, GANTRY.xMin, GANTRY.xMax), t1: clamp(z, GANTRY.trolleyMin, GANTRY.trolleyMax),
    };
    this.v = { g: 0, t: 0, h: 0 };
  }

  update(dt: number, input: Input | null, colliders: ColliderWorld): void {
    if (this.align) {
      const a = this.align;
      a.t = Math.min(1, a.t + dt / a.dur);
      const k = 1 - (1 - a.t) ** 3;
      this.gx = lerp(a.g0, a.g1, k);
      this.tz = lerp(a.t0, a.t1, k);
      if (a.t >= 1) this.align = null;
      this.syncColliders(colliders);
      this.sync();
      return;
    }
    const want = {
      g: (input ? input.axis(['KeyA'], ['KeyD']) : 0) * C.travelSpeed,
      t: (input ? input.axis(['KeyW'], ['KeyS']) : 0) * C.trolleySpeed,
      h: (input ? input.axis(['KeyK'], ['KeyI']) : this.raiseTo !== null && this.h < this.raiseTo ? 1 : 0) * C.hoistSpeed,
    };
    if (input || (this.raiseTo !== null && this.h >= this.raiseTo)) this.raiseTo = null;
    for (const k of ['g', 't', 'h'] as const) this.v[k] += clamp(want[k] - this.v[k], -C.accel * dt, C.accel * dt);
    const prev = { gx: this.gx, tz: this.tz, h: this.h };
    const c0 = this.clearance();
    this.gx = clamp(this.gx + this.v.g * dt, GANTRY.xMin, GANTRY.xMax);
    this.tz = clamp(this.tz + this.v.t * dt, GANTRY.trolleyMin, GANTRY.trolleyMax);
    this.h = clamp(this.h + this.v.h * dt, GANTRY.hoistMin, GANTRY.hoistMax);
    // 只拦住让穿模变得更严重的动作；已经卡在里面时仍然可以起升或移出
    const worse = (): boolean => { const c = this.clearance(); return c < -0.02 && c < c0 - 1e-6; };
    if (worse()) {
      this.h = prev.h;
      this.v.h = 0;
      if (worse()) {
        this.gx = prev.gx;
        this.tz = prev.tz;
        this.v.g = this.v.t = 0;
      }
    }
    if (this.gx !== prev.gx) this.syncColliders(colliders);
    this.sync();
  }

  guideHints(dx: number, dz: number, _dyaw: number, dh: number): GuideHint[] {
    const near = (d: number): boolean => Math.abs(d) <= 0.4;
    return [
      near(dx) ? { text: '大车 ✓ 已对准', ok: true } : { text: `大车 ${dx > 0 ? '→ 按 D' : '← 按 A'} 移动 ${Math.abs(dx).toFixed(1)} m`, ok: false },
      near(dz) ? { text: '小车 ✓ 已对准', ok: true } : { text: `小车 ${dz < 0 ? '↑ 按 W' : '↓ 按 S'} 移动 ${Math.abs(dz).toFixed(1)} m`, ok: false },
      heightHint(dh, 'I', 'K', CONFIG.lock.height),
    ];
  }

  private sync(): void {
    const m = this.m;
    m.group.position.set(this.gx, 0, 0);
    m.trolley.position.set(0, 0, this.tz);
    m.spreader.position.set(0, this.h, this.tz);
    const len = GANTRY.beamH + 0.9 - (this.h + 0.65);
    for (const r of m.ropes) r.scale.set(1, Math.max(0.1, len), 1);
    m.group.updateMatrixWorld(true);
  }

  setLockState(s: LockState): void { this.m.setLock(s); }

  debugAlign(x: number, z: number, y: number): void {
    this.gx = clamp(x, GANTRY.xMin, GANTRY.xMax);
    this.tz = clamp(z, GANTRY.trolleyMin, GANTRY.trolleyMax);
    this.h = y + 0.15;
    this.v = { g: 0, t: 0, h: 0 };
    this.sync();
  }

  // CameraSubject：从南侧斜俯视，同时框住吊具和当前目标；A/D、W/S 对应画面左右、上下
  private mid(out: THREE.Vector3): { span: number; top: number } {
    const g = this.goal;
    if (!g) {
      out.set(this.gx, this.h, this.tz);
      return { span: 0, top: this.h };
    }
    out.set((this.gx + g.x) / 2, (this.h + g.y) / 2, (this.tz + g.z) / 2);
    return { span: Math.hypot(g.x - this.gx, g.z - this.tz), top: Math.max(this.h, g.y) };
  }

  focus(out: THREE.Vector3): THREE.Vector3 {
    this.mid(out);
    out.y = Math.max(2, out.y - 2);
    return out;
  }

  /**
   * 相机在主梁外侧（x 偏 6 m）的高处，看向吊具时视线从近侧主梁下方穿过，主梁不会挡住吊具和目标
   */
  chasePosition(out: THREE.Vector3): THREE.Vector3 {
    const { span, top } = this.mid(out);
    return out.set(out.x + 6, top + 18 + span * 0.4, out.z + 13 + span * 0.5);
  }

  /** 俯视：放在主梁和小车下方，避免小车挡住吊具 */
  topView(pos: THREE.Vector3, look: THREE.Vector3): void {
    this.mid(look);
    look.y = 0;
    pos.set(look.x, GANTRY.beamH - 1.2, look.z + 0.6);
  }

  cabView(pos: THREE.Vector3, look: THREE.Vector3): void {
    pos.set(this.gx + 3.6, GANTRY.beamH - 2.2, this.tz + 2.4);
    look.set(this.gx, this.h, this.tz);
  }
}
