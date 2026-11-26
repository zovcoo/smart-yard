import * as THREE from 'three';
import { box, mat, wheel } from '../core/util';
import { buildSpreader, LockState } from './Crane';

/** 正面吊几何参数（局部坐标：原点在前轴中心地面，+X 朝前） */
export const RS = {
  wheelbase: 6,
  rear: -8.6,
  front: 1.1,
  width: 4.2,
  pivot: new THREE.Vector2(-6.5, 4.3),
  boomMin: 9,
  boomMax: 18,
  angleMin: THREE.MathUtils.degToRad(-2),
  angleMax: THREE.MathUtils.degToRad(60),
  /** 臂头到吊具底面的高度 */
  hang: 1.6,
};

export interface RSModel {
  group: THREE.Group;
  boom: THREE.Group;
  inner: THREE.Mesh;
  cylinder: THREE.Mesh;
  rearPivots: THREE.Group[];
  wheels: THREE.Mesh[];
  spreader: THREE.Group;
  setLock: (s: LockState) => void;
}

export function buildRSModel(): RSModel {
  const group = new THREE.Group();
  const paint = mat(0xe2462c, { rough: 0.55, metal: 0.2 });
  const dark = mat(0x2b2f33, { rough: 0.7, metal: 0.4 });
  group.add(box(RS.front - RS.rear - 0.4, 1.2, 3.4, paint, (RS.front + RS.rear) / 2 - 0.2, 0.55, 0));
  group.add(box(1.9, 2.3, 3.5, dark, RS.rear + 1.0, 0.55, 0));
  group.add(box(1.4, 2.6, 1.3, paint, RS.pivot.x, 1.75, 0));
  const cab = box(2.4, 1.85, 1.9, mat(0x3a3f44, { rough: 0.4 }), -2.4, 1.75, 0);
  group.add(cab);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.2), mat(0x1c2d3a, { rough: 0.15, metal: 0.6 }));
  glass.position.set(-1.19, 2.9, 0);
  glass.rotation.y = Math.PI / 2;
  group.add(glass);

  const tire = mat(0x1a1a1a, { rough: 0.9 });
  const wheels: THREE.Mesh[] = [];
  for (const z of [-1.75, -1.25, 1.25, 1.75]) {
    const w = wheel(0.82, 0.45, tire);
    w.position.set(0, 0.82, z);
    group.add(w);
    wheels.push(w);
  }
  const rearPivots: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Group();
    p.position.set(-RS.wheelbase, 0.7, s * 1.45);
    const w = wheel(0.7, 0.5, tire);
    p.add(w);
    wheels.push(w);
    rearPivots.push(p);
    group.add(p);
  }

  // 臂架：外节固定，内节伸缩
  const boom = new THREE.Group();
  boom.position.set(RS.pivot.x, RS.pivot.y, 0);
  const outer = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.9, 0.9).translate(4.3, 0, 0), paint);
  outer.castShadow = true;
  const inner = new THREE.Mesh(new THREE.BoxGeometry(9, 0.7, 0.7).translate(-4.5, 0, 0), paint);
  inner.castShadow = true;
  boom.add(outer, inner);
  group.add(boom);
  const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1, 10).rotateX(Math.PI / 2), mat(0xb0b6bb, { metal: 0.8, rough: 0.3 }));
  group.add(cylinder);

  const sp = buildSpreader();
  // 旋转器
  sp.group.add(box(0.35, RS.hang - 0.4, 0.35, dark, 0, 0.4, 0));
  group.add(sp.group);
  return { group, boom, inner, cylinder, rearPivots, wheels, spreader: sp.group, setLock: sp.setState };
}
