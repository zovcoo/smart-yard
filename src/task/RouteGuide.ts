import * as THREE from 'three';
import { textTexture } from '../core/util';
import { TRUCK, XZ } from '../world/layout';
import type { StopBox } from './routes';

const SPACING = 4;
const MAX_ARROWS = 400;

function chevron(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.8, 0);
  s.lineTo(-0.4, 0.7);
  s.lineTo(-0.4, 0.35);
  s.lineTo(0.25, 0);
  s.lineTo(-0.4, -0.35);
  s.lineTo(-0.4, -0.7);
  s.closePath();
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** 地面引导：流动箭头、停车框、浮动标记 */
export class RouteGuide {
  readonly group = new THREE.Group();
  private arrows: THREE.InstancedMesh;
  private curve: THREE.CatmullRomCurve3 | null = null;
  private length = 0;
  private samples: XZ[] = [];
  private box = new THREE.Group();
  // 和箭头一样加多边形偏移，否则斜视时会被路面的偏移盖住
  private boxMat = new THREE.MeshBasicMaterial({
    color: 0xffd400, transparent: true, opacity: 0.95, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12,
  });
  private fillMat = new THREE.MeshBasicMaterial({
    color: 0xffd400, transparent: true, opacity: 0.18, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10,
  });
  private edges: THREE.Mesh[] = [];
  private fill: THREE.Mesh;
  private label: THREE.Mesh;
  private marker: THREE.Mesh;
  private m4 = new THREE.Matrix4();
  points: XZ[] = [];
  stop: StopBox | null = null;

  constructor(scene: THREE.Scene) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee, transparent: true, opacity: 0.85, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    });
    this.arrows = new THREE.InstancedMesh(chevron(), mat, MAX_ARROWS);
    this.arrows.count = 0;
    this.arrows.frustumCulled = false;
    this.group.add(this.arrows);

    // 停车框（以箱中心为原点）：画的是集卡外廓在容差内能到达的全部范围，车整体在框内即停好
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.boxMat);
      this.edges.push(p);
      this.box.add(p);
    }
    this.fill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.fillMat);
    this.box.add(this.fill);
    this.label = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: textTexture('停车位', 256, 64, { color: '#ffd400' }), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12,
      }));
    this.label.rotation.y = -Math.PI / 2;
    this.box.add(this.label);
    this.marker = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2, 4), new THREE.MeshBasicMaterial({ color: 0xffd400 }));
    this.marker.rotation.x = Math.PI;
    this.box.add(this.marker);
    this.box.visible = false;
    this.group.add(this.box);
    // 引导物只在主相机可见（图层 1），不进入识别相机画面
    this.group.traverse((o) => o.layers.set(1));
    scene.add(this.group);
  }

  setRoute(points: XZ[] | null, stop: StopBox | null): void {
    this.points = points ?? [];
    this.stop = stop;
    this.samples = [];
    if (points && points.length >= 2) {
      this.curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0.1, z)), false, 'centripetal');
      this.length = this.curve.getLength();
      const n = Math.ceil(this.length / 2);
      for (let i = 0; i <= n; i++) {
        const p = this.curve.getPointAt(i / n);
        this.samples.push([p.x, p.z]);
      }
    } else {
      this.curve = null;
      this.arrows.count = 0;
    }
    this.box.visible = !!stop;
    if (stop) {
      this.box.position.set(stop.x, 0, stop.z);
      this.box.rotation.y = stop.yaw;
      const x0 = TRUCK.rear - TRUCK.containerX - stop.tolBack, x1 = TRUCK.front - TRUCK.containerX + stop.tolFwd;
      const hw = TRUCK.width / 2 + stop.tolLat, len = x1 - x0, cx = (x0 + x1) / 2, k = 0.4;
      const set = (m: THREE.Mesh, x: number, z: number, sx: number, sz: number, y = 0.1): void => {
        m.position.set(x, y, z);
        m.scale.set(sx, 1, sz);
      };
      set(this.edges[0], cx, -hw, len, k);
      set(this.edges[1], cx, hw, len, k);
      set(this.edges[2], x0, 0, k, hw * 2);
      set(this.edges[3], x1, 0, k, hw * 2);
      set(this.fill, cx, 0, len, hw * 2, 0.08);
      this.label.position.set(x1 + 1.4, 0.1, 0);
    }
  }

  setAligned(ok: boolean): void {
    this.boxMat.color.setHex(ok ? 0x22c55e : 0xffd400);
    this.fillMat.color.setHex(ok ? 0x22c55e : 0xffd400);
    this.fillMat.opacity = ok ? 0.32 : 0.18;
  }

  /** 到路线的最近距离 */
  distanceTo(x: number, z: number): number {
    let d = Infinity;
    for (const [px, pz] of this.samples) d = Math.min(d, (px - x) ** 2 + (pz - z) ** 2);
    return Math.sqrt(d);
  }

  update(time: number): void {
    this.marker.position.set(-TRUCK.containerX + 2, 6 + Math.sin(time * 3) * 0.5, 0);
    this.marker.rotation.y = time * 1.5;
    const c = this.curve;
    if (!c) return;
    const phase = (time * 4) % SPACING;
    let i = 0;
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    for (let s = phase; s < this.length - 2 && i < MAX_ARROWS; s += SPACING, i++) {
      const u = s / this.length;
      const p = c.getPointAt(u), t = c.getTangentAt(u);
      q.setFromAxisAngle(up, Math.atan2(-t.z, t.x));
      this.arrows.setMatrixAt(i, this.m4.compose(p, q, one));
    }
    this.arrows.count = i;
    this.arrows.instanceMatrix.needsUpdate = true;
  }
}
