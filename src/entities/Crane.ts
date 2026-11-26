import * as THREE from 'three';
import type { Machine } from '../core/Machine';
import { box, mat } from '../core/util';
import type { VisionCamera } from '../vision/VisionCamera';
import { CONTAINER } from '../world/layout';
import type { Container } from './Container';

export type LockState = 'idle' | 'ready' | 'locked' | 'place';

/** 方向提示：一行文字，是否已到位 */
export interface GuideHint { text: string; ok: boolean }

/** 吊机公共接口：吊具锚点原点为吊具底面中心，+X 为箱长方向 */
export interface Crane extends Machine {
  readonly spreader: THREE.Object3D;
  carried: Container | null;
  readonly cameras: VisionCamera[];
  /** 当前作业目标（源箱顶面或目标位顶面中心），用于视角和引导 */
  goal: THREE.Vector3 | null;
  /** 正在自动对正（闭锁/放箱前） */
  readonly aligning: boolean;
  /** 吊具底面中心（世界）与箱长方向朝向 */
  spreaderPose(): { x: number; y: number; z: number; yaw: number };
  setLockState(s: LockState): void;
  /** 用 seconds 秒把吊具水平对正到 (x, z, yaw)，高度不变 */
  alignTo(x: number, z: number, yaw: number, seconds: number): void;
  /** 按本机的操作方式给出方向提示；dh 为吊具（或所吊箱）底面到目标顶面的高度差 */
  guideHints(dx: number, dz: number, dyawDeg: number, dh: number): GuideHint[];
  /** 调试：把吊具对到目标上方 */
  debugAlign(x: number, z: number, y: number, yaw: number): void;
}

/** 高度方向的提示（两种吊机共用） */
export function heightHint(dh: number, upKey: string, downKey: string, maxGap: number): GuideHint {
  if (dh < -0.05) return { text: `起升 ↑ 按 ${upKey} 上升 ${(-dh).toFixed(1)} m（低于目标顶面）`, ok: false };
  if (dh > maxGap) return { text: `起升 ↓ 按 ${downKey} 下降 ${(dh - maxGap + 0.2).toFixed(1)} m 以上`, ok: false };
  return { text: `高度 ✓（距目标顶面 ${dh.toFixed(1)} m）`, ok: true };
}

const LOCK_COLORS: Record<LockState, number> = { idle: 0x777777, ready: 0x22c55e, locked: 0x3b82f6, place: 0x22c55e };

/** 40 尺伸缩吊具（原点为底面中心，+X 为长边） */
export function buildSpreader(): { group: THREE.Group; setState: (s: LockState) => void } {
  const g = new THREE.Group();
  const yellow = mat(0xf2b705, { rough: 0.5, metal: 0.3 });
  g.add(box(CONTAINER.L - 0.2, 0.32, 0.45, yellow, 0, 0.08, 0));
  for (const s of [-1, 1]) g.add(box(0.45, 0.32, CONTAINER.W, yellow, s * (CONTAINER.L / 2 - 0.3), 0.08, 0));
  const lamp = new THREE.MeshStandardMaterial({ color: 0x777777, emissive: 0x000000 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    g.add(box(0.16, 0.12, 0.16, lamp, sx * (CONTAINER.L / 2 - 0.3), 0.4, sz * (CONTAINER.W / 2 - 0.12)));
  }
  const setState = (s: LockState): void => {
    lamp.color.setHex(LOCK_COLORS[s]);
    lamp.emissive.setHex(s === 'idle' ? 0 : LOCK_COLORS[s]);
    lamp.emissiveIntensity = 0.8;
  };
  return { group: g, setState };
}

/** 俯视相机的朝向：视线向下，画面水平方向沿箱长 */
export function downwardQuat(): THREE.Quaternion {
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0));
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/** 朝局部 dir 方向看的相机朝向（画面上方尽量朝上） */
export function forwardQuat(dir: THREE.Vector3): THREE.Quaternion {
  const z = dir.clone().negate().normalize();
  const x = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** 世界坐标下物体 +X 轴的朝向角 */
export function worldYaw(o: THREE.Object3D): number {
  o.updateWorldMatrix(true, false);
  const e = o.matrixWorld.elements;
  return Math.atan2(-e[2], e[0]);
}
