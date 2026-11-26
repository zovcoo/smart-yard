import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ContainerSpec, DAMAGE_NAMES, DamageFace, damageLocation } from '../data/generators';
import { CONTAINER } from '../world/layout';
import { RecognitionTarget, nextTargetId, rectCorners, targets } from '../vision/targets';
import { ATLAS, DAMAGE_SLOTS, REGION, bodyTexture, damageTexture, markingTexture } from './containerTextures';

const { L, W } = CONTAINER;
const EPS = 0.014;

interface FaceFrame { right: THREE.Vector3; up: THREE.Vector3; normal: THREE.Vector3 }

const FACES: Record<DamageFace, FaceFrame> = {
  right: { right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), normal: new THREE.Vector3(0, 0, 1) },
  left: { right: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0), normal: new THREE.Vector3(0, 0, -1) },
  front: { right: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0), normal: new THREE.Vector3(1, 0, 0) },
  rear: { right: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), normal: new THREE.Vector3(-1, 0, 0) },
  roof: { right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, -1), normal: new THREE.Vector3(0, 1, 0) },
};

/** 面内归一化坐标 (u 从观察者左到右, v 从下到上) → 箱体局部坐标，以及面尺寸 */
function facePoint(face: DamageFace, u: number, v: number, H: number): [THREE.Vector3, number, number] {
  switch (face) {
    case 'right': return [new THREE.Vector3(-L / 2 + u * L, v * H, W / 2 + EPS), L, H];
    case 'left': return [new THREE.Vector3(L / 2 - u * L, v * H, -W / 2 - EPS), L, H];
    case 'front': return [new THREE.Vector3(L / 2 + EPS, v * H, W / 2 - u * W), W, H];
    case 'rear': return [new THREE.Vector3(-L / 2 - EPS, v * H, -W / 2 + u * W), W, H];
    case 'roof': return [new THREE.Vector3(-L / 2 + u * L, H + EPS, W / 2 - v * W), L, W];
  }
}

function planeAt(c: THREE.Vector3, f: FaceFrame, w: number, h: number, uv?: [number, number, number, number]): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  if (uv) {
    const a = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) a.setXY(i, uv[0] + a.getX(i) * (uv[2] - uv[0]), uv[1] + a.getY(i) * (uv[3] - uv[1]));
  }
  g.applyMatrix4(new THREE.Matrix4().makeBasis(f.right, f.up, f.normal).setPosition(c));
  return g;
}

function remapBoxUV(g: THREE.BoxGeometry): void {
  // BoxGeometry 面顺序：+x, -x, +y, -y, +z, -z
  const order = [REGION.front, REGION.door, REGION.roof, REGION.bottom, REGION.side, REGION.side];
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  order.forEach(([x0, y0, x1, y1], face) => {
    for (let i = face * 4; i < face * 4 + 4; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      uv.setXY(i, (x0 + u * (x1 - x0)) / ATLAS.w, 1 - (y1 - v * (y1 - y0)) / ATLAS.h);
    }
  });
}

const bodyMats = new Map<string, THREE.MeshStandardMaterial>();
let damageMat: THREE.MeshStandardMaterial | null = null;

export class Container {
  readonly group = new THREE.Group();
  readonly targets: RecognitionTarget[] = [];
  private outline: THREE.LineSegments;

  constructor(readonly spec: ContainerSpec) {
    const H = spec.height;
    const geo = new THREE.BoxGeometry(L, H, W);
    geo.translate(0, H / 2, 0);
    remapBoxUV(geo);
    let bm = bodyMats.get(spec.color);
    if (!bm) {
      bm = new THREE.MeshStandardMaterial({ map: bodyTexture(spec.color), roughness: 0.75, metalness: 0.15 });
      bodyMats.set(spec.color, bm);
    }
    const body = new THREE.Mesh(geo, bm);
    body.castShadow = body.receiveShadow = true;
    body.userData.occluder = true;
    this.group.add(body);

    // 箱号标记：两侧、两端、箱顶两处
    const dark = new THREE.Color(spec.color).getHSL({ h: 0, s: 0, l: 0 }).l < 0.55;
    const marks: { face: DamageFace; c: THREE.Vector3; w: number; h: number; ch: number }[] = [
      { face: 'right', c: new THREE.Vector3(-L / 2 + 1.1, H - 0.45, W / 2 + EPS), w: 1.3, h: 0.5, ch: 0.17 },
      { face: 'left', c: new THREE.Vector3(-L / 2 + 1.1, H - 0.45, -W / 2 - EPS), w: 1.3, h: 0.5, ch: 0.17 },
      { face: 'front', c: new THREE.Vector3(L / 2 + EPS, H - 0.45, 0), w: 1.3, h: 0.5, ch: 0.17 },
      { face: 'rear', c: new THREE.Vector3(-L / 2 - EPS, H - 0.45, 0.45), w: 1.3, h: 0.5, ch: 0.17 },
      { face: 'roof', c: new THREE.Vector3(2.6, H + EPS, 0.6), w: 1.6, h: 0.62, ch: 0.21 },
      { face: 'roof', c: new THREE.Vector3(-2.6, H + EPS, 0.6), w: 1.6, h: 0.62, ch: 0.21 },
    ];
    const markGeo = mergeGeometries(marks.map((m) => planeAt(m.c, FACES[m.face], m.w, m.h)));
    const markMesh = new THREE.Mesh(markGeo, new THREE.MeshStandardMaterial({
      map: markingTexture(spec.no, spec.sizeType, dark), transparent: true, roughness: 0.8,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.group.add(markMesh);
    for (const m of marks) {
      const f = FACES[m.face];
      this.addTarget({
        kind: 'container', text: spec.no, corners: rectCorners(m.c, f.right, f.up, m.w / 2, m.h / 2),
        normal: f.normal.clone(), charHeight: m.ch, face: m.face,
      });
    }

    if (spec.damages.length) {
      const geos = spec.damages.map((d) => {
        const [c, fw, fh] = facePoint(d.face, d.u, d.v, H);
        const s = Math.min(d.size, fw * 0.8, fh * 0.8);
        const slot = DAMAGE_SLOTS[d.type];
        const f = FACES[d.face];
        this.addTarget({
          kind: 'damage', text: `${damageLocation(d)} ${DAMAGE_NAMES[d.type]}`,
          corners: rectCorners(c, f.right, f.up, s / 2, s / 2), normal: f.normal.clone(),
          charHeight: s * 0.5, face: d.face, damage: d,
        });
        return planeAt(c.clone().addScaledVector(f.normal, 0.004), f, s, s, [slot / 5, 0, (slot + 1) / 5, 1]);
      });
      damageMat ??= new THREE.MeshStandardMaterial({
        map: damageTexture(), transparent: true, depthWrite: false, roughness: 0.9,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      });
      this.group.add(new THREE.Mesh(mergeGeometries(geos), damageMat));
    }

    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(L + 0.12, H + 0.12, W + 0.12));
    edges.translate(0, H / 2, 0);
    this.outline = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffd400, transparent: true }));
    this.outline.visible = false;
    this.outline.layers.set(1);
    this.group.add(this.outline);
  }

  get no(): string { return this.spec.no; }
  get height(): number { return this.spec.height; }

  private addTarget(t: Omit<RecognitionTarget, 'id' | 'owner' | 'ownerId'>): void {
    const full: RecognitionTarget = { ...t, id: nextTargetId('ctn'), owner: this.group, ownerId: this.spec.no };
    this.targets.push(full);
    targets.add(full);
  }

  setHighlight(on: boolean, color = 0xffd400): void {
    this.outline.visible = on;
    (this.outline.material as THREE.LineBasicMaterial).color.setHex(color);
  }

  pulse(time: number): void {
    if (this.outline.visible) (this.outline.material as THREE.LineBasicMaterial).opacity = 0.55 + 0.45 * Math.sin(time * 6);
  }
}
