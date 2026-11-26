import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Game } from '../core/Game';
import type { LaneId } from '../core/events';
import { DAMAGE_NAMES, DamageFace } from '../data/generators';
import { formatContainerNo } from '../data/iso6346';
import { STOP_BOXES, checkBox } from '../task/routes';
import { GateRecord } from '../task/TaskLog';
import { GateDisplay } from '../ui/GateDisplay';
import { gateRecordHtml } from '../ui/ResultPanel';
import type { GateCamKey, GateLane } from '../world/Gate';
import { LANE, TRUCK } from '../world/layout';
import { DamageObs, fuseGate } from './fusion';
import { PanoBox, PanoramaStitcher } from './PanoramaStitcher';
import { CameraSession, TrackRecord } from './Recognizer';
import type { TargetKind } from './targets';
import { VisionCamera } from './VisionCamera';

export type LanePhase = 'idle' | 'armed' | 'scanning' | 'result' | 'open';

const KINDS: Record<GateCamKey, TargetKind[]> = {
  front: ['plate', 'container', 'damage'],
  top: ['container', 'damage'],
  side: ['container', 'damage'],
  tail: ['container', 'damage'],
};

/** 一条门禁通道的识别流程 */
export class LaneVision {
  phase: LanePhase = 'idle';
  readonly cams: VisionCamera[];
  readonly sessions: CameraSession[];
  readonly stitcher: PanoramaStitcher;
  readonly display: GateDisplay;
  record: GateRecord | null = null;
  private still = 0;
  private timer = 0;
  private wrongShown = false;
  private displayTick = 0;
  /** 本次识别的车载箱号（真值，用于把识别结果归到这辆车） */
  private containerNo: string | null = null;
  /** 识别区域截图及其置信度 */
  private crops: Record<string, string> = {};
  private cropConf: Record<string, number> = {};
  private scanStart = 0;

  constructor(private g: Game, readonly lane: GateLane) {
    this.cams = lane.cams.map((m) => new VisionCamera(m.name, m.fov, KINDS[m.key]).mount(m.eye, m.lookAt, m.up));
    const owned = (ownerId: string): boolean => ownerId === g.truck.plate || ownerId === this.containerNo;
    this.sessions = this.cams.map((c) => new CameraSession(c, (t) => owned(t.ownerId), g.rng));
    this.sessions.forEach((s) => { s.onFinal = (r) => this.onFinal(s, r); });
    const side = lane.cams.find((k) => k.key === 'side')!;
    this.stitcher = new PanoramaStitcher(side.fov, side.eye, side.lookAt);
    this.display = new GateDisplay(lane.display, lane.def.name);
  }

  get id(): LaneId { return this.lane.def.id; }

  /** 单路识别完成：弹出识别卡片，并给置信度更高的结果截图 */
  private onFinal(s: CameraSession, r: TrackRecord): void {
    const t = r.target, cam = s.vcam.name.split('-')[1];
    const cropKey = t.kind === 'plate' ? 'plate' : t.kind === 'container' ? 'container' : `dmg:${t.damage?.id}`;
    const key = `${this.id}:${cropKey}`;
    this.g.toasts.push({ key, kind: t.kind, cam, text: r.text, conf: r.conf, sub: `${this.lane.def.name} · ${cam}相机` });
    if ((this.cropConf[cropKey] ?? 0) >= r.conf) return;
    this.cropConf[cropKey] = r.conf;
    this.g.snapshots.request(s.vcam, t, (url) => {
      this.crops[cropKey] = url;
      this.g.toasts.setImage(key, url);
    });
  }

  arm(): void {
    if (this.phase === 'idle') this.phase = 'armed';
  }

  disarm(): void {
    if (this.phase === 'armed') this.phase = 'idle';
  }

  /** 车头、车尾、箱中心在车道坐标中的位置 */
  private truckLane(): { fu: number; fv: number; ru: number; cu: number; cv: number; aligned: boolean } {
    const t = this.g.truck;
    const [fu, fv] = this.lane.toLane(...t.front());
    const [ru] = this.lane.toLane(t.x + Math.cos(t.yaw) * TRUCK.rear, t.z - Math.sin(t.yaw) * TRUCK.rear);
    const [cu, cv] = this.lane.toLane(...t.deckCenter());
    const aligned = Math.cos(t.yaw - this.lane.def.yaw) > 0.7;
    return { fu, fv, ru, cu, cv, aligned };
  }

  update(dt: number): void {
    const p = this.truckLane();
    const t = this.g.truck;
    const inLane = p.aligned && p.fu >= 0 && p.fu <= LANE.length + 14 && Math.abs(p.fv) <= 2.8;
    switch (this.phase) {
      case 'idle':
        if (inLane && p.fu < 8 && !this.wrongShown) {
          this.wrongShown = true;
          this.g.events.emit('lane:wrong', { lane: this.id });
        }
        if (!inLane) this.wrongShown = false;
        break;
      case 'armed':
        if (inLane && p.fu < 8) this.beginScan();
        break;
      case 'scanning': {
        for (const s of this.sessions) s.update(dt, this.g.occluders);
        if (p.fu < -2) {
          this.phase = 'armed';
          this.g.monitor.hide();
          this.g.fx.clear(this.id);
          t.speedLimit = CONFIG.truck.maxSpeed;
          break;
        }
        this.displayTick -= dt;
        if (this.displayTick <= 0) {
          this.displayTick = 0.25;
          const plate = this.sessions[0].records.size ? this.bestText('plate', t.plate) : '';
          this.display.scanning(plate, this.containerNo ? this.bestText('container', this.containerNo) : '空车');
        }
        const box = this.id === 'in' ? STOP_BOXES.inLane : STOP_BOXES.outLane;
        const [cx, cz] = t.deckCenter();
        const parked = checkBox(box, cx, cz, t.yaw, CONFIG.park.yaw).ok && Math.abs(t.speed) < CONFIG.park.speed;
        this.still = parked ? this.still + dt : 0;
        if (this.still >= CONFIG.park.hold) this.finish();
        break;
      }
      case 'result':
        this.timer += dt;
        if (this.timer >= 3) {
          this.lane.barrier.target = 1.48;
          this.phase = 'open';
          this.g.events.emit('lane:open', { lane: this.id });
        }
        break;
      case 'open':
        if (p.ru > LANE.barrierU + 1.5 || !p.aligned) {
          this.lane.barrier.target = 0;
          t.speedLimit = CONFIG.truck.maxSpeed;
          this.phase = 'idle';
          this.wrongShown = true;
          this.g.monitor.hide();
          this.g.fx.clear(this.id);
          this.g.events.emit('lane:exit', { lane: this.id });
        }
        break;
    }
  }

  private bestText(kind: TargetKind, owner: string): string {
    let best = '';
    for (const s of this.sessions) for (const r of s.records.values()) {
      if (r.target.kind === kind && r.target.ownerId === owner && r.text.length > best.length) best = r.text;
    }
    return best;
  }

  private beginScan(): void {
    this.phase = 'scanning';
    this.still = 0;
    this.containerNo = this.g.truckSurface.top()?.no ?? null;
    for (const s of this.sessions) s.reset();
    this.crops = {};
    this.cropConf = {};
    this.scanStart = this.g.time;
    this.g.fx.setSources(this.id, this.sessions.map((session) => ({ session })));
    this.stitcher.begin();
    this.g.truck.speedLimit = CONFIG.truck.laneSpeed;
    this.g.monitor.show(`实时监控 · ${this.lane.def.name}`, this.cams.map((c, i) => ({ vcam: c, session: this.sessions[i] })), this.stitcher.canvas);
    this.g.events.emit('lane:enter', { lane: this.id });
  }

  private finish(): void {
    const no = this.containerNo;
    const plate = this.g.truck.plate;
    const camShort = (s: CameraSession): string => s.vcam.name.split('-')[1];
    const plates = this.sessions.flatMap((s) => s.finals('plate', plate).map((r) => ({ cam: camShort(s), text: r.text, conf: r.conf })));
    const camNos = this.sessions.map((s) => {
      const b = no ? s.best('container', no) : null;
      return { cam: camShort(s), text: b?.text ?? null, conf: b?.conf ?? 0 };
    });
    const damages: DamageObs[] = [];
    const covered = new Set<DamageFace>();
    for (const s of this.sessions) for (const r of s.records.values()) {
      if (!no || r.target.ownerId !== no || r.evidence <= 0) continue;
      if (r.target.face) covered.add(r.target.face);
      if (r.target.kind === 'damage' && r.final && r.target.damage) {
        damages.push({ id: r.target.damage.id, text: r.text, conf: r.conf, cam: camShort(s), face: r.target.face! });
      }
    }
    const fusion = fuseGate({
      plates,
      containerNos: camNos.filter((c) => c.text).map((c) => ({ cam: c.cam, text: c.text!, conf: c.conf })),
      damages, coveredFaces: covered, hasContainer: !!no,
    });
    if (this.stitcher.state === 'capturing') this.stitcher.state = 'done';
    const pano = this.stitcher.annotated(this.panoBoxes(fusion.damages.map((d) => d.id)));
    const spec = this.g.truckSurface.top()?.spec;
    const record: GateRecord = {
      laneId: this.id, laneName: this.lane.def.name, time: new Date(), fusion, camNos,
      sizeType: fusion.container && spec ? spec.sizeType : null, hasContainer: !!no,
      panorama: pano.toDataURL('image/jpeg', 0.88), crops: this.crops,
    };
    this.record = record;
    this.display.result(record, pano);
    this.g.resultPanel.show(gateRecordHtml(record));
    this.g.showcase.show(record, this.g.time - this.scanStart);
    this.phase = 'result';
    this.timer = 0;
    this.g.events.emit('lane:result', { lane: this.id, record });
  }

  /** 全景图上的标注：车身右侧的箱号标记和已检出的箱损 */
  private panoBoxes(damageIds: string[]): PanoBox[] {
    const c = this.g.truckSurface.top();
    if (!c) return [];
    const truck = this.g.truck.group;
    truck.updateMatrixWorld(true);
    const inv = truck.matrixWorld.clone().invert();
    const side = this.sessions.find((s) => s.vcam.name.endsWith('箱侧'));
    const boxes: PanoBox[] = [];
    for (const t of c.targets) {
      if (t.face !== 'right') continue;
      const isDmg = t.kind === 'damage';
      if (isDmg ? !damageIds.includes(t.damage!.id) : !side?.records.get(t.id)?.final) continue;
      const w = t.corners.map((k) => k.clone().applyMatrix4(t.owner.matrixWorld));
      const l = w.map((k) => k.clone().applyMatrix4(inv));
      boxes.push({
        x0: Math.min(...l.map((k) => k.x)), x1: Math.max(...l.map((k) => k.x)),
        y0: Math.min(...w.map((k) => k.y)), y1: Math.max(...w.map((k) => k.y)),
        color: isDmg ? '#ff4d4d' : '#00e5ff',
        label: isDmg ? `箱损 · ${DAMAGE_NAMES[t.damage!.type]}` : `箱号 ${formatContainerNo(c.no)}`,
      });
    }
    return boxes;
  }

  /** 渲染钩子：扫描期间做线扫拼图 */
  capture(r: THREE.WebGLRenderer): void {
    if (this.phase !== 'scanning' || this.stitcher.state !== 'capturing') return;
    const p = this.truckLane();
    const planeDist = LANE.camSide.v - 0.4 - (p.cv + TRUCK.width / 2 - 0.03);
    this.stitcher.capture(r, this.g.scene, p.fu, p.ru, LANE.camSide.u, planeDist);
  }
}

export class GateSystem {
  readonly lanes: LaneVision[];

  constructor(g: Game) {
    this.lanes = g.gate.lanes.map((l) => new LaneVision(g, l));
    g.onPostUpdate((dt) => { for (const l of this.lanes) l.update(dt); });
    g.onRender((r) => { for (const l of this.lanes) l.capture(r); });
  }

  lane(id: LaneId): LaneVision {
    return this.lanes.find((l) => l.id === id)!;
  }
}
