import * as THREE from 'three';
import { CONFIG } from '../config';
import { ColliderWorld, OBB2 } from '../core/collision';
import { Input } from '../core/Input';
import { Machine } from '../core/Machine';
import { box, clamp, mat, textTexture, wheel } from '../core/util';
import { Pose2, TRUCK } from '../world/layout';
import { RecognitionTarget, nextTargetId, rectCorners, targets } from '../vision/targets';

const T = CONFIG.truck;

/** 驾驶指令：steer -1..1，正值左转 */
export interface TruckControls { up: boolean; down: boolean; hand: boolean; steer: number }

/** 集卡（牵引车 + 骨架挂车，按一个刚体处理）。原点在后轴中心，+X 为车头。 */
export class Truck implements Machine {
  readonly id = 'truck' as const;
  readonly group = new THREE.Group();
  /** 箱子挂载点（挂车平台中心） */
  readonly deck = new THREE.Group();
  readonly plateMesh: THREE.Mesh;
  readonly plateTarget: RecognitionTarget;
  x = 0;
  z = 0;
  yaw = 0;
  speed = 0;
  steer = 0;
  /** 当前限速（门禁通道内降低） */
  speedLimit = T.maxSpeed;
  /** 作业期间锁住油门 */
  throttleLocked = false;
  braking = false;
  /** 调试自动驾驶时覆盖玩家输入 */
  override: TruckControls | null = null;
  private frontPivots: THREE.Group[] = [];
  private wheels: THREE.Mesh[] = [];
  private brakeLights: THREE.MeshStandardMaterial;

  constructor(readonly plate: string, cabColor = 0xc0392b) {
    const g = this.group;
    const steel = mat(0x2b2f33, { metal: 0.5, rough: 0.6 });
    // 车架与挂车骨架
    for (const s of [-1, 1]) g.add(box(16.2, 0.3, 0.16, steel, 2.9, 0.85, s * 0.48));
    for (let x = -4.8; x <= 7.2; x += 2) g.add(box(0.14, 0.2, 2.3, steel, x, 1.12, 0));
    g.add(box(1.2, 0.12, 2.3, steel, 7.0, 1.2, 0));
    // 扭锁角柱
    for (const x of [TRUCK.containerX - 6.0, TRUCK.containerX + 6.0]) for (const s of [-1, 1]) {
      g.add(box(0.18, 0.12, 0.18, mat(0xf2c230), x, 1.23, s * 1.1));
    }
    // 驾驶室
    const cabMat = mat(cabColor, { rough: 0.5, metal: 0.2 });
    const cab = box(2.3, 2.2, 2.5, cabMat, 10.15, 1.05, 0);
    cab.userData.occluder = true;
    g.add(cab);
    g.add(box(2.0, 0.25, 2.3, cabMat, 10.0, 3.25, 0));
    const glass = new THREE.MeshStandardMaterial({ color: 0x1c2d3a, roughness: 0.15, metalness: 0.6 });
    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.95), glass);
    windshield.position.set(11.31, 2.55, 0);
    windshield.rotation.y = Math.PI / 2;
    g.add(windshield);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.8), glass);
      side.position.set(10.6, 2.6, s * 1.26);
      if (s < 0) side.rotation.y = Math.PI;
      g.add(side);
      g.add(box(0.08, 0.5, 0.08, steel, 11.0, 2.2, s * 1.45));
    }
    g.add(box(0.25, 0.4, 2.5, mat(0x3a3f44, { metal: 0.6 }), 11.3, 0.4, 0));
    g.add(box(0.06, 0.5, 1.6, mat(0x15181b), 11.33, 1.2, 0));
    for (const s of [-1, 1]) g.add(box(0.05, 0.16, 0.4, mat(0xfff6d5, { emissive: 0x777766 }), 11.43, 0.62, s * 0.95));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.2, 12), mat(0xb0b6bb, { metal: 0.8 })));
    const tank = g.children[g.children.length - 1];
    tank.rotation.z = Math.PI / 2;
    tank.position.set(8.0, 0.75, -1.0);
    // 车牌（黄牌）
    this.plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.14),
      new THREE.MeshBasicMaterial({ map: textTexture(plate, 330, 105, { bg: '#f2c200', color: '#111', size: 66 }) }));
    this.plateMesh.position.set(11.44, 0.62, 0);
    this.plateMesh.rotation.y = Math.PI / 2;
    g.add(this.plateMesh);
    this.plateTarget = {
      id: nextTargetId('plate'), kind: 'plate', text: plate, owner: g, ownerId: plate,
      corners: rectCorners(new THREE.Vector3(11.45, 0.62, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), 0.22, 0.07),
      normal: new THREE.Vector3(1, 0, 0), charHeight: 0.09,
    };
    targets.add(this.plateTarget);
    // 尾灯
    this.brakeLights = new THREE.MeshStandardMaterial({ color: 0x8a1010, emissive: 0x000000 });
    for (const s of [-1, 1]) g.add(box(0.06, 0.15, 0.35, this.brakeLights, TRUCK.rear - 0.03, 0.75, s * 0.95));
    // 车轮
    const tire = mat(0x1a1a1a, { rough: 0.9 });
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(10, 0.52, s * 1.05);
      const w = wheel(0.52, 0.32, tire);
      pivot.add(w);
      this.frontPivots.push(pivot);
      this.wheels.push(w);
      g.add(pivot);
      for (const ax of [5.9, 4.6, -1.4, -2.7, -4.0]) for (const off of [1.05, 0.72]) {
        const rw = wheel(0.52, 0.3, tire);
        rw.position.set(ax, 0.52, s * off);
        this.wheels.push(rw);
        g.add(rw);
      }
    }
    this.deck.position.set(TRUCK.containerX, TRUCK.deckH, 0);
    g.add(this.deck);
  }

  get label(): string {
    return `集卡 ${this.plate}`;
  }

  keyHints(): [string, string][] {
    return [
      ['W / ↑', '前进 / 加速'],
      ['S / ↓', '刹车，停稳后倒车'],
      ['A D / ← →', '转向'],
      ['空格', '手刹'],
    ];
  }

  speedKmh(): number {
    return this.speed * 3.6;
  }

  colliderBoxes(): OBB2[] {
    return [this.obb()];
  }

  setPose(p: Pose2): void {
    this.x = p.x;
    this.z = p.z;
    this.yaw = p.yaw;
    this.speed = 0;
    this.steer = 0;
    this.sync();
  }

  obbAt(x: number, z: number, yaw: number): OBB2 {
    const c = (TRUCK.front + TRUCK.rear) / 2;
    return { cx: x + Math.cos(yaw) * c, cz: z - Math.sin(yaw) * c, hx: (TRUCK.front - TRUCK.rear) / 2 + 0.1, hz: TRUCK.width / 2 + 0.05, yaw };
  }

  obb(): OBB2 {
    return this.obbAt(this.x, this.z, this.yaw);
  }

  /** 车头保险杠中心 */
  front(): [number, number] {
    return [this.x + Math.cos(this.yaw) * TRUCK.front, this.z - Math.sin(this.yaw) * TRUCK.front];
  }

  /** 箱中心（平台中心） */
  deckCenter(): [number, number] {
    return [this.x + Math.cos(this.yaw) * TRUCK.containerX, this.z - Math.sin(this.yaw) * TRUCK.containerX];
  }

  update(dt: number, input: Input | null, colliders: ColliderWorld): void {
    const o = this.override;
    const up = o ? o.up : input?.isDown('KeyW', 'ArrowUp') ?? false;
    const down = o ? o.down : input?.isDown('KeyS', 'ArrowDown') ?? false;
    const hand = o ? o.hand : input?.isDown('Space') ?? false;
    const steerIn = o ? clamp(o.steer, -1, 1) : input ? input.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']) : 0;
    let v = this.speed;
    this.braking = false;
    if (hand) {
      v = Math.sign(v) * Math.max(0, Math.abs(v) - T.brake * 1.4 * dt);
      this.braking = true;
    } else if (up && !this.throttleLocked) {
      v = v < -0.1 ? v + T.brake * dt : v + T.accel * dt;
      this.braking = this.speed < -0.1;
    } else if (down && !this.throttleLocked) {
      if (v > 0.1) {
        v -= T.brake * dt;
        this.braking = true;
      } else v -= T.accel * 0.6 * dt;
    } else {
      v = Math.sign(v) * Math.max(0, Math.abs(v) - T.drag * dt);
    }
    if (this.throttleLocked) v = Math.sign(v) * Math.max(0, Math.abs(v) - T.brake * dt);
    if (v > this.speedLimit) v = Math.max(this.speedLimit, v - T.brake * dt);
    v = clamp(v, -T.reverseSpeed, T.maxSpeed);
    this.speed = v;

    const target = steerIn * T.maxSteer / (1 + Math.abs(v) / T.steerFade);
    const ds = clamp(target - this.steer, -T.steerRate * dt, T.steerRate * dt);
    this.steer += ds;

    const yaw = this.yaw + (v * Math.tan(this.steer) / T.wheelbase) * dt;
    const x = this.x + Math.cos(yaw) * v * dt;
    const z = this.z - Math.sin(yaw) * v * dt;
    if (colliders.blocked(this.obb(), this.obbAt(x, z, yaw), ['truck'])) {
      this.speed = 0;
    } else {
      this.x = x;
      this.z = z;
      this.yaw = yaw;
    }
    for (const w of this.wheels) w.rotation.z -= (this.speed * dt) / 0.52;
    for (const p of this.frontPivots) p.rotation.y = this.steer;
    this.brakeLights.emissive.setHex(this.braking ? 0xff2020 : 0x000000);
    this.sync();
  }

  // CameraSubject
  focus(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.x + Math.cos(this.yaw) * 4, 2.5, this.z - Math.sin(this.yaw) * 4);
  }

  chasePosition(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.x - Math.cos(this.yaw) * 17, 8, this.z + Math.sin(this.yaw) * 17);
  }

  cabView(pos: THREE.Vector3, look: THREE.Vector3): void {
    this.group.updateMatrixWorld();
    pos.set(10.4, 2.75, -0.55).applyMatrix4(this.group.matrixWorld);
    look.set(30, 1.2, -0.55).applyMatrix4(this.group.matrixWorld);
  }

  private sync(): void {
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.yaw;
  }
}
