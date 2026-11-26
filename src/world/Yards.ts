import * as THREE from 'three';
import { ColliderWorld } from '../core/collision';
import { makeContainerSpec } from '../data/generators';
import { Rng, randInt } from '../data/rng';
import { Container } from '../entities/Container';
import { CONTAINER, STACK_A, STACK_B } from './layout';
import { LandingSurface, Stacks } from './Stacks';
import type { Train } from './Rail';

/** 地面箱位白线 */
function slotMarks(scene: THREE.Scene, slots: LandingSurface[]): void {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  const im = new THREE.InstancedMesh(g, m, slots.length * 4);
  const q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  let i = 0;
  for (const slot of slots) {
    const p = slot.pose();
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
    const hl = CONTAINER.L / 2 + 0.25, hw = CONTAINER.W / 2 + 0.2;
    for (const [fx, fz, sx, sz] of [[0, -hw, hl * 2, 0.12], [0, hw, hl * 2, 0.12], [-hl, 0, 0.12, hw * 2], [hl, 0, 0.12, hw * 2]]) {
      v.set(fx, 0.06, fz).applyQuaternion(q).add(new THREE.Vector3(p.x, 0, p.z));
      s.set(sx, 1, sz);
      im.setMatrixAt(i++, new THREE.Matrix4().compose(v, q, s));
    }
  }
  scene.add(im);
}

function surface(scene: THREE.Scene, stacks: Stacks, id: string, label: string, zone: 'A' | 'B', max: number, x: number, z: number, yaw: number): LandingSurface {
  const s = new LandingSurface(id, 'stack', label, zone, max);
  s.anchor.position.set(x, 0, z);
  s.anchor.rotation.y = yaw;
  scene.add(s.anchor);
  return stacks.add(s);
}

export interface Yards { A: LandingSurface[]; B: LandingSurface[]; containers: Container[] }

/** A/B 堆场箱位与预置箱，列车预装箱 */
export function buildYards(scene: THREE.Scene, stacks: Stacks, colliders: ColliderWorld, train: Train, rng: Rng): Yards {
  const containers: Container[] = [];
  const spawn = (s: LandingSurface): void => {
    const c = new Container(makeContainerSpec(rng));
    s.push(c);
    containers.push(c);
  };
  const A = STACK_A.rows.map((x, i) => surface(scene, stacks, `A-${i + 1}`, `A-${i + 1}`, 'A', STACK_A.maxTier, x, STACK_A.z, STACK_A.yaw));
  [1, 2, 3, 2].forEach((n, i) => { for (let k = 0; k < n; k++) spawn(A[i]); });

  const B: LandingSurface[] = [];
  STACK_B.bays.forEach((x, bi) => STACK_B.rows.forEach((z, ri) => {
    const label = `B-${String(bi + 1).padStart(2, '0')}-${ri + 1}`;
    const s = surface(scene, stacks, label, label, 'B', STACK_B.maxTier, x, z, STACK_B.yaw);
    B.push(s);
    const n = rng() < 0.75 ? randInt(rng, 1, 3) : 0;
    for (let k = 0; k < n; k++) spawn(s);
  }));

  // 列车：约三分之二的平车装箱，保证两个作业区都有空车位和重车位
  train.surfaces.forEach((s, i) => {
    if (i % 3 !== 1 || s.zone === 'NONE') spawn(s);
  });

  slotMarks(scene, [...A, ...B]);
  stacks.syncColliders(colliders);
  return { A, B, containers };
}
