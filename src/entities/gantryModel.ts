import * as THREE from 'three';
import { box, mat, wheel } from '../core/util';
import { GANTRY } from '../world/layout';
import { buildSpreader, LockState } from './Crane';

export interface GantryModel {
  /** 大车（随 gx 沿 X 移动；内部 z 坐标为世界坐标） */
  group: THREE.Group;
  trolley: THREE.Group;
  spreader: THREE.Group;
  ropes: THREE.Mesh[];
  setLock: (s: LockState) => void;
}

/** 轨道式龙门吊：四条门腿、两根主梁、小车、司机室、吊具 */
export function buildGantryModel(): GantryModel {
  const group = new THREE.Group();
  const paint = mat(0x1f6fb2, { rough: 0.5, metal: 0.3 });
  const dark = mat(0x2b2f33, { rough: 0.7, metal: 0.4 });
  const { railZN, railZS, beamH, legHalfX } = GANTRY;
  const span = railZS - railZN, midZ = (railZN + railZS) / 2;
  for (const z of [railZN, railZS]) {
    for (const sx of [-1, 1]) {
      const leg = box(1.0, beamH, 1.2, paint, sx * legHalfX, 0, z);
      group.add(leg);
    }
    // 下横梁与行走台车
    group.add(box(legHalfX * 2 + 2.5, 1.0, 1.4, paint, 0, 0.9, z));
    for (const sx of [-1, 1]) {
      group.add(box(2.6, 0.7, 1.0, dark, sx * legHalfX, 0.25, z));
      for (const wx of [-0.8, 0.8]) {
        const w = wheel(0.4, 0.3, dark);
        w.position.set(sx * legHalfX + wx, 0.4, z);
        group.add(w);
      }
    }
    // 顶部端梁
    group.add(box(legHalfX * 2 + 1.2, 1.6, 1.6, paint, 0, beamH - 0.3, z));
  }
  // 两根主梁沿 Z 跨越
  for (const sx of [-1, 1]) group.add(box(1.0, 1.8, span + 3, paint, sx * 2.2, beamH, midZ));
  // 起升小车与司机室
  const trolley = new THREE.Group();
  trolley.add(box(6.2, 1.8, 4.2, mat(0xe8e8e8, { rough: 0.5 }), 0, beamH + 1.8, 0));
  trolley.add(box(2.0, 2.2, 2.2, mat(0x3a3f44, { rough: 0.4 }), 3.6, beamH - 2.6, 1.2));
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.4), mat(0x1c2d3a, { rough: 0.15, metal: 0.6 }));
  glass.position.set(3.6, beamH - 1.4, 2.31);
  trolley.add(glass);
  trolley.add(box(0.3, 2.6, 0.3, dark, 3.6, beamH - 0.4, 1.2));
  group.add(trolley);
  // 钢丝绳（单位长度，按起升高度缩放）
  const ropeMat = mat(0x222222, { metal: 0.6 });
  const ropes: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 6).translate(0, -0.5, 0), ropeMat);
    r.position.set(sx * 1.6, beamH + 0.9, sz * 0.8);
    trolley.add(r);
    ropes.push(r);
  }
  const sp = buildSpreader();
  sp.group.add(box(3.6, 0.5, 2.0, dark, 0, 0.4, 0));
  group.add(sp.group);
  return { group, trolley, spreader: sp.group, ropes, setLock: sp.setState };
}
