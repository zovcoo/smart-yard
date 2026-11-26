import * as THREE from 'three';
import { UI_FONT } from '../core/util';
import { DAMAGE_NAMES } from '../data/generators';
import { formatContainerNo } from '../data/iso6346';
import type { CameraSession, TrackRecord } from './Recognizer';
import type { RecognitionTarget, TargetKind } from './targets';

export const KIND_COLORS: Record<TargetKind, number> = { container: 0x00e5ff, plate: 0xffd166, wagon: 0xc084fc, damage: 0xff4d4d };
export const KIND_NAMES: Record<TargetKind, string> = { container: '箱号', plate: '车牌', wagon: '车号', damage: '箱损' };
/** 识别完成后标签保留的秒数 */
const HOLD = 5;

export interface FxSource { session: CameraSession; focus?: () => (string | null)[] }

interface Item {
  frame: THREE.Mesh;
  fill: THREE.Mesh;
  label: THREE.Sprite;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  text: string;
  seenAt: number;
  finalAt: number;
  rec: TrackRecord | null;
}

/** 识别结果的展示文本：箱号分组、箱损显示类型 */
export function readingText(r: { text: string; target: RecognitionTarget }): string {
  const t = r.target;
  if (t.kind === 'damage') return t.damage ? DAMAGE_NAMES[t.damage.type] : r.text;
  if (t.kind === 'container' && r.text.length === 11) return formatContainerNo(r.text);
  return r.text;
}

/** 目标所在面的局部坐标系：中心、朝向、半宽、半高 */
function faceFrame(t: RecognitionTarget): { center: THREE.Vector3; quat: THREE.Quaternion; hw: number; hh: number } {
  const [c0, c1, , c3] = t.corners;
  const right = c1.clone().sub(c0), up = c3.clone().sub(c0);
  const hw = right.length() / 2 + 0.1, hh = up.length() / 2 + 0.1;
  const center = t.corners.reduce((s, c) => s.add(c), new THREE.Vector3()).multiplyScalar(0.25).addScaledVector(t.normal, 0.04);
  const m = new THREE.Matrix4().makeBasis(right.normalize(), up.normalize(), t.normal.clone().normalize());
  return { center, quat: new THREE.Quaternion().setFromRotationMatrix(m), hw, hh };
}

/** 空心矩形框（XY 平面，中心在原点） */
function ringGeometry(hw: number, hh: number, k: number): THREE.BufferGeometry {
  const o = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  const i = [[-hw + k, -hh + k], [hw - k, -hh + k], [hw - k, hh - k], [-hw + k, hh - k]];
  const g = new THREE.BufferGeometry().setFromPoints([...o, ...i].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const idx: number[] = [];
  for (let e = 0; e < 4; e++) {
    const n = (e + 1) % 4;
    idx.push(e, n, 4 + n, e, 4 + n, 4 + e);
  }
  g.setIndex(idx);
  return g;
}

/**
 * 场景内识别效果（图层 1，只在主相机可见）：目标面上的高亮框、完成时的闪光、
 * 浮动结果标签，以及从相机指向目标的半透明光束。
 */
export class RecognitionFx {
  private items = new Map<string, Item>();
  private sources = new Map<string, FxSource[]>();
  private beams = new Map<CameraSession, THREE.Mesh>();
  private beamGroup = new THREE.Group();

  constructor(scene: THREE.Scene) {
    scene.add(this.beamGroup);
  }

  setSources(owner: string, list: FxSource[]): void {
    this.clear(owner);
    this.sources.set(owner, list);
  }

  clear(owner: string): void {
    for (const s of this.sources.get(owner) ?? []) {
      const b = this.beams.get(s.session);
      if (b) b.visible = false;
    }
    this.sources.delete(owner);
  }

  private item(t: RecognitionTarget): Item {
    const hit = this.items.get(t.id);
    if (hit) return hit;
    const { center, quat, hw, hh } = faceFrame(t);
    const color = KIND_COLORS[t.kind];
    const mk = (g: THREE.BufferGeometry, opacity: number): THREE.Mesh => {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
      m.position.copy(center);
      m.quaternion.copy(quat);
      m.layers.set(1);
      m.renderOrder = 5;
      t.owner.add(m);
      return m;
    };
    const frame = mk(ringGeometry(hw, hh, Math.min(0.09, hh * 0.3)), 1);
    const fill = mk(new THREE.PlaneGeometry(hw * 2, hh * 2), 0.4);
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 112;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    label.scale.set(3.8, 0.83, 1);
    label.renderOrder = 10;
    label.layers.set(1);
    const roofLike = Math.abs(t.normal.y) > 0.5;
    label.position.copy(center).addScaledVector(t.normal, roofLike ? 0 : 0.6).add(new THREE.Vector3(0, roofLike ? 1.4 : 1.0, 0));
    t.owner.add(label);
    const it: Item = { frame, fill, label, ctx: canvas.getContext('2d')!, tex, text: '', seenAt: -1, finalAt: 0, rec: null };
    this.items.set(t.id, it);
    return it;
  }

  update(time: number): void {
    const best = new Map<string, TrackRecord>();
    for (const list of this.sources.values()) for (const src of list) {
      const s = src.session, focus = src.focus?.() ?? null;
      let beamRec: TrackRecord | null = null;
      for (const r of s.records.values()) {
        if (s.now - r.lastSeen > 0.3 || (r.evidence <= 0 && !r.final)) continue;
        if (focus && !focus.includes(r.target.ownerId)) continue;
        const prev = best.get(r.target.id);
        if (!prev || (r.final && !prev.final) || r.evidence > prev.evidence) best.set(r.target.id, r);
        if (!beamRec || (!r.final && (beamRec.final || r.evidence > beamRec.evidence))) beamRec = r;
      }
      this.updateBeam(s, beamRec);
    }
    for (const r of best.values()) {
      const it = this.item(r.target);
      it.rec = r;
      it.seenAt = time;
      if (!r.final) it.finalAt = 0;
      else if (!it.finalAt) it.finalAt = time;
    }
    for (const it of this.items.values()) this.style(it, time);
  }

  private style(it: Item, time: number): void {
    const r = it.rec;
    const live = time - it.seenAt < 0.3;
    const held = it.finalAt > 0 && time - it.finalAt < HOLD;
    const shown = !!r && (live || held);
    it.frame.visible = it.label.visible = shown;
    it.fill.visible = shown && it.finalAt > 0 && time - it.finalAt < 0.8;
    if (!r || !shown) return;
    const fm = it.frame.material as THREE.MeshBasicMaterial;
    const lm = it.label.material as THREE.SpriteMaterial;
    if (r.final) {
      const k = time - it.finalAt;
      // 完成瞬间放大回弹，并闪一下填充
      it.frame.scale.setScalar(k < 0.3 ? 1 + (0.3 - k) * 1.5 : 1);
      fm.opacity = 1;
      (it.fill.material as THREE.MeshBasicMaterial).opacity = 0.45 * (1 - k / 0.8);
      lm.opacity = live ? 1 : Math.min(1, (HOLD - k) / 1);
    } else {
      it.frame.scale.setScalar(1);
      fm.opacity = 0.45 + 0.45 * Math.sin(time * 12);
      lm.opacity = 0.9;
    }
    const name = KIND_NAMES[r.target.kind];
    const text = r.final
      ? `${name} ${readingText(r)}  ${(r.conf * 100).toFixed(1)}%`
      : `${name}识别中 ${r.target.kind === 'damage' ? '' : r.text}…`;
    if (text !== it.text) {
      it.text = text;
      this.drawLabel(it, text, r.target.kind, r.final);
    }
  }

  private drawLabel(it: Item, text: string, kind: TargetKind, final: boolean): void {
    const g = it.ctx, w = 512, h = 112;
    const color = `#${KIND_COLORS[kind].toString(16).padStart(6, '0')}`;
    g.clearRect(0, 0, w, h);
    g.fillStyle = final ? 'rgba(4,16,28,0.88)' : 'rgba(4,16,28,0.65)';
    g.beginPath();
    g.roundRect(4, 8, w - 8, h - 16, 14);
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = color;
    g.stroke();
    g.fillStyle = color;
    g.fillRect(4, 8, 14, h - 16);
    g.font = `bold ${final ? 40 : 34}px Menlo, ${UI_FONT}`;
    g.textBaseline = 'middle';
    g.fillStyle = final ? '#ffffff' : color;
    let s = text;
    while (g.measureText(s).width > w - (final ? 90 : 44) && s.length > 4) s = s.slice(0, -1);
    g.fillText(s, 30, h / 2 + 1);
    if (final) {
      g.fillStyle = '#4ade80';
      g.font = `bold 46px ${UI_FONT}`;
      g.fillText('✓', w - 60, h / 2 + 2);
    }
    it.tex.needsUpdate = true;
  }

  /** 相机到目标四角的半透明光束 */
  private updateBeam(s: CameraSession, r: TrackRecord | null): void {
    let b = this.beams.get(s);
    if (!r) {
      if (b) b.visible = false;
      return;
    }
    if (!b) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(15), 3));
      g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
      b = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      b.layers.set(1);
      b.frustumCulled = false;
      this.beamGroup.add(b);
      this.beams.set(s, b);
    }
    const cam = s.vcam.cam;
    cam.updateWorldMatrix(true, false);
    r.target.owner.updateWorldMatrix(true, false);
    const pos = b.geometry.getAttribute('position') as THREE.BufferAttribute;
    const apex = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    pos.setXYZ(0, apex.x, apex.y, apex.z);
    r.target.corners.forEach((c, i) => {
      const w = c.clone().applyMatrix4(r.target.owner.matrixWorld);
      pos.setXYZ(i + 1, w.x, w.y, w.z);
    });
    pos.needsUpdate = true;
    (b.material as THREE.MeshBasicMaterial).color.setHex(KIND_COLORS[r.target.kind]);
    (b.material as THREE.MeshBasicMaterial).opacity = r.final ? 0.1 : 0.2;
    b.visible = true;
  }
}
