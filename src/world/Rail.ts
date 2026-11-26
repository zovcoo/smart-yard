import * as THREE from 'three';
import { ColliderWorld } from '../core/collision';
import { box, mat } from '../core/util';
import { makeWagonNo } from '../data/generators';
import { Rng } from '../data/rng';
import { Wagon, buildLocomotive } from '../entities/Wagon';
import { GANTRY, RAIL, RS_ZONE } from './layout';
import { LandingSurface, Stacks } from './Stacks';

function track(scene: THREE.Scene, z: number, x0: number, x1: number, gauge: number, sleepers: boolean): void {
  const len = x1 - x0, cx = (x0 + x1) / 2;
  if (sleepers) {
    scene.add(box(len, 0.25, 3.2, mat(0x7b746a, { rough: 1 }), cx, 0, z));
    const n = Math.floor(len / 0.65);
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.16, 2.5), mat(0x5b4a3a), n);
    for (let i = 0; i < n; i++) im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x0 + i * 0.65 + 0.3, 0.3, z));
    im.receiveShadow = true;
    scene.add(im);
  }
  const railMat = mat(0x8f969c, { metal: 0.8, rough: 0.35 });
  const y = sleepers ? 0.38 : 0.02;
  for (const s of [-1, 1]) scene.add(box(len, 0.15, 0.08, railMat, cx, y, z + (s * gauge) / 2));
}

export interface Train { wagons: Wagon[]; surfaces: LandingSurface[] }

/** 铁路线、列车，以及龙门吊大车轨道 */
export function buildRail(scene: THREE.Scene, colliders: ColliderWorld, stacks: Stacks, rng: Rng): Train {
  track(scene, RAIL.z, RAIL.x0, RAIL.x1, RAIL.gauge, true);
  for (const z of [GANTRY.railZN, GANTRY.railZS]) track(scene, z, GANTRY.xMin - 14, GANTRY.xMax + 14, 0.8, false);

  const wagons: Wagon[] = [];
  const surfaces: LandingSurface[] = [];
  for (let i = 0; i < RAIL.wagonCount; i++) {
    const w = new Wagon(makeWagonNo(rng));
    const cx = RAIL.wagonX0 + RAIL.wagonLen * (i + 0.5);
    w.group.position.set(cx, 0.38, RAIL.z);
    scene.add(w.group);
    wagons.push(w);
    const zone = cx >= RS_ZONE.aisle.x0 && cx <= RS_ZONE.aisle.x1 ? 'RS' : cx >= GANTRY.xMin && cx <= GANTRY.xMax ? 'GANTRY' : 'NONE';
    const s = new LandingSurface(`wagon-${i + 1}`, 'wagon', `${i + 1} 号车位 ${w.no}`, zone, 1);
    s.wagonNo = w.no;
    w.deck.add(s.anchor);
    stacks.add(s);
    surfaces.push(s);
    colliders.set(`wagon-${i + 1}`, { cx, cz: RAIL.z, hx: RAIL.wagonLen / 2, hz: RAIL.wagonWidth / 2 + 0.1, yaw: 0 });
  }
  const loco = buildLocomotive();
  const lx = RAIL.locoX0 + RAIL.locoLen / 2;
  loco.position.set(lx, 0.38, RAIL.z);
  scene.add(loco);
  colliders.set('loco', { cx: lx, cz: RAIL.z, hx: RAIL.locoLen / 2, hz: 1.7, yaw: 0 });
  stacks.obstacles.push({
    obb: () => ({ cx: lx, cz: RAIL.z, hx: RAIL.locoLen / 2, hz: 1.6, yaw: 0 }),
    top: () => 5,
  });
  // 轨道两端车挡
  colliders.set('rail-bed', { cx: (RAIL.x0 + RAIL.x1) / 2, cz: RAIL.z, hx: (RAIL.x1 - RAIL.x0) / 2, hz: 1.6, yaw: 0 }, true);
  return { wagons, surfaces };
}
