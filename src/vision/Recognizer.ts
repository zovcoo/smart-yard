import * as THREE from 'three';
import { CONFIG } from '../config';
import { clamp } from '../core/util';
import type { RecognitionTarget, TargetKind } from './targets';
import { targets as allTargets } from './targets';
import type { VisionCamera } from './VisionCamera';

const V = CONFIG.vision;
const COS_MAX = Math.cos(V.maxAngle);

/** 一路相机对一个目标的跟踪记录 */
export interface TrackRecord {
  target: RecognitionTarget;
  /** 是否进入过视野（用于统计覆盖面） */
  seen: boolean;
  evidence: number;
  qSum: number;
  n: number;
  final: boolean;
  text: string;
  conf: number;
  /** 监控画面上的归一化框 [x0, y0, x1, y1]，y 向下 */
  bbox: [number, number, number, number];
  lastSeen: number;
  /** 识别完成的会话时刻 */
  finalAt?: number;
}

const CONFUSABLE: Record<string, string> = { O: '0', 0: 'O', I: '1', 1: 'I', B: '8', 8: 'B', S: '5', 5: 'S', Z: '2', 2: 'Z', G: '6', 6: 'G' };

export function confuse(text: string, rng: () => number): string {
  const idx = [...text].map((c, i) => (CONFUSABLE[c] ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return text;
  const i = idx[Math.floor(rng() * idx.length)];
  return text.slice(0, i) + CONFUSABLE[text[i]] + text.slice(i + 1);
}

const tmp = { cam: new THREE.Vector3(), c: new THREE.Vector3(), n: new THREE.Vector3(), p: new THREE.Vector3() };
const raycaster = new THREE.Raycaster();

/** 判定目标在相机中的成像质量；不在视野内返回 null，太小返回 q=0 */
export function observe(vcam: VisionCamera, t: RecognitionTarget, occluders: THREE.Object3D[] | null):
  { q: number; bbox: [number, number, number, number] } | null {
  const cam = vcam.cam;
  cam.updateWorldMatrix(true, false);
  t.owner.updateWorldMatrix(true, false);
  const camPos = tmp.cam.setFromMatrixPosition(cam.matrixWorld);
  const center = tmp.c.set(0, 0, 0);
  const world = t.corners.map((k) => k.clone().applyMatrix4(t.owner.matrixWorld));
  for (const w of world) center.add(w);
  center.multiplyScalar(1 / world.length);
  const toCam = camPos.clone().sub(center);
  const dist = toCam.length();
  if (dist > V.maxRange || dist < 0.3) return null;
  const n = tmp.n.copy(t.normal).transformDirection(t.owner.matrixWorld);
  const cos = n.dot(toCam) / dist;
  if (cos < COS_MAX) return null;
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const w of world) {
    const p = tmp.p.copy(w).project(cam);
    if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || p.z > 1 || p.z < -1) return null;
    const sx = (p.x + 1) / 2, sy = (1 - p.y) / 2;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx);
    y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  const bbox: [number, number, number, number] = [x0, y0, x1, y1];
  const px = (t.charHeight * vcam.focalPx / dist) * Math.sqrt(cos);
  if (px < V.minCharPx) return { q: 0, bbox };
  if (occluders?.length) {
    raycaster.set(camPos, toCam.clone().negate().normalize());
    raycaster.far = dist - 0.05;
    if (raycaster.intersectObjects(occluders, false).length) return null;
  }
  const sizeQ = clamp((px - V.minCharPx) / (V.minCharPx * 1.5), 0, 1);
  const angleQ = Math.sqrt(clamp((cos - COS_MAX) / (1 - COS_MAX), 0, 1));
  return { q: (0.35 + 0.65 * sizeQ) * angleQ, bbox };
}

/** 一路相机的识别会话：按固定节拍采样，累积证据后给出结果 */
export class CameraSession {
  readonly records = new Map<string, TrackRecord>();
  private acc = 0;
  now = 0;
  /** 某个目标识别完成时回调 */
  onFinal: ((r: TrackRecord) => void) | null = null;

  constructor(
    readonly vcam: VisionCamera,
    private filter: (t: RecognitionTarget) => boolean = () => true,
    private rng: () => number = Math.random,
  ) {}

  reset(): void {
    this.records.clear();
    this.acc = 0;
  }

  update(dt: number, occluders: THREE.Object3D[] | null): void {
    this.now += dt;
    this.acc += dt;
    const tick = 1 / V.tickHz;
    if (this.acc < tick) return;
    const step = this.acc;
    this.acc = 0;
    for (const t of allTargets) {
      if (!this.vcam.kinds.includes(t.kind) || !this.filter(t)) continue;
      const o = observe(this.vcam, t, occluders);
      if (!o) continue;
      let r = this.records.get(t.id);
      if (!r) {
        r = { target: t, seen: true, evidence: 0, qSum: 0, n: 0, final: false, text: '', conf: 0, bbox: o.bbox, lastSeen: this.now };
        this.records.set(t.id, r);
      }
      r.bbox = o.bbox;
      r.lastSeen = this.now;
      if (o.q <= 0 || r.final) continue;
      r.evidence += o.q * step;
      r.qSum += o.q;
      r.n++;
      const need = t.kind === 'damage' ? V.damageEvidence : V.evidence;
      const progress = Math.min(1, r.evidence / need);
      r.text = t.text.slice(0, Math.ceil(progress * t.text.length));
      if (progress >= 1) this.finalize(r);
    }
  }

  private finalize(r: TrackRecord): void {
    const avgQ = r.qSum / Math.max(1, r.n);
    let text = r.target.text;
    let conf = 0.8 + 0.19 * avgQ + (this.rng() - 0.5) * 0.02;
    if (r.target.kind !== 'damage' && avgQ < 0.55 && this.rng() < 0.35) {
      text = confuse(text, this.rng);
      conf -= 0.08;
    }
    r.final = true;
    r.finalAt = this.now;
    r.text = text;
    r.conf = clamp(conf, 0.5, 0.995);
    this.onFinal?.(r);
  }

  finals(kind?: TargetKind, ownerId?: string): TrackRecord[] {
    return [...this.records.values()].filter((r) => r.final && (!kind || r.target.kind === kind) && (!ownerId || r.target.ownerId === ownerId));
  }

  best(kind: TargetKind, ownerId?: string): TrackRecord | null {
    return this.finals(kind, ownerId).sort((a, b) => b.conf - a.conf)[0] ?? null;
  }
}
