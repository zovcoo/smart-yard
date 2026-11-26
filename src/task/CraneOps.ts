import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Game } from '../core/Game';
import { OBB2, obbIntersectArea } from '../core/collision';
import { yawDiffMod180 } from '../core/util';
import { readingText } from '../vision/RecognitionFx';
import type { TrackRecord } from '../vision/Recognizer';
import { Crane, GuideHint, LockState, worldYaw } from '../entities/Crane';
import { formatContainerNo, isValidContainerNo } from '../data/iso6346';
import { CraneView, craneHtml } from '../ui/ResultPanel';
import { CameraSession } from '../vision/Recognizer';
import { CONTAINER } from '../world/layout';
import type { LandingSurface } from '../world/Stacks';
import { CraneGuide } from './CraneGuide';
import type { CraneWork } from './CraneWork';
import { OP_LABELS, OpKind, planOps } from './opsPlanner';
import { OpRecord, Reading } from './TaskLog';

export interface WorkConfig {
  name: '正面吊' | '龙门吊';
  crane: Crane;
  template: OpKind[];
  /** 本作业区可用的落箱面（含集卡平台） */
  surfaces: () => LandingSurface[];
}

interface ActiveOp { kind: OpKind; from: LandingSurface; to: LandingSurface; record: OpRecord | null }
interface Snap { obj: THREE.Object3D; p0: THREE.Vector3; q0: THREE.Quaternion; p1: THREE.Vector3; q1: THREE.Quaternion; t: number }

const L = CONFIG.lock;
const FOOT_AREA = CONTAINER.L * CONTAINER.W;
const foot = (x: number, z: number, yaw: number): OBB2 => ({ cx: x, cz: z, hx: CONTAINER.L / 2, hz: CONTAINER.W / 2, yaw });
const easeOut = (t: number): number => 1 - (1 - t) ** 3;

/** 一段吊机作业：规划、对位锁放、识别与记录 */
export class CraneOps implements CraneWork {
  done = false;
  private ops: ActiveOp[] = [];
  private idx = 0;
  private state: LockState = 'idle';
  private err: [number, number, number] = [0, 0, 0];
  private sessions: CameraSession[];
  private guide: CraneGuide;
  private snap: Snap | null = null;
  /** 按下空格后先自动对正，对正完成再闭锁或开锁 */
  private pendingAct: 'lock' | 'place' | null = null;
  private history: string[] = [];
  private pending: { rec: OpRecord; wagonNo: string | null; until: number }[] = [];

  constructor(private g: Game, private cfg: WorkConfig) {
    this.sessions = cfg.crane.cameras.map((c) => new CameraSession(c, () => true, g.rng));
    this.sessions.forEach((s) => { s.onFinal = (r) => this.onFinal(s, r); });
    this.guide = new CraneGuide(g.scene);
  }

  /** 当前目标点（小地图用） */
  goal(): [number, number] | null {
    const g = this.cfg.crane.goal;
    return g ? [g.x, g.z] : null;
  }

  get machine(): Crane { return this.cfg.crane; }
  get name(): '正面吊' | '龙门吊' { return this.cfg.name; }
  get progress(): string { return `${Math.min(this.idx + 1, this.ops.length)}/${this.ops.length}`; }
  get completed(): number { return this.history.length; }
  get total(): number { return this.ops.length; }

  /** 当前作业关注的箱号和车号 */
  private focus = (): (string | null)[] => {
    const op = this.op;
    if (!op) return [];
    return [(this.cfg.crane.carried ?? op.from.top())?.no ?? null, this.wagonOf(op)];
  };

  /** 关注对象识别完成：弹出识别卡片并截取识别区域 */
  private onFinal(s: CameraSession, r: TrackRecord): void {
    if (!this.focus().includes(r.target.ownerId)) return;
    const key = `${this.name}:${r.target.kind}:${r.target.ownerId}`;
    const cam = s.vcam.name.split('-')[1];
    this.g.toasts.push({ key, kind: r.target.kind, cam, text: r.text, conf: r.conf, sub: `${this.name} · ${readingText(r)}` });
    this.g.snapshots.request(s.vcam, r.target, (url) => this.g.toasts.setImage(key, url));
  }
  private get op(): ActiveOp | undefined { return this.ops[this.idx]; }

  start(count: number): void {
    const surfaces = this.cfg.surfaces();
    const truck = this.g.truckSurface.pose();
    const plan = planOps(this.cfg.template, count, surfaces.map((s) => {
      const p = s.pose();
      return { id: s.id, kind: s.kind, count: s.count, max: s.maxTier, dist: Math.hypot(p.x - truck.x, p.z - truck.z) };
    }));
    const find = (id: string): LandingSurface => surfaces.find((s) => s.id === id)!;
    this.ops = plan.map((p) => ({ kind: p.kind, from: find(p.from), to: find(p.to), record: null }));
    this.idx = 0;
    this.history = [];
    this.done = this.ops.length === 0;
    for (const s of this.sessions) s.reset();
    this.g.monitor.show(`实时监控 · ${this.name}`, this.cfg.crane.cameras.map((c, i) => ({ vcam: c, session: this.sessions[i], focus: this.focus })), null);
    this.g.fx.setSources(this.name, this.sessions.map((session) => ({ session, focus: this.focus })));
    this.beginOp();
  }

  private beginOp(): void {
    const op = this.op;
    if (!op) return;
    op.from.top()?.setHighlight(true);
  }

  stop(): void {
    if (this.snap) {
      this.snap.obj.position.copy(this.snap.p1);
      this.snap.obj.quaternion.copy(this.snap.q1);
      this.snap = null;
    }
    this.g.fx.clear(this.name);
    this.op?.from.top()?.setHighlight(false);
    this.guide.hide();
    this.cfg.crane.goal = null;
    this.pendingAct = null;
    this.g.monitor.hide();
    this.g.resultPanel.hide();
    this.cfg.crane.setLockState('idle');
  }

  abort(): void {
    const crane = this.cfg.crane, op = this.op;
    if (crane.carried && op) {
      // 吊具上的箱子放回原位
      const c = crane.carried;
      const y = op.from.adopt(c);
      this.snapTo(c.group, new THREE.Vector3(0, y, 0));
      crane.carried = null;
    }
    op?.from.top()?.setHighlight(false);
    this.pending = [];
    this.pendingAct = null;
    this.idx = this.ops.length;
    this.done = true;
  }

  private wagonOf(op: ActiveOp): string | null {
    return op.from.kind === 'wagon' ? op.from.wagonNo! : op.to.kind === 'wagon' ? op.to.wagonNo! : null;
  }

  /** 对位状态：投影重合度、角度偏差、高度差（吊具或所吊箱底面到目标顶面） */
  private evaluate(): void {
    const op = this.op!, crane = this.cfg.crane, sp = crane.spreaderPose();
    const mine = foot(sp.x, sp.z, sp.yaw);
    if (!crane.carried) {
      const c = op.from.top()!;
      const p = new THREE.Vector3();
      c.group.getWorldPosition(p);
      const cy = worldYaw(c.group);
      this.err = [obbIntersectArea(mine, foot(p.x, p.z, cy)) / FOOT_AREA, THREE.MathUtils.radToDeg(yawDiffMod180(sp.yaw, cy)), sp.y - (p.y + c.height)];
    } else {
      const t = op.to.pose();
      this.err = [obbIntersectArea(mine, foot(t.x, t.z, t.yaw)) / FOOT_AREA, THREE.MathUtils.radToDeg(yawDiffMod180(sp.yaw, t.yaw)), sp.y - crane.carried.height - op.to.topY()];
    }
    const ok = this.err[0] >= L.overlap && this.err[1] <= THREE.MathUtils.radToDeg(L.yaw) && this.err[2] >= -0.05 && this.err[2] <= L.height;
    this.state = crane.carried ? (ok ? 'place' : 'locked') : ok ? 'ready' : 'idle';
  }

  /** 挂到新父节点后，用 0.3 s 吸附到目标局部位姿（选 0° 或 180° 中较近的朝向） */
  private snapTo(obj: THREE.Object3D, pos: THREE.Vector3): void {
    const q0 = obj.quaternion.clone();
    const yaw = new THREE.Euler().setFromQuaternion(q0, 'YXZ').y;
    const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.abs(yaw) > Math.PI / 2 ? Math.PI : 0);
    this.snap = { obj, p0: obj.position.clone(), q0, p1: pos, q1, t: 0 };
  }

  /** 按空格：吊机先自动水平对正到源箱或目标位，再闭锁或开锁 */
  private act(): void {
    const op = this.op!, crane = this.cfg.crane;
    if (this.state === 'ready') {
      const c = op.from.top()!;
      const p = new THREE.Vector3();
      c.group.getWorldPosition(p);
      crane.alignTo(p.x, p.z, worldYaw(c.group), 0.35);
      this.pendingAct = 'lock';
      this.g.hud.banner('自动对正中…', 'ok', 1);
    } else if (this.state === 'place') {
      const t = op.to.pose();
      crane.alignTo(t.x, t.z, t.yaw, 0.35);
      this.pendingAct = 'place';
      this.g.hud.banner('自动对正中…', 'ok', 1);
    }
  }

  private doLock(): void {
    const op = this.op!, crane = this.cfg.crane;
    const c = op.from.pop()!;
    c.setHighlight(false);
    crane.spreader.attach(c.group);
    this.snapTo(c.group, new THREE.Vector3(0, -c.height, 0));
    crane.carried = c;
    const rec: OpRecord = {
      time: new Date(), machine: this.name, label: OP_LABELS[op.kind], from: op.from.slotName(op.from.count + 1),
      to: op.to.slotName(), container: null, wagon: null, needWagon: !!this.wagonOf(op), truthNo: c.no,
    };
    op.record = rec;
    this.pending.push({ rec, wagonNo: this.wagonOf(op), until: Infinity });
    this.g.hud.banner(`已闭锁 ${c.no}，请吊往绿色目标位：${op.to.slotName()}`, 'ok', 3);
  }

  private doPlace(): void {
    const op = this.op!, crane = this.cfg.crane;
    const c = crane.carried!;
    const y = op.to.adopt(c);
    this.snapTo(c.group, new THREE.Vector3(0, y, 0));
    crane.carried = null;
    const rec = op.record!;
    rec.time = new Date();
    const p = this.pending.find((x) => x.rec === rec);
    if (p) p.until = this.g.time + 3;
    this.g.events.emit('crane:op', { record: rec });
    this.history.push(`${rec.label} ${c.no}`);
    this.g.hud.banner(`已开锁，箱子自动落位 · ${rec.label}完成`, 'ok', 2);
    this.idx++;
    this.beginOp();
  }

  /** 所有相机中某个对象的最佳识别结果；箱号优先取通过 ISO 6346 校验的 */
  private best(kind: 'container' | 'wagon', ownerId: string): Reading | null {
    const all: (Reading & { valid: boolean })[] = [];
    for (const s of this.sessions) {
      if (!s.vcam.kinds.includes(kind)) continue;
      for (const r of s.finals(kind, ownerId)) {
        all.push({ text: r.text, conf: r.conf, cam: s.vcam.name.split('-')[1], valid: kind !== 'container' || isValidContainerNo(r.text) });
      }
    }
    all.sort((a, b) => Number(b.valid) - Number(a.valid) || b.conf - a.conf);
    const r = all[0];
    return r ? { text: r.text, conf: r.conf, cam: r.cam } : null;
  }

  /** 从相机会话中补齐识别结果 */
  private resolveReadings(): void {
    for (const p of this.pending) {
      p.rec.container ??= this.best('container', p.rec.truthNo);
      if (p.wagonNo) p.rec.wagon ??= this.best('wagon', p.wagonNo);
    }
    this.pending = this.pending.filter((p) => this.g.time < p.until && (!p.rec.container || (p.wagonNo && !p.rec.wagon)));
  }

  update(dt: number): void {
    for (const s of this.sessions) s.update(dt, this.g.occluders);
    if (this.snap) {
      const s = this.snap;
      s.t = Math.min(1, s.t + dt / 0.45);
      s.obj.position.lerpVectors(s.p0, s.p1, easeOut(s.t));
      s.obj.quaternion.slerpQuaternions(s.q0, s.q1, easeOut(s.t));
      if (s.t >= 1) this.snap = null;
    }
    this.resolveReadings();
    const op = this.op;
    if (!op) {
      // 最后一次放箱的吸附动画和识别结果都完成后才结束
      if (!this.snap && !this.pending.length) this.done = true;
      return;
    }
    const crane = this.cfg.crane;
    if (this.pendingAct) {
      if (crane.aligning) return;
      const act = this.pendingAct;
      this.pendingAct = null;
      if (act === 'lock') this.doLock();
      else this.doPlace();
      if (!this.op) {
        this.guide.hide();
        crane.goal = null;
        return;
      }
    }
    const cur = this.op!;
    cur.from.top()?.pulse(this.g.time);
    this.evaluate();
    crane.setLockState(this.state);
    if (this.g.active === crane && !this.snap && this.g.input.wasPressed('Space')) this.act();
    this.updateGuide(cur);
    this.g.resultPanel.show(craneHtml(this.view()));
  }

  /** 场景引导和吊机视角的目标点 */
  private updateGuide(op: ActiveOp): void {
    const crane = this.cfg.crane, sp = crane.spreaderPose();
    const src = crane.carried ?? op.from.top()!;
    const p = new THREE.Vector3();
    src.group.getWorldPosition(p);
    const t = op.to.pose(), topY = op.to.topY();
    const carrying = !!crane.carried;
    this.guide.update({
      time: this.g.time, carrying,
      source: { x: p.x, y: p.y, z: p.z, yaw: worldYaw(src.group), h: src.height, label: `吊取 ${formatContainerNo(src.no)}` },
      target: { x: t.x, y: topY, z: t.z, yaw: t.yaw, h: src.height, label: `放到这里 · ${op.to.slotName()}` },
      spreader: sp,
      floorY: this.g.stacks.floorUnder(foot(sp.x, sp.z, sp.yaw)),
      ok: this.state === 'ready' || this.state === 'place',
    });
    crane.goal = carrying ? new THREE.Vector3(t.x, topY, t.z) : new THREE.Vector3(p.x, p.y + src.height, p.z);
  }

  private view(): CraneView {
    const op = this.op!;
    const rec = op.record;
    const c = this.cfg.crane.carried ?? op.from.top()!;
    return {
      name: this.name, progress: this.progress, label: OP_LABELS[op.kind],
      from: op.from.slotName(this.cfg.crane.carried ? op.from.count + 1 : op.from.count), to: op.to.slotName(),
      containerNo: c.no, state: this.state, err: this.err,
      hints: this.hints(),
      reading: {
        container: this.fmtReading(rec?.container ?? this.best('container', c.no)),
        wagon: this.wagonOf(op) ? this.fmtReading(rec?.wagon ?? this.best('wagon', this.wagonOf(op)!)) : null,
        needWagon: !!this.wagonOf(op),
      },
      history: this.history,
    };
  }

  private hints(): GuideHint[] {
    const g = this.cfg.crane.goal, sp = this.cfg.crane.spreaderPose();
    if (!g) return [];
    return this.cfg.crane.guideHints(g.x - sp.x, g.z - sp.z, this.err[1], this.err[2]);
  }

  private fmtReading(r: Reading | null): string | null {
    return r ? `${r.text} ${(r.conf * 100).toFixed(1)}% · ${r.cam}` : null;
  }

  instruction(): string {
    const op = this.op;
    if (!op) return '作业完成';
    const c = this.cfg.crane.carried ?? op.from.top();
    return this.cfg.crane.carried
      ? `把 ${c?.no} 放到 ${op.to.slotName()}（绿色箭头和虚影处）`
      : `吊取 ${c?.no}（${op.from.slotName(op.from.count)}，黄色箭头和光柱处）`;
  }

  /** 调试：把吊具对到当前源箱或目标位上方；along 沿箱长偏移，lift 为高度差 */
  debugAlign(along = 0, lift = 0.15): void {
    const op = this.op, crane = this.cfg.crane;
    if (!op) return;
    let x: number, z: number, y: number, yaw: number;
    if (!crane.carried) {
      const c = op.from.top()!;
      const p = new THREE.Vector3();
      c.group.getWorldPosition(p);
      [x, z, y, yaw] = [p.x, p.z, p.y + c.height, worldYaw(c.group)];
    } else {
      const t = op.to.pose();
      [x, z, y, yaw] = [t.x, t.z, op.to.topY() + crane.carried.height, t.yaw];
    }
    crane.debugAlign(x + Math.cos(yaw) * along, z - Math.sin(yaw) * along, y + lift - 0.15, yaw);
  }
}
