import * as THREE from 'three';
import { ColliderWorld, OBB2, rectObb } from '../core/collision';
import { box, damp, laneToWorld, mat, textTexture, worldToLane } from '../core/util';
import { GATE, LANE, LANES, LaneDef } from './layout';

export type GateCamKey = 'front' | 'top' | 'side' | 'tail';

export interface GateCamMount {
  key: GateCamKey;
  name: string;
  /** 外壳位置 */
  pos: THREE.Vector3;
  /** 成像位置：外壳前方 0.4 m，避免镜头外壳挡住画面 */
  eye: THREE.Vector3;
  lookAt: THREE.Vector3;
  up: THREE.Vector3;
  fov: number;
}

const CAM_NAMES: Record<GateCamKey, string> = { front: '箱首', top: '箱顶', side: '箱侧', tail: '箱尾' };

/** 道闸：杆绕车道方向的轴抬起 */
class Barrier {
  readonly group = new THREE.Group();
  private arm = new THREE.Group();
  private angle = 0;
  target = 0;

  constructor(private lane: GateLane, private colliders: ColliderWorld, private id: string) {
    const [x, z] = lane.uv(LANE.barrierU, -GATE.islandHalf - 0.35);
    this.group.position.set(x, 0, z);
    this.group.rotation.y = lane.def.yaw;
    this.group.add(box(0.4, 1.1, 0.4, mat(0xe8e8e8), 0, 0, 0));
    this.arm.position.set(0, 1.0, 0);
    const seg = 4.4 / 8;
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, seg), mat(i % 2 ? 0xd62828 : 0xffffff));
      m.position.z = 0.1 + seg * (i + 0.5);
      m.castShadow = true;
      this.arm.add(m);
    }
    this.group.add(this.arm);
    colliders.set(id, this.obb());
  }

  private obb(): OBB2 {
    const [x, z] = this.lane.uv(LANE.barrierU, 0);
    return { cx: x, cz: z, hx: 0.25, hz: GATE.laneWidth / 2, yaw: this.lane.def.yaw };
  }

  get isOpen(): boolean { return this.angle > 1.3; }
  get isClosed(): boolean { return this.angle < 0.05; }

  update(dt: number): void {
    this.angle += (this.target - this.angle) * damp(3, dt);
    this.arm.rotation.x = -this.angle;
    this.colliders.setEnabled(this.id, this.angle < 1.2);
  }
}

export class GateLane {
  readonly barrier: Barrier;
  readonly cams: GateCamMount[];
  readonly display = new THREE.Group();

  constructor(readonly def: LaneDef, scene: THREE.Scene, colliders: ColliderWorld) {
    this.barrier = new Barrier(this, colliders, `barrier-${def.id}`);
    scene.add(this.barrier.group);
    const left = new THREE.Vector3(-Math.sin(def.yaw), 0, -Math.cos(def.yaw));
    const Y = new THREE.Vector3(0, 1, 0);
    this.cams = [
      this.mount('front', LANE.camFront.u, 0, LANE.camFront.h, [LANE.camFront.look[0], 0, LANE.camFront.look[1]], Y, LANE.camFront.fov),
      this.mount('top', LANE.camTop.u, 0, LANE.camTop.h, [LANE.camTop.u, 0, 0], left, 70),
      this.mount('side', LANE.camSide.u, LANE.camSide.v, LANE.camSide.h, [LANE.camSide.u, 0, LANE.camSide.h], Y, LANE.camSide.fov),
      this.mount('tail', LANE.camTail.u, 0, LANE.camTail.h, [15, 0, 2.6], Y, 45),
    ];
    for (const c of this.cams) scene.add(this.cameraHousing(c));
    // 侧相机立杆
    const [px, pz] = this.uv(LANE.camSide.u, LANE.camSide.v + 0.3);
    scene.add(box(0.15, LANE.camSide.h + 0.2, 0.15, mat(0x9aa0a6, { metal: 0.6 }), px, 0, pz));
    // 显示屏立柱与锚点
    const [dx, dz] = this.uv(LANE.display.u, LANE.display.v);
    scene.add(box(0.18, LANE.display.h - 0.6, 0.18, mat(0x9aa0a6, { metal: 0.6 }), dx, 0, dz));
    this.display.position.set(dx, LANE.display.h, dz);
    // 屏幕法线朝来车方向并向车道偏 0.45 rad
    this.display.rotation.y = def.yaw - Math.PI / 2 + 0.45;
    scene.add(this.display);
  }

  /** 车道局部 (u, v) → 世界 XZ */
  uv(u: number, v: number): [number, number] {
    return laneToWorld(this.def.origin, this.def.yaw, u, v);
  }

  toLane(x: number, z: number): [number, number] {
    return worldToLane(this.def.origin, this.def.yaw, x, z);
  }

  private mount(key: GateCamKey, u: number, v: number, h: number, look: [number, number, number], up: THREE.Vector3, fov: number): GateCamMount {
    const [x, z] = this.uv(u, v);
    const [lx, lz] = this.uv(look[0], look[1]);
    const prefix = this.def.id === 'in' ? '进口' : '出口';
    const pos = new THREE.Vector3(x, h, z), lookAt = new THREE.Vector3(lx, look[2], lz);
    const eye = pos.clone().addScaledVector(lookAt.clone().sub(pos).normalize(), 0.4);
    return { key, name: `${prefix}-${CAM_NAMES[key]}`, pos, eye, lookAt, up, fov };
  }

  private cameraHousing(c: GateCamMount): THREE.Object3D {
    const g = new THREE.Group();
    g.position.copy(c.pos);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.5), mat(0xf0f0f0, { rough: 0.4 }));
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 12), mat(0x111111, { rough: 0.2 }));
    lens.rotation.x = Math.PI / 2;
    lens.position.z = -0.27;
    g.add(body, lens);
    g.up.copy(c.up);
    g.lookAt(c.lookAt);
    // Object3D.lookAt 让 +Z 指向目标，这里把镜头翻到 -Z 一侧：相机以 -Z 为前方
    g.rotateY(Math.PI);
    if (c.key !== 'side') {
      const rod = box(0.06, GATE.canopy.h - c.pos.y, 0.06, mat(0x9aa0a6, { metal: 0.6 }), c.pos.x, c.pos.y, c.pos.z);
      const wrap = new THREE.Group();
      wrap.add(g, rod);
      return wrap;
    }
    return g;
  }
}

export class Gate {
  readonly lanes: GateLane[];

  constructor(scene: THREE.Scene, colliders: ColliderWorld) {
    this.buildStructure(scene, colliders);
    this.lanes = LANES.map((d) => new GateLane(d, scene, colliders));
  }

  lane(id: 'in' | 'out'): GateLane {
    return this.lanes.find((l) => l.def.id === id)!;
  }

  update(dt: number): void {
    for (const l of this.lanes) l.barrier.update(dt);
  }

  private buildStructure(scene: THREE.Scene, colliders: ColliderWorld): void {
    const { canopy, islandHalf, curbZ } = GATE;
    const island = box(46, 0.25, islandHalf * 2, mat(0xd8c25a), 20, 0, 0);
    scene.add(island);
    colliders.set('gate-island', rectObb(-3, -islandHalf, 43, islandHalf));
    for (const s of [-1, 1]) {
      scene.add(box(44, 0.22, 0.5, mat(0xcfcfcf), 20, 0, s * curbZ));
      colliders.set(`gate-curb-${s}`, rectObb(-2, s * curbZ - 0.25, 42, s * curbZ + 0.25));
    }
    // 罩棚：立柱、梁、半透明顶板
    const steel = mat(0x7d8790, { metal: 0.6, rough: 0.4 });
    const colX = [canopy.x0 + 1, 20, canopy.x1 - 1];
    const colZ = [canopy.z0 + 0.4, 0, canopy.z1 - 0.4];
    for (const x of colX) for (const z of colZ) {
      scene.add(box(0.5, canopy.h, 0.5, steel, x, 0, z));
      colliders.set(`canopy-col-${x}-${z}`, rectObb(x - 0.3, z - 0.3, x + 0.3, z + 0.3));
    }
    const len = canopy.x1 - canopy.x0, wid = canopy.z1 - canopy.z0;
    for (const z of colZ) scene.add(box(len, 0.6, 0.4, steel, 20, canopy.h - 0.3, z));
    for (const x of [canopy.x0, 4, 8, 20, 32, 36, canopy.x1]) scene.add(box(0.3, 0.5, wid, steel, x, canopy.h - 0.5, 0));
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, wid),
      new THREE.MeshStandardMaterial({ color: 0xbfd6e6, transparent: true, opacity: 0.35, roughness: 0.3 }));
    roof.position.set(20, canopy.h + 0.05, 0);
    scene.add(roof);
    for (const [x, rot, text] of [[canopy.x0 - 0.2, -Math.PI / 2, '智能闸口 · 进场'], [canopy.x1 + 0.2, Math.PI / 2, '智能闸口 · 出场']] as const) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.6),
        new THREE.MeshBasicMaterial({ map: textTexture(text, 768, 100, { bg: '#0d3b66' }) }));
      sign.position.set(x, canopy.h - 1.3, 0);
      sign.rotation.y = rot;
      scene.add(sign);
    }
  }
}
