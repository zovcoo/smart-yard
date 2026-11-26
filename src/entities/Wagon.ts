import * as THREE from 'three';
import { box, mat, textTexture, wheel } from '../core/util';
import { RAIL } from '../world/layout';
import { RecognitionTarget, nextTargetId, rectCorners, targets } from '../vision/targets';

/** 集装箱平车（X70 类），原点在车体中心地面，+X 沿轨道 */
export class Wagon {
  readonly group = new THREE.Group();
  /** 箱子放置点（车面中心） */
  readonly deck = new THREE.Group();
  readonly target: RecognitionTarget[] = [];

  constructor(readonly no: string) {
    const len = RAIL.wagonLen - 1.2, wid = RAIL.wagonWidth;
    const body = mat(0x33302d, { rough: 0.7, metal: 0.3 });
    const g = this.group;
    const sill = box(len, 0.45, wid, body, 0, 0.75, 0);
    sill.userData.occluder = true;
    g.add(sill);
    g.add(box(len - 0.4, 0.06, wid - 0.2, mat(0x4a4642), 0, RAIL.deckH - 0.06, 0));
    for (const s of [-1, 1]) {
      // 转向架
      const bx = s * 4.8;
      g.add(box(2.6, 0.35, 2.2, mat(0x1e1e1e), bx, 0.35, 0));
      for (const ax of [-0.9, 0.9]) for (const side of [-1, 1]) {
        const w = wheel(0.42, 0.12, mat(0x2a2a2a, { metal: 0.7 }));
        w.position.set(bx + ax, 0.42, side * (RAIL.gauge / 2));
        g.add(w);
      }
      // 车钩
      g.add(box(0.6, 0.2, 0.25, mat(0x222222), s * (len / 2 + 0.3), 0.75, 0));
    }
    // 锁座
    for (const x of [-6, 6]) for (const z of [-1.1, 1.1]) g.add(box(0.2, 0.1, 0.2, mat(0xf2c230), x, RAIL.deckH, z));
    // 车号（两侧中部）
    const tex = textTexture(no, 360, 70, { color: '#f4f4f4', size: 46, font: 'Arial, Helvetica, sans-serif' });
    const numMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
    for (const s of [-1, 1]) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.35), numMat);
      const z = s * (wid / 2 + 0.012);
      plate.position.set(0, 0.75, z);
      if (s < 0) plate.rotation.y = Math.PI;
      g.add(plate);
      const normal = new THREE.Vector3(0, 0, s);
      const right = new THREE.Vector3(s, 0, 0);
      const t: RecognitionTarget = {
        id: nextTargetId('wagon'), kind: 'wagon', text: no, owner: g, ownerId: no,
        corners: rectCorners(new THREE.Vector3(0, 0.75, z), right, new THREE.Vector3(0, 1, 0), 0.9, 0.175),
        normal, charHeight: 0.22,
      };
      this.target.push(t);
      targets.add(t);
    }
    this.deck.position.set(0, RAIL.deckH, 0);
    g.add(this.deck);
  }
}

/** 电力机车 */
export function buildLocomotive(): THREE.Group {
  const g = new THREE.Group();
  const red = mat(0xb3261e, { rough: 0.5, metal: 0.2 });
  const len = RAIL.locoLen;
  const shell = box(len - 1, 3.0, 3.1, red, 0, 1.3, 0);
  shell.userData.occluder = true;
  g.add(shell);
  g.add(box(len - 1, 0.35, 3.12, mat(0xf2c230), 0, 2.2, 0));
  g.add(box(len - 3, 0.4, 2.6, mat(0x555a60, { metal: 0.6 }), 0, 4.3, 0));
  for (const s of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.9), mat(0x1c2d3a, { rough: 0.15, metal: 0.6 }));
    win.position.set(s * (len / 2 - 0.49), 3.3, 0);
    win.rotation.y = s * Math.PI / 2;
    g.add(win);
    g.add(box(3.6, 0.7, 2.4, mat(0x1e1e1e), s * 6.5, 0.45, 0));
    for (const ax of [-1.1, 0, 1.1]) for (const side of [-1, 1]) {
      const w = wheel(0.62, 0.14, mat(0x2a2a2a, { metal: 0.7 }));
      w.position.set(s * 6.5 + ax, 0.62, side * (RAIL.gauge / 2));
      g.add(w);
    }
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.5), new THREE.MeshBasicMaterial({ map: textTexture('HXD3 0158', 300, 50, { color: '#fff' }), transparent: true }));
  sign.position.set(0, 1.85, 1.56);
  g.add(sign);
  return g;
}
