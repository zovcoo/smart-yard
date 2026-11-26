import * as THREE from 'three';
import { ColliderWorld, rectObb } from '../core/collision';
import { box, mat, textTexture } from '../core/util';
import { Rng, randRange } from '../data/rng';
import { BUILDINGS, GATE, ROADS, WORLD, YARD } from './layout';

function flat(x0: number, z0: number, x1: number, z1: number, y: number, material: THREE.Material): THREE.Mesh {
  const g = new THREE.PlaneGeometry(Math.abs(x1 - x0), Math.abs(z1 - z0));
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, material);
  m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  m.receiveShadow = true;
  return m;
}

function overlayMat(color: number, layer: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer * 2,
  });
}

/** 虚线/实线标线：沿 X 或 Z 方向 */
function lines(scene: THREE.Scene, segs: { x0: number; z0: number; x1: number; z1: number; dash?: boolean; color: number }[]): void {
  const byColor = new Map<number, THREE.Matrix4[]>();
  const m4 = new THREE.Matrix4();
  for (const s of segs) {
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
    const dx = (s.x1 - s.x0) / len, dz = (s.z1 - s.z0) / len;
    const yaw = Math.atan2(-dz, dx);
    const step = s.dash ? 9 : len;
    const dashLen = s.dash ? 3 : len;
    for (let d = 0; d + dashLen <= len + 0.01; d += step) {
      const c = d + dashLen / 2;
      m4.compose(
        new THREE.Vector3(s.x0 + dx * c, 0.06, s.z0 + dz * c),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
        new THREE.Vector3(dashLen, 1, 0.15),
      );
      (byColor.get(s.color) ?? byColor.set(s.color, []).get(s.color)!).push(m4.clone());
    }
  }
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  for (const [color, mats] of byColor) {
    const im = new THREE.InstancedMesh(g, overlayMat(color, 3), mats.length);
    mats.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.receiveShadow = true;
    scene.add(im);
  }
}

function fenceTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#c8ccd0';
  g.lineWidth = 3;
  for (let i = -64; i < 128; i += 16) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.stroke();
    g.beginPath(); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function fences(scene: THREE.Scene, colliders: ColliderWorld): void {
  const tex = fenceTexture();
  const segs: [number, number, number, number][] = [
    [YARD.x0, YARD.z0, YARD.x0, -GATE.curbZ - 1.5],
    [YARD.x0, GATE.curbZ + 1.5, YARD.x0, YARD.z1],
    [YARD.x0, YARD.z1, YARD.x1, YARD.z1],
    [YARD.x1, YARD.z0, YARD.x1, YARD.z1],
    [YARD.x0, YARD.z0, YARD.x1, YARD.z0],
  ];
  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6);
  postGeo.translate(0, 1.2, 0);
  const posts: THREE.Vector3[] = [];
  segs.forEach(([x0, z0, x1, z1], i) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const t = tex.clone();
    t.repeat.set(len / 1.2, 2);
    t.needsUpdate = true;
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(len, 2.4),
      new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.2, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 }),
    );
    panel.position.set((x0 + x1) / 2, 1.2, (z0 + z1) / 2);
    if (!alongX) panel.rotation.y = Math.PI / 2;
    scene.add(panel);
    for (let d = 0; d <= len; d += 3) {
      posts.push(new THREE.Vector3(x0 + ((x1 - x0) * d) / len, 0, z0 + ((z1 - z0) * d) / len));
    }
    const pad = 0.2;
    colliders.set(`fence-${i}`, rectObb(Math.min(x0, x1) - pad, Math.min(z0, z1) - pad, Math.max(x0, x1) + pad, Math.max(z0, z1) + pad));
  });
  const im = new THREE.InstancedMesh(postGeo, mat(0x8a9096, { metal: 0.5, rough: 0.5 }), posts.length);
  posts.forEach((p, i) => im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, 0, p.z)));
  scene.add(im);
}

function buildings(scene: THREE.Scene, colliders: ColliderWorld): void {
  const colors = [0xd9d4c7, 0xc4ccd4, 0xe0d8c8, 0xb8c2c8];
  BUILDINGS.forEach(([x0, z0, x1, z1, h, name], i) => {
    const w = x1 - x0, d = z1 - z0;
    const b = box(w, h, d, mat(colors[i % colors.length], { rough: 0.9 }), (x0 + x1) / 2, 0, (z0 + z1) / 2);
    scene.add(b);
    scene.add(box(w + 0.4, 0.6, d + 0.4, mat(0x6b7480), (x0 + x1) / 2, h, (z0 + z1) / 2));
    // 窗带
    for (let y = 2.5; y < h - 1.5; y += 3.2) {
      scene.add(box(w + 0.05, 1.2, d + 0.05, mat(0x3d5a73, { rough: 0.3, metal: 0.3 }), (x0 + x1) / 2, y, (z0 + z1) / 2));
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.6, 14), 2.2),
      new THREE.MeshBasicMaterial({ map: textTexture(name, 512, 80, { bg: '#1f4e79' }) }));
    sign.position.set((x0 + x1) / 2, h - 1.4, z1 + 0.06);
    scene.add(sign);
    colliders.set(`bld-${i}`, rectObb(x0, z0, x1, z1));
  });
}

function inRects(x: number, z: number, pad: number): boolean {
  const rects: [number, number, number, number][] = [...ROADS, ...BUILDINGS.map((b) => [b[0], b[1], b[2], b[3]] as [number, number, number, number]),
    [YARD.x0, YARD.z0, YARD.x1, YARD.z1]];
  return rects.some(([x0, z0, x1, z1]) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad);
}

function trees(scene: THREE.Scene, colliders: ColliderWorld, rng: Rng): void {
  const spots: THREE.Vector3[] = [];
  for (let i = 0; spots.length < 160 && i < 4000; i++) {
    const x = randRange(rng, WORLD.x0 + 5, WORLD.x1 - 5), z = randRange(rng, WORLD.z0 + 5, WORLD.z1 - 5);
    if (inRects(x, z, 5)) continue;
    spots.push(new THREE.Vector3(x, 0, z));
  }
  const crown = new THREE.ConeGeometry(2.2, 6, 8);
  crown.translate(0, 5, 0);
  const trunk = new THREE.CylinderGeometry(0.25, 0.3, 2, 6);
  trunk.translate(0, 1, 0);
  const ic = new THREE.InstancedMesh(crown, mat(0x3f6b3a), spots.length);
  const it = new THREE.InstancedMesh(trunk, mat(0x6b4a2f), spots.length);
  spots.forEach((p, i) => {
    const s = randRange(rng, 0.8, 1.3);
    const m4 = new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(s, s, s));
    ic.setMatrixAt(i, m4);
    it.setMatrixAt(i, m4);
    colliders.set(`tree-${i}`, { cx: p.x, cz: p.z, hx: 0.5, hz: 0.5, yaw: 0 });
  });
  ic.castShadow = true;
  scene.add(ic, it);
}

export function buildGround(scene: THREE.Scene, colliders: ColliderWorld, rng: Rng): void {
  scene.add(flat(WORLD.x0 - 300, WORLD.z0 - 300, WORLD.x1 + 300, WORLD.z1 + 300, 0, mat(0x7d8c5c, { rough: 1 })));
  scene.add(flat(YARD.x0, YARD.z0, YARD.x1, YARD.z1, 0.02, overlayMat(0xb3b0a7, 1)));
  const asphalt = overlayMat(0x55585d, 2);
  for (const [x0, z0, x1, z1] of ROADS) scene.add(flat(x0, z0, x1, z1, 0.04, asphalt));

  const W = 0xf2f2f2, Y = 0xf2c230;
  lines(scene, [
    { x0: -60, z0: -210, x1: -60, z1: 210, dash: true, color: Y },
    { x0: -54, z0: 60, x1: 300, z1: 60, dash: true, color: Y },
    { x0: 42, z0: 0, x1: 324, z1: 0, dash: true, color: Y },
    { x0: 40, z0: -6.8, x1: 324, z1: -6.8, color: W },
    { x0: 40, z0: 6.8, x1: 336, z1: 6.8, color: W },
    { x0: 81, z0: -30.2, x1: 184, z1: -30.2, color: W },
    { x0: 196, z0: -30.2, x1: 324, z1: -30.2, color: W },
    { x0: 69, z0: -41.8, x1: 336, z1: -41.8, color: W },
  ]);

  // 世界边界
  const t = 5;
  colliders.set('bound-w', rectObb(WORLD.x0 - t, WORLD.z0 - t, WORLD.x0, WORLD.z1 + t));
  colliders.set('bound-e', rectObb(WORLD.x1, WORLD.z0 - t, WORLD.x1 + t, WORLD.z1 + t));
  colliders.set('bound-n', rectObb(WORLD.x0 - t, WORLD.z0 - t, WORLD.x1 + t, WORLD.z0));
  colliders.set('bound-s', rectObb(WORLD.x0 - t, WORLD.z1, WORLD.x1 + t, WORLD.z1 + t));

  fences(scene, colliders);
  buildings(scene, colliders);
  trees(scene, colliders, rng);
}
