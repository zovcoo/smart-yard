import * as THREE from 'three';
import type { DamageFace, DamageSpec } from '../data/generators';

export type TargetKind = 'container' | 'plate' | 'wagon' | 'damage';

/** 可被相机识别的区域（箱号标记、车牌、车号、箱损点） */
export interface RecognitionTarget {
  id: string;
  kind: TargetKind;
  /** 真值文本；箱损为位置描述 */
  text: string;
  owner: THREE.Object3D;
  /** owner 局部坐标下的四个角点 */
  corners: THREE.Vector3[];
  /** owner 局部坐标下的法线 */
  normal: THREE.Vector3;
  /** 字符高度（米），箱损为损伤尺寸 */
  charHeight: number;
  /** 所属对象 id（箱号、车牌、车号） */
  ownerId: string;
  face?: DamageFace;
  damage?: DamageSpec;
}

export const targets = new Set<RecognitionTarget>();

let seq = 0;
export const nextTargetId = (prefix: string): string => `${prefix}-${++seq}`;

/** 平面矩形的四个角点：中心 c，沿 right、up 两个方向的半尺寸 */
export function rectCorners(c: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, hw: number, hh: number): THREE.Vector3[] {
  const r = right.clone().multiplyScalar(hw), u = up.clone().multiplyScalar(hh);
  return [
    c.clone().sub(r).sub(u),
    c.clone().add(r).sub(u),
    c.clone().add(r).add(u),
    c.clone().sub(r).add(u),
  ];
}
