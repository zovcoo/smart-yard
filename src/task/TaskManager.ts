import { CONFIG } from '../config';
import type { Game } from '../core/Game';
import { formatContainerNo } from '../data/iso6346';
import { makeTaskNo } from '../data/generators';
import { esc, StepView } from '../ui/Hud';
import { Modal, summaryHtml } from '../ui/Modals';
import { TRIGGER_ZONE, XZ } from '../world/layout';
import type { CraneWork } from './CraneWork';
import { RouteGuide } from './RouteGuide';
import { BoxCheck, Dest, Place, ROUTES, STOP_BOXES, StopBox, TELEPORTS, boxHint, checkBox, routeFor } from './routes';
import { TaskLog } from './TaskLog';

export type TaskState =
  | 'FREE_DRIVE' | 'TASK_BRIEF' | 'TO_IN_LANE' | 'IN_LANE_SCAN' | 'IN_GATE_RESULT'
  | 'YARD' | 'OPERATE_RS' | 'OPERATE_GANTRY' | 'CHOICE'
  | 'OUT_LANE_SCAN' | 'OUT_GATE_RESULT' | 'SUMMARY';

const DEST_NAMES: Record<Dest, string> = { rs: '正面吊作业区', gantry: '龙门吊作业区', out: '出场通道' };
const MENU_STATES: TaskState[] = ['TO_IN_LANE', 'YARD', 'OPERATE_RS', 'OPERATE_GANTRY'];
const LOCKED: TaskState[] = ['TASK_BRIEF', 'OPERATE_RS', 'OPERATE_GANTRY', 'CHOICE', 'SUMMARY'];

/**
 * 作业任务状态机。进场识别之后，场内作业顺序自由：
 * 停进哪个作业区的停车位就开始哪台吊机的作业，按 M 打开作业菜单可换目的地、传送或放弃。
 */
export class TaskManager {
  state: TaskState = 'FREE_DRIVE';
  log: TaskLog | null = null;
  readonly guide: RouteGuide;
  readonly routes = ROUTES;
  readonly modal: Modal;
  private menu: Modal;
  menuOpen = false;
  rsWork: CraneWork | null = null;
  gantryWork: CraneWork | null = null;
  /** 场内目的地，以及最近到过的位置（决定路线） */
  dest: Dest = 'rs';
  place: Place = 'in';
  private lastWork: 'rs' | 'gantry' = 'rs';
  private seq = 0;
  private needLeaveZone = false;
  private still = { rs: 0, gantry: 0 };
  private gateOpen = false;
  private hint = '';
  private routeTimer = 0;

  constructor(private g: Game) {
    this.guide = new RouteGuide(g.scene);
    this.modal = new Modal(g.hud.root);
    this.menu = new Modal(g.hud.root);
    g.events.on('lane:enter', ({ lane }) => {
      if (lane === 'in' && this.state === 'TO_IN_LANE') this.enter('IN_LANE_SCAN');
      if (lane === 'out' && this.state === 'YARD') this.enter('OUT_LANE_SCAN');
    });
    g.events.on('lane:result', ({ lane, record }) => {
      if (!this.log) return;
      if (lane === 'in') { this.log.gateIn = record; this.enter('IN_GATE_RESULT'); }
      else { this.log.gateOut = record; this.enter('OUT_GATE_RESULT'); }
    });
    g.events.on('lane:open', () => {
      this.gateOpen = true;
      g.hud.banner('道闸已抬起，请驶出通道', 'ok');
    });
    g.events.on('lane:exit', ({ lane }) => {
      g.resultPanel.hide();
      if (lane === 'in' && this.state === 'IN_GATE_RESULT') {
        this.place = 'in';
        this.dest = 'rs';
        this.enter('YARD');
      }
      if (lane === 'out' && this.state === 'OUT_GATE_RESULT') this.enter('SUMMARY');
    });
    g.events.on('crane:op', ({ record }) => this.log?.ops.push(record));
    g.events.on('lane:wrong', ({ lane }) => {
      if (this.state === 'FREE_DRIVE') g.hud.banner('请先驶入门前广场领取作业任务', 'warn');
      else if (lane === 'out' && this.state === 'TO_IN_LANE') g.hud.banner('这是出场通道，请驶入进场通道', 'warn');
      else if (lane === 'in' && this.state === 'YARD') g.hud.banner('这是进场通道，离场请走出场通道', 'warn');
    });
  }

  private destBox(): StopBox {
    return this.dest === 'rs' ? STOP_BOXES.rs : this.dest === 'gantry' ? STOP_BOXES.gantry : STOP_BOXES.outLane;
  }

  private updateRoute(): void {
    const [x, z] = this.g.truck.deckCenter();
    this.guide.setRoute(routeFor(this.place, this.dest, x, z), this.destBox());
  }

  private currentWork(): CraneWork | null {
    return this.state === 'OPERATE_RS' ? this.rsWork : this.state === 'OPERATE_GANTRY' ? this.gantryWork : null;
  }

  enter(s: TaskState): void {
    const g = this.g;
    this.state = s;
    this.still = { rs: 0, gantry: 0 };
    this.hint = '';
    if (s !== 'TASK_BRIEF' && s !== 'CHOICE' && s !== 'SUMMARY') this.modal.hide();
    g.truck.throttleLocked = LOCKED.includes(s);
    switch (s) {
      case 'FREE_DRIVE':
        this.guide.setRoute(null, null);
        this.log = null;
        g.gates.lane('in').disarm();
        g.gates.lane('out').disarm();
        break;
      case 'TASK_BRIEF': {
        this.seq++;
        const no = g.truckSurface.top()?.no ?? null;
        this.log = new TaskLog(makeTaskNo(new Date(), this.seq), g.truck.plate, no);
        this.modal.show(`<h2>作业单 ${esc(this.log.taskNo)}</h2>`
          + `<table><tr><th>车牌</th><td>${esc(g.truck.plate)}</td></tr>`
          + `<tr><th>箱号</th><td>${no ? esc(formatContainerNo(no)) : '空车'}</td></tr>`
          + `<tr><th>作业内容</th><td>进场识别 → 正面吊作业 ${CONFIG.RS_OPS} 次 → 龙门吊作业 ${CONFIG.GANTRY_OPS} 次（可选）→ 出场识别</td></tr>`
          + '<tr><th>说明</th><td>进场后场内作业顺序自由，可随时按 M 打开作业菜单：更换目的地、传送、提前结束吊机作业或放弃本单。</td></tr></table>'
          + '<div class="hint">按 Enter 开始作业</div>');
        break;
      }
      case 'TO_IN_LANE':
        g.gates.lane('in').arm();
        this.guide.setRoute(ROUTES.toInLane, STOP_BOXES.inLane);
        g.hud.banner('作业开始，请按地面箭头驶入进场通道');
        break;
      case 'IN_LANE_SCAN':
      case 'OUT_LANE_SCAN':
        g.hud.banner('已进入门禁通道，AI 摄像头开始识别');
        break;
      case 'IN_GATE_RESULT':
      case 'OUT_GATE_RESULT':
        this.gateOpen = false;
        this.guide.setRoute(null, null);
        break;
      case 'YARD':
        g.gates.lane('out').arm();
        this.updateRoute();
        break;
      case 'OPERATE_RS':
      case 'OPERATE_GANTRY': {
        const rs = s === 'OPERATE_RS';
        this.place = rs ? 'rs' : 'gantry';
        this.guide.setRoute(null, null);
        const w = rs ? this.rsWork : this.gantryWork;
        if (w) {
          w.start(rs ? CONFIG.RS_OPS : CONFIG.GANTRY_OPS);
          g.hud.banner(`已到达作业位，按 Tab 切换到${w.name}`, 'ok', 4);
        }
        break;
      }
      case 'CHOICE': {
        const done = this.lastWork === 'rs' ? '正面吊' : '龙门吊', other = this.lastWork === 'rs' ? '龙门吊' : '正面吊';
        this.modal.show(`<h2>${done}作业完成</h2>`
          + `<div class="choice">1　前往${other}作业区</div>`
          + '<div class="choice">2　前往出场通道</div>'
          + '<div class="hint">按数字键选择；之后在场内随时可按 M 打开作业菜单</div>');
        break;
      }
      case 'SUMMARY':
        this.guide.setRoute(null, null);
        g.gates.lane('out').disarm();
        if (this.log) {
          this.log.end = new Date();
          this.modal.show(summaryHtml(this.log));
        }
        break;
    }
  }

  /** 结束吊机作业并把控制交回集卡 */
  private stopWork(w: CraneWork): void {
    w.stop();
    this.g.setActive(this.g.truck);
    this.lastWork = w === this.rsWork ? 'rs' : 'gantry';
    this.g.events.emit('crane:done', { machine: this.lastWork });
  }

  /** 菜单操作打断当前作业：吊具上的箱子放回原位 */
  leaveWork(): void {
    const w = this.currentWork();
    if (!w) return;
    w.abort();
    this.stopWork(w);
  }

  private openMenu(): void {
    this.menuOpen = true;
    this.menu.show(this.menuHtml());
  }

  private closeMenu(): void {
    this.menuOpen = false;
    this.menu.hide();
  }

  private menuHtml(): string {
    if (this.state === 'TO_IN_LANE') {
      return '<h2>作业菜单</h2><div class="choice">T　传送到进场通道前</div>'
        + '<div class="choice">X　放弃本单</div><div class="hint">按对应按键选择，M 关闭菜单</div>';
    }
    const n = (m: string): number => this.log?.ops.filter((o) => o.machine === m).length ?? 0;
    const w = this.currentWork();
    const cur = w ? `<div class="menu-note">当前：${w.name}作业，已完成 ${w.completed}/${w.total} 次。选择其他目的地会结束当前作业，吊具上的箱子会放回原位。</div>` : '';
    const item = (d: Dest, key: string, text: string): string =>
      `<div class="choice${d === this.dest ? ' on' : ''}">${key}　${text}${d === this.dest ? '（当前目的地）' : ''}</div>`;
    return `<h2>作业菜单</h2>${cur}`
      + item('rs', '1', `前往正面吊作业区（本单已吊装 ${n('正面吊')} 次）`)
      + item('gantry', '2', `前往龙门吊作业区（本单已吊装 ${n('龙门吊')} 次）`)
      + item('out', '3', '前往出场通道')
      + `<div class="choice">T　直接传送到当前目的地：${DEST_NAMES[this.dest]}</div>`
      + '<div class="choice">X　放弃本单，回到门前广场</div>'
      + '<div class="hint">按对应按键选择，M 关闭菜单</div>';
  }

  private handleMenu(): void {
    const i = this.g.input;
    if (i.wasPressed('KeyM', 'Escape')) return this.closeMenu();
    if (i.wasPressed('KeyX')) { this.closeMenu(); return this.abandon(); }
    if (i.wasPressed('KeyT')) { this.closeMenu(); return this.teleport(); }
    if (this.state === 'TO_IN_LANE') return;
    const keys: [string, Dest][] = [['1', 'rs'], ['2', 'gantry'], ['3', 'out']];
    for (const [k, d] of keys) {
      if (i.wasPressed(`Digit${k}`, `Numpad${k}`)) {
        this.closeMenu();
        this.chooseDest(d);
        return;
      }
    }
  }

  private chooseDest(d: Dest): void {
    const w = this.currentWork();
    // 选的就是正在作业的吊机：继续作业
    if (w && ((d === 'rs' && w === this.rsWork) || (d === 'gantry' && w === this.gantryWork))) return;
    this.leaveWork();
    this.dest = d;
    this.enter('YARD');
    this.g.hud.banner(`目的地已改为：${DEST_NAMES[d]}`);
  }

  private teleport(): void {
    const t = this.g.truck;
    if (this.state === 'TO_IN_LANE') {
      t.setPose(TELEPORTS.inLane);
      return;
    }
    this.leaveWork();
    t.setPose(TELEPORTS[this.dest]);
    if (this.dest !== 'out') this.place = this.dest;
    this.enter('YARD');
    this.g.hud.banner(`已传送到${DEST_NAMES[this.dest]}`, 'ok');
  }

  private abandon(): void {
    this.leaveWork();
    this.g.truck.setPose({ x: -45, z: -4.5, yaw: Math.PI });
    this.needLeaveZone = true;
    this.enter('FREE_DRIVE');
    this.g.hud.banner('已放弃本单，集卡回到门前广场', 'warn');
  }

  /** 箱中心是否停在停车框内并停稳；show 为当前目的地的停车框（显示提示） */
  private parked(k: 'rs' | 'gantry', dt: number): boolean {
    const box = STOP_BOXES[k];
    const c = this.showBox(box, this.dest === k);
    const t = this.g.truck;
    this.still[k] = c.ok && Math.abs(t.speed) < CONFIG.park.speed ? this.still[k] + dt : 0;
    return this.still[k] >= CONFIG.park.hold;
  }

  /** 检查停车框；show 时更新框的颜色和提示 */
  private showBox(box: StopBox, show: boolean): BoxCheck {
    const t = this.g.truck;
    const [cx, cz] = t.deckCenter();
    const c = checkBox(box, cx, cz, t.yaw, CONFIG.park.yaw);
    if (show) {
      this.guide.setAligned(c.ok);
      const near = Math.hypot(cx - box.x, cz - box.z) < 18;
      this.hint = !near ? '' : !c.ok ? boxHint(box, c) : Math.abs(t.speed) >= CONFIG.park.speed ? '已进入停车位，请停车' : '';
    }
    return c;
  }

  update(dt: number): void {
    const g = this.g, t = g.truck, input = g.input;
    this.guide.update(g.time);
    if (this.menuOpen) {
      this.handleMenu();
      this.refreshPanel();
      return;
    }
    if (input.wasPressed('KeyM') && MENU_STATES.includes(this.state)) {
      this.openMenu();
      this.refreshPanel();
      return;
    }
    const [cx, cz] = t.deckCenter();
    const inZone = cx > TRIGGER_ZONE.x0 && cx < TRIGGER_ZONE.x1 && cz > TRIGGER_ZONE.z0 && cz < TRIGGER_ZONE.z1;
    switch (this.state) {
      case 'FREE_DRIVE':
        if (!inZone) this.needLeaveZone = false;
        else if (!this.needLeaveZone && Math.cos(t.yaw) > 0.3) this.enter('TASK_BRIEF');
        break;
      case 'TASK_BRIEF':
        if (input.wasPressed('Enter', 'NumpadEnter')) this.enter('TO_IN_LANE');
        break;
      case 'IN_LANE_SCAN':
      case 'OUT_LANE_SCAN':
        this.showBox(this.state === 'IN_LANE_SCAN' ? STOP_BOXES.inLane : STOP_BOXES.outLane, true);
        break;
      case 'YARD':
        // 两个作业区的停车位都有效，停进哪个就开始哪台吊机的作业
        if (this.parked('rs', dt)) this.enter('OPERATE_RS');
        else if (this.parked('gantry', dt)) this.enter('OPERATE_GANTRY');
        else if ((this.routeTimer -= dt) <= 0) {
          this.routeTimer = 1.5;
          this.updateRoute();
        }
        break;
      case 'OPERATE_RS':
      case 'OPERATE_GANTRY': {
        const w = this.currentWork();
        if (!w) {
          this.lastWork = this.state === 'OPERATE_RS' ? 'rs' : 'gantry';
          this.enter('CHOICE');
          break;
        }
        if (input.wasPressed('Tab')) g.setActive(g.active === t ? w.machine : t);
        w.update(dt);
        if (w.done) {
          this.stopWork(w);
          this.enter('CHOICE');
        }
        break;
      }
      case 'CHOICE':
        if (input.wasPressed('Digit1', 'Numpad1')) {
          this.dest = this.lastWork === 'rs' ? 'gantry' : 'rs';
          this.enter('YARD');
        }
        if (input.wasPressed('Digit2', 'Numpad2')) {
          this.dest = 'out';
          this.enter('YARD');
        }
        break;
      case 'SUMMARY':
        if (input.wasPressed('Enter', 'NumpadEnter')) {
          this.needLeaveZone = true;
          this.enter('FREE_DRIVE');
        }
        break;
    }
    this.refreshPanel();
  }

  private instruction(): string {
    const w = this.currentWork();
    switch (this.state) {
      case 'FREE_DRIVE': return '自由行驶中。驶入智能货场门前广场即可领取作业任务。';
      case 'TASK_BRIEF': return '查看作业单，按 Enter 开始。';
      case 'TO_IN_LANE': return '沿地面箭头驶入进场通道（右侧通道）。按 M 可传送到通道前。';
      case 'IN_LANE_SCAN':
      case 'OUT_LANE_SCAN': return '通道内限速 15 km/h，AI 摄像头正在识别。车停进黄色框内（变绿即可）并停稳。';
      case 'IN_GATE_RESULT':
      case 'OUT_GATE_RESULT': return this.gateOpen ? '道闸已抬起，请驶出通道。' : '识别完成，等待道闸抬起…';
      case 'YARD':
        return `前往${DEST_NAMES[this.dest]}${this.dest === 'out' ? '，驶入出场通道' : '，车停进黄色框内（变绿即可）并停稳'}。按 M 打开作业菜单（更换目的地 / 传送 / 放弃）。`;
      case 'OPERATE_RS':
      case 'OPERATE_GANTRY':
        return w ? `${w.name}作业 ${w.progress}：${w.instruction()}${this.g.active === this.g.truck ? '（按 Tab 切换到吊机）' : ''}。按 M 可结束作业或换去其他作业区。` : '';
      case 'CHOICE': return '选择下一步：1 前往另一个作业区，2 直接出场。';
      case 'SUMMARY': return '作业完成，查看作业汇总。';
    }
  }

  private refreshPanel(): void {
    const g = this.g, s = this.state, log = this.log;
    let warn = this.hint;
    if (s === 'YARD' && this.guide.points.length > 1 && this.guide.distanceTo(g.truck.x, g.truck.z) > 15) warn = '已偏离路线，可按地面箭头行驶，或按 M 传送';
    const ops = (m: string): number => log?.ops.filter((o) => o.machine === m).length ?? 0;
    const active = (d: Dest): boolean => s === 'YARD' && this.dest === d;
    const steps: StepView[] = log ? [
      { label: '进场识别', state: log.gateIn ? 'done' : ['TASK_BRIEF', 'TO_IN_LANE', 'IN_LANE_SCAN', 'IN_GATE_RESULT'].includes(s) ? 'active' : 'todo' },
      { label: `正面吊作业（已吊装 ${ops('正面吊')} 次）`, state: s === 'OPERATE_RS' || active('rs') ? 'active' : ops('正面吊') >= CONFIG.RS_OPS ? 'done' : 'todo' },
      { label: `龙门吊作业（可选，已吊装 ${ops('龙门吊')} 次）`, state: s === 'OPERATE_GANTRY' || active('gantry') ? 'active' : ops('龙门吊') >= CONFIG.GANTRY_OPS ? 'done' : 'todo' },
      { label: '出场识别', state: log.gateOut ? 'done' : s === 'OUT_LANE_SCAN' || s === 'OUT_GATE_RESULT' || active('out') ? 'active' : 'todo' },
    ] : [];
    g.hud.setTask(log?.taskNo ?? null, steps, this.instruction(), warn);
  }

  /** 小地图所需的当前路线与目标点 */
  mapInfo(): { route: XZ[]; stop: XZ | null } {
    const goal = this.currentWork()?.goal();
    if (goal) return { route: [], stop: goal };
    const st = this.guide.stop;
    return { route: this.guide.points, stop: st ? [st.x, st.z] : null };
  }
}
