import * as THREE from 'three';
import { CONFIG, DEG } from '../config';
import { ColliderWorld, OBB2 } from '../core/collision';
import { Input } from '../core/Input';
import { clamp, lerp, wrapAngle } from '../core/util';
import { VisionCamera } from '../vision/VisionCamera';
import { CONTAINER, Pose2 } from '../world/layout';
import type { Stacks } from '../world/Stacks';
import type { Container } from './Container';
import { Crane, GuideHint, LockState, forwardQuat, heightHint, worldYaw } from './Crane';
import { RS, RSModel, buildRSModel } from './reachStackerModel';

const C = CONFIG.rs;

/** 正面吊：前轴驱动、后轮转向；吊具位置由臂架逆解得到 */
export class ReachStacker implements Crane {
  readonly id = 'rs' as const;
  readonly label = '正面吊';
  readonly cameras: VisionCamera[];
  carried: Container | null = null;
  x = 0; z = 0; yaw = 0; speed = 0; steer = 0;
  /** 吊具相对前轴的前伸距离、底面高度、旋转角 */
  sx = 3.5; sy = 6; rot = 0;
  goal: THREE.Vector3 | null = null;
  private m: RSModel;
  private align: { a: { x: number; z: number; sx: number; rot: number }; b: { x: number; z: number; sx: number; rot: number }; t: number; dur: number } | null = null;

  constructor(private stacks: Stacks, scene: THREE.Scene, pose: Pose2) {
    this.m = buildRSModel();
    scene.add(this.m.group);
    // 吊具两端各一台箱号相机，装在伸向正面吊一侧的支臂末端，离箱面约 2 m、下俯 20°，
    // 正对着拍箱子朝向正面吊这一面的箱号。吊具坐标系：+X 沿箱长，+Z 指向正面吊前方
    const side = (name: string, x: number): VisionCamera => {
      const v = new VisionCamera(name, 60, ['container'], 30);
      v.cam.position.set(x, 0.15, -3.2);
      v.cam.quaternion.copy(forwardQuat(new THREE.Vector3(0, -0.36, 1)));
      this.m.spreader.add(v.cam);
      const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f33 });
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.34), new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.4 }));
      housing.position.set(x, 0.15, -3.4);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3.0), dark);
      arm.position.set(x, 0.38, -2.0);
      this.m.spreader.add(housing, arm);
      return v;
    };
    const front = new VisionCamera('正面吊-车号相机', 70, ['wagon'], 40);
    // 装在车架前部偏高处并下俯约 27°，平车车号偏离车身中线 ±2.5 m 也在画面内
    front.cam.position.set(RS.front - 0.8, 2.3, 0);
    front.cam.quaternion.copy(forwardQuat(new THREE.Vector3(1, -0.5, 0)));
    this.m.group.add(front.cam);
    this.cameras = [side('正面吊-吊具左相机', -4.8), side('正面吊-吊具右相机', 4.8), front];
    this.x = pose.x; this.z = pose.z; this.yaw = pose.yaw;
    this.solve();
    this.sync();
  }

  get spreader(): THREE.Object3D { return this.m.spreader; }

  keyHints(): [string, string][] {
    return [['W / S', '前进 / 后退'], ['A / D', '转向（后轮转向）'], ['I / K', '吊具上升 / 下降'],
      ['J / L', '吊具回缩 / 前伸'], ['Q / E', '吊具旋转'], ['空格', '闭锁 / 开锁'], ['Tab', '切换回集卡']];
  }

  speedKmh(): number { return this.speed * 3.6; }

  obbAt(x: number, z: number, yaw: number): OBB2 {
    const c = (RS.front + RS.rear) / 2;
    return { cx: x + Math.cos(yaw) * c, cz: z - Math.sin(yaw) * c, hx: (RS.front - RS.rear) / 2, hz: RS.width / 2, yaw };
  }

  colliderBoxes(): OBB2[] { return [this.obbAt(this.x, this.z, this.yaw)]; }

  /** 臂架逆解：限制臂长与仰角后回写吊具位置。返回臂长与仰角 */
  private solve(): { len: number; ang: number } {
    const dx = this.sx - RS.pivot.x, dy = this.sy + RS.hang - RS.pivot.y;
    const len = clamp(Math.hypot(dx, dy), RS.boomMin, RS.boomMax);
    const ang = clamp(Math.atan2(dy, dx), RS.angleMin, RS.angleMax);
    this.sx = RS.pivot.x + len * Math.cos(ang);
    this.sy = RS.pivot.y + len * Math.sin(ang) - RS.hang;
    return { len, ang };
  }

  spreaderPose(): { x: number; y: number; z: number; yaw: number } {
    const p = new THREE.Vector3();
    this.m.spreader.getWorldPosition(p);
    return { x: p.x, y: p.y, z: p.z, yaw: worldYaw(this.m.spreader) };
  }

  /** 吊具（或所吊箱）底面到下方最高顶面的净空，负值表示穿模 */
  private clearance(): number {
    this.sync();
    const p = this.spreaderPose();
    const foot: OBB2 = { cx: p.x, cz: p.z, hx: CONTAINER.L / 2, hz: CONTAINER.W / 2, yaw: p.yaw };
    return p.y - (this.carried?.height ?? 0) - this.stacks.floorUnder(foot);
  }

  get aligning(): boolean { return !!this.align; }

  /**
   * 自动对正：沿车身前后用臂架伸缩、旋转吊具，高度不变。
   * 车身不横向平移（平移可能把车身推进铁路或箱垛），剩下的偏差沿箱长方向，由箱子吸附补齐。
   */
  alignTo(x: number, z: number, yaw: number, seconds: number): void {
    const p = this.spreaderPose();
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const df = (x - p.x) * fx + (z - p.z) * fz;
    let dyaw = wrapAngle(yaw - p.yaw);
    if (dyaw > Math.PI / 2) dyaw -= Math.PI;
    if (dyaw < -Math.PI / 2) dyaw += Math.PI;
    let rot = this.rot + dyaw;
    if (rot > 95 * DEG) rot -= Math.PI;
    if (rot < -95 * DEG) rot += Math.PI;
    this.align = {
      a: { x: this.x, z: this.z, sx: this.sx, rot: this.rot },
      b: { x: this.x, z: this.z, sx: this.sx + df, rot },
      t: 0, dur: seconds,
    };
    this.speed = 0;
  }

  update(dt: number, input: Input | null, colliders: ColliderWorld): void {
    if (this.align) {
      const { a, b } = this.align;
      this.align.t = Math.min(1, this.align.t + dt / this.align.dur);
      const k = 1 - (1 - this.align.t) ** 3;
      const sy = this.sy;
      Object.assign(this, { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k), sx: lerp(a.sx, b.sx, k), rot: lerp(a.rot, b.rot, k), sy });
      this.solve();
      if (this.align.t >= 1) this.align = null;
      this.sync();
      return;
    }
    const prev = { x: this.x, z: this.z, yaw: this.yaw, sx: this.sx, sy: this.sy, rot: this.rot };
    const c0 = this.clearance();
    const drive = input ? input.axis(['KeyS'], ['KeyW']) : 0;
    const steerIn = input ? input.axis(['KeyD'], ['KeyA']) : 0;
    let v = this.speed;
    if (drive !== 0 && Math.sign(drive) !== Math.sign(v) && Math.abs(v) > 0.1) v += Math.sign(drive) * C.brake * dt;
    else if (drive !== 0) v += drive * C.accel * dt;
    else v = Math.sign(v) * Math.max(0, Math.abs(v) - C.brake * 0.5 * dt);
    this.speed = clamp(v, -C.reverseSpeed, C.maxSpeed);
    this.steer += clamp(steerIn * C.maxSteer - this.steer, -C.steerRate * dt, C.steerRate * dt);
    this.yaw = wrapAngle(this.yaw + (this.speed * Math.tan(this.steer) / RS.wheelbase) * dt);
    this.x += Math.cos(this.yaw) * this.speed * dt;
    this.z -= Math.sin(this.yaw) * this.speed * dt;
    if (colliders.blocked(this.obbAt(prev.x, prev.z, prev.yaw), this.obbAt(this.x, this.z, this.yaw), ['rs'])) {
      Object.assign(this, { x: prev.x, z: prev.z, yaw: prev.yaw, speed: 0 });
    }
    if (input) {
      this.sy += input.axis(['KeyK'], ['KeyI']) * C.spreaderSpeed * dt;
      this.sx += input.axis(['KeyJ'], ['KeyL']) * C.spreaderSpeed * dt;
      this.rot = clamp(this.rot + input.axis(['KeyE'], ['KeyQ']) * C.rotateSpeed * dt, -95 * DEG, 95 * DEG);
    }
    this.solve();
    // 只拦住让穿模变得更严重的动作；已经卡在里面时仍然可以起升或移出
    const worse = (): boolean => { const c = this.clearance(); return c < -0.02 && c < c0 - 1e-6; };
    if (worse()) {
      this.sy = prev.sy;
      this.solve();
      if (worse()) {
        Object.assign(this, prev);
        this.speed = 0;
        this.solve();
      }
    }
    for (const w of this.m.wheels) w.rotation.z -= (this.speed * dt) / 0.8;
    for (const p of this.m.rearPivots) p.rotation.y = -this.steer;
    this.sync();
  }

  private sync(): void {
    const { len, ang } = this.solveView();
    const m = this.m;
    m.group.position.set(this.x, 0, this.z);
    m.group.rotation.y = this.yaw;
    m.group.updateMatrixWorld();
    m.boom.rotation.z = ang;
    m.inner.position.x = len;
    m.spreader.position.set(this.sx, this.sy, 0);
    // 吊具 +X（箱长方向）垂直于臂架
    m.spreader.rotation.y = Math.PI / 2 + this.rot;
    const a = new THREE.Vector3(-2.6, 1.75, 0);
    const b = new THREE.Vector3(RS.pivot.x + 4 * Math.cos(ang), RS.pivot.y + 4 * Math.sin(ang) - 0.4, 0);
    m.cylinder.position.copy(a).add(b).multiplyScalar(0.5);
    m.cylinder.scale.set(1, 1, a.distanceTo(b));
    m.cylinder.lookAt(m.group.localToWorld(b.clone()));
    m.group.updateMatrixWorld(true);
  }

  private solveView(): { len: number; ang: number } {
    const dx = this.sx - RS.pivot.x, dy = this.sy + RS.hang - RS.pivot.y;
    return { len: Math.hypot(dx, dy), ang: Math.atan2(dy, dx) };
  }

  setLockState(s: LockState): void { this.m.setLock(s); }

  guideHints(dx: number, dz: number, dyaw: number, dh: number): GuideHint[] {
    // 转到车身坐标：前后靠行驶或臂架伸缩，左右靠转向行驶
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw), rx = Math.sin(this.yaw), rz = Math.cos(this.yaw);
    const df = dx * fx + dz * fz, dr = dx * rx + dz * rz;
    return [
      Math.abs(df) <= 0.4 ? { text: '前后 ✓ 已对准', ok: true }
        : { text: `前后 ${df > 0 ? '↑ 按 L 前伸（或 W 前进）' : '↓ 按 J 回缩（或 S 后退）'} ${Math.abs(df).toFixed(1)} m`, ok: false },
      Math.abs(dr) <= 0.9 ? { text: '左右 ✓ 偏差可接受', ok: true }
        : { text: `左右 ${dr > 0 ? '偏左，目标在右侧' : '偏右，目标在左侧'} ${Math.abs(dr).toFixed(1)} m（倒车后转向调整）`, ok: false },
      dyaw <= 15 ? { text: '角度 ✓', ok: true } : { text: `角度 按 Q / E 旋转吊具 ${dyaw.toFixed(0)}°`, ok: false },
      heightHint(dh, 'I', 'K', CONFIG.lock.height),
    ];
  }

  /** 回到待命位姿 */
  park(p: Pose2): void {
    Object.assign(this, { x: p.x, z: p.z, yaw: p.yaw, sx: 3.5, sy: 6, rot: 0, speed: 0, steer: 0 });
    this.solve();
    this.sync();
  }

  debugAlign(x: number, z: number, y: number, yaw: number): void {
    // 两个可选朝向中选车身不碰撞的那个
    for (const base of [yaw - Math.PI / 2, yaw + Math.PI / 2]) {
      const ry = wrapAngle(base);
      Object.assign(this, { x: x - Math.cos(ry) * 3.8, z: z + Math.sin(ry) * 3.8, yaw: ry, sx: 3.8, sy: y + 0.15, rot: 0, speed: 0, steer: 0 });
      this.solve();
      this.sync();
      if (this.alignOk) return;
    }
  }

  /** debugAlign 选择朝向时的碰撞检查，由外部注入 */
  alignCheck: ((o: OBB2) => boolean) | null = null;
  private get alignOk(): boolean {
    return !this.alignCheck || this.alignCheck(this.obbAt(this.x, this.z, this.yaw));
  }

  // CameraSubject：注视点偏向当前目标
  focus(out: THREE.Vector3): THREE.Vector3 {
    const p = this.spreaderPose();
    out.set((p.x + this.x) / 2, Math.max(2, p.y * 0.6), (p.z + this.z) / 2);
    if (this.goal) out.lerp(this.goal, 0.35);
    return out;
  }

  topView(pos: THREE.Vector3, look: THREE.Vector3): void {
    const p = this.spreaderPose();
    look.set(p.x, 0, p.z);
    if (this.goal) look.lerp(new THREE.Vector3(this.goal.x, 0, this.goal.z), 0.5);
    pos.set(look.x, 30, look.z + 0.5);
  }

  chasePosition(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.x - Math.cos(this.yaw) * 17 + Math.sin(this.yaw) * 6, 11, this.z + Math.sin(this.yaw) * 17 + Math.cos(this.yaw) * 6);
  }

  cabView(pos: THREE.Vector3, look: THREE.Vector3): void {
    pos.set(-2.2, 3.3, 0).applyMatrix4(this.m.group.matrixWorld);
    const p = this.spreaderPose();
    look.set(p.x, p.y, p.z);
  }
}
