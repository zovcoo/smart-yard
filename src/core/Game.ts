import * as THREE from 'three';
import { makeRng, Rng } from '../data/rng';
import { Autopilot } from '../debug/Autopilot';
import { Debug } from '../debug/Debug';
import { TaskManager } from '../task/TaskManager';
import { Minimap } from '../ui/Minimap';
import { makeContainerSpec, makeDamage, makePlate } from '../data/generators';
import { Container } from '../entities/Container';
import { GantryCrane } from '../entities/GantryCrane';
import { ReachStacker } from '../entities/ReachStacker';
import { Truck } from '../entities/Truck';
import { CraneOps } from '../task/CraneOps';
import { GANTRY_TEMPLATE, RS_TEMPLATE } from '../task/opsPlanner';
import { CameraMonitor } from '../ui/CameraMonitor';
import { Hud } from '../ui/Hud';
import { ResultPanel } from '../ui/ResultPanel';
import { GateShowcase } from '../ui/GateShowcase';
import { RecognitionToasts } from '../ui/RecognitionToasts';
import { FeedCompositor } from '../vision/FeedCompositor';
import { RecognitionFx } from '../vision/RecognitionFx';
import { SnapshotQueue } from '../vision/Snapshot';
import { GateSystem } from '../vision/GateSystem';
import { Gate } from '../world/Gate';
import { buildGround } from '../world/Ground';
import { RS_ZONE, SPAWN, STACK_A } from '../world/layout';
import { buildRail, Train } from '../world/Rail';
import { LandingSurface, Stacks } from '../world/Stacks';
import { buildYards, Yards } from '../world/Yards';
import { CameraRig } from './CameraRig';
import { ColliderWorld, obbOverlap } from './collision';
import { EventBus } from './EventBus';
import { GameEvents } from './events';
import { Input } from './Input';
import { Machine } from './Machine';

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly rig: CameraRig;
  readonly input = new Input();
  readonly colliders = new ColliderWorld();
  readonly hud = new Hud();
  readonly rng: Rng;
  readonly gate: Gate;
  readonly truck: Truck;
  readonly rs: ReachStacker;
  readonly gantry: GantryCrane;
  readonly truckSurface: LandingSurface;
  readonly stacks = new Stacks();
  readonly train: Train;
  readonly yards: Yards;
  readonly machines: Machine[] = [];
  readonly debug: boolean;
  readonly events = new EventBus<GameEvents>();
  readonly compositor = new FeedCompositor();
  readonly snapshots = new SnapshotQueue();
  readonly fx: RecognitionFx;
  readonly toasts: RecognitionToasts;
  readonly showcase: GateShowcase;
  readonly monitor: CameraMonitor;
  readonly resultPanel: ResultPanel;
  readonly gates: GateSystem;
  /** 参与遮挡判定的网格 */
  readonly occluders: THREE.Object3D[] = [];
  readonly autopilot: Autopilot;
  readonly task: TaskManager;
  readonly minimap: Minimap;
  active: Machine;
  time = 0;
  fps = 60;
  paused = false;
  private pauseEl: HTMLElement;
  private sun: THREE.DirectionalLight;
  private last = 0;
  private preUpdate: ((dt: number) => void)[] = [];
  private postUpdate: ((dt: number) => void)[] = [];
  private renderHooks: ((r: THREE.WebGLRenderer) => void)[] = [];
  private overlayHooks: ((r: THREE.WebGLRenderer) => void)[] = [];

  constructor(container: HTMLElement) {
    const params = new URLSearchParams(location.search);
    this.debug = params.has('debug');
    const seed = Number(params.get('seed') ?? Date.now() % 100000);
    this.rng = makeRng(seed);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: this.debug });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.autoClear = false;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 1500);
    // 图层 1：路线引导、高亮框等只给玩家看的辅助物
    this.camera.layers.enable(1);
    this.rig = new CameraRig(this.camera, this.renderer.domElement);

    this.scene.background = new THREE.Color(0xa9c8e6);
    this.scene.fog = new THREE.Fog(0xa9c8e6, 300, 1000);
    this.scene.add(new THREE.HemisphereLight(0xdfeaf5, 0x6b6550, 1.3));
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -70;
    sc.right = sc.top = 70;
    sc.near = 10;
    sc.far = 300;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);

    buildGround(this.scene, this.colliders, this.rng);
    this.gate = new Gate(this.scene, this.colliders);
    this.truck = new Truck(makePlate(this.rng));
    this.truck.setPose(SPAWN);
    this.scene.add(this.truck.group);
    this.train = buildRail(this.scene, this.colliders, this.stacks, this.rng);
    this.yards = buildYards(this.scene, this.stacks, this.colliders, this.train, this.rng);
    this.truckSurface = this.stacks.add(new LandingSurface('truck', 'truck', `集卡 ${this.truck.plate}`, 'NONE', 1));
    this.truck.deck.add(this.truckSurface.anchor);
    // 第一单的车载箱：右侧和箱顶有可见箱损，左侧箱损侧相机看不到
    const spec = makeContainerSpec(this.rng, 0);
    spec.damages = [makeDamage(this.rng, 'right', 'dent'), makeDamage(this.rng, 'roof', 'rust'), makeDamage(this.rng, 'left', 'hole')];
    this.truckSurface.push(new Container(spec));
    const truck = this.truck;
    this.stacks.obstacles.push({
      obb: () => ({ ...truck.obbAt(truck.x, truck.z, truck.yaw), cx: truck.x + Math.cos(truck.yaw) * 10.2, cz: truck.z - Math.sin(truck.yaw) * 10.2, hx: 1.25 }),
      top: () => 3.6,
    });
    this.rs = new ReachStacker(this.stacks, this.scene, RS_ZONE.start);
    this.rs.alignCheck = (o) => !this.colliders.hit(o, ['rs']);
    this.gantry = new GantryCrane(this.stacks, this.scene, this.colliders);
    this.machines.push(this.truck, this.rs, this.gantry);
    this.active = this.truck;
    this.rig.follow(this.truck);

    this.autopilot = new Autopilot(this.truck);
    this.onPreUpdate(() => this.autopilot.update());
    this.pauseEl = document.createElement('div');
    this.pauseEl.className = 'banner show';
    this.pauseEl.style.top = '45%';
    this.pauseEl.textContent = '已暂停 · 按 Esc 继续';
    this.pauseEl.style.display = 'none';
    this.hud.root.appendChild(this.pauseEl);
    this.events.on('crane:done', ({ machine }) => this.parkCrane(machine));
    this.monitor = new CameraMonitor(this.hud.root, this.compositor);
    this.resultPanel = new ResultPanel(this.hud.root);
    this.fx = new RecognitionFx(this.scene);
    this.toasts = new RecognitionToasts(this.hud.root);
    this.showcase = new GateShowcase(this.hud.root);
    this.onPostUpdate((dt) => {
      this.fx.update(this.time);
      this.toasts.update(dt);
      this.showcase.update(dt, this.input);
      this.toasts.setHidden(this.showcase.visible);
    });
    this.onRender((r) => this.snapshots.process(r, this.scene));
    this.onRender((r) => this.compositor.renderFeeds(r, this.scene, this.time));
    this.onOverlay((r) => this.compositor.overlay(r));
    this.onPostUpdate(() => this.monitor.update());
    this.gates = new GateSystem(this);
    this.minimap = new Minimap(this.hud.root);
    this.task = new TaskManager(this);
    this.task.rsWork = new CraneOps(this, {
      name: '正面吊', crane: this.rs, template: RS_TEMPLATE,
      surfaces: () => [this.truckSurface, ...this.yards.A.slice(0, STACK_A.reachable), ...this.train.surfaces.filter((w) => w.zone === 'RS')],
    });
    this.task.gantryWork = new CraneOps(this, {
      name: '龙门吊', crane: this.gantry, template: GANTRY_TEMPLATE,
      surfaces: () => [this.truckSurface, ...this.yards.B, ...this.train.surfaces.filter((w) => w.zone === 'GANTRY')],
    });
    this.onPreUpdate((dt) => this.task.update(dt));
    this.onPostUpdate(() => this.drawMinimap());
    if (this.debug) new Debug(this);
    this.scene.traverse((o) => { if (o.userData.occluder) this.occluders.push(o); });

    window.addEventListener('resize', () => this.resize());
  }

  /** 每帧在机械更新之前/之后执行 */
  onPreUpdate(fn: (dt: number) => void): void { this.preUpdate.push(fn); }
  onPostUpdate(fn: (dt: number) => void): void { this.postUpdate.push(fn); }
  /** 主渲染之前执行的离屏渲染（监控画面、线扫） */
  onRender(fn: (r: THREE.WebGLRenderer) => void): void { this.renderHooks.push(fn); }
  /** 主画面之上的叠加层 */
  onOverlay(fn: (r: THREE.WebGLRenderer) => void): void { this.overlayHooks.push(fn); }

  setActive(m: Machine): void {
    this.active = m;
    this.rig.follow(m);
  }

  start(): void {
    this.last = performance.now();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  private frame(t: number): void {
    const raw = Math.max(1e-3, (t - this.last) / 1000);
    const dt = Math.min(0.05, raw);
    this.last = t;
    this.fps += (1 / raw - this.fps) * 0.05;
    if (this.input.wasPressed('Escape') && !this.task.menuOpen) {
      this.paused = !this.paused;
      this.pauseEl.style.display = this.paused ? '' : 'none';
    }
    if (this.paused) {
      this.render();
      this.input.endFrame();
      return;
    }
    this.time += dt;
    if (this.input.wasPressed('KeyC')) this.rig.cycle();
    if (this.input.wasPressed('KeyH')) this.hud.toggleKeys();

    for (const fn of this.preUpdate) fn(dt);
    for (const m of this.machines) {
      // 未受控的机械注册为碰撞体
      m.colliderBoxes().forEach((b, i) => this.colliders.set(`${m.id}-${i}`, b, m !== this.active));
    }
    // 作业菜单打开时机械不接收按键
    const input = this.task.menuOpen ? null : this.input;
    for (const m of this.machines) m.update(dt, m === this.active ? input : null, this.colliders);
    this.gate.update(dt);
    this.stacks.syncColliders(this.colliders);
    for (const fn of this.postUpdate) fn(dt);
    this.rig.update(dt);

    const a = this.active;
    const limit = a === this.truck && this.truck.speedLimit < 11 ? `通道限速 ${Math.round(this.truck.speedLimit * 3.6)} km/h` : '';
    this.hud.setStatus(a.label, a.speedKmh(), this.rig.modeName, limit, a.keyHints());
    this.hud.update(dt);

    this.render();
    this.input.endFrame();
  }

  /** 作业结束后让吊机让出集卡的行驶通道 */
  private parkCrane(machine: 'rs' | 'gantry'): void {
    if (machine === 'gantry') {
      this.gantry.raiseTo = 12;
      return;
    }
    const corridor = { cx: 185, cz: -36, hx: 60, hz: 2.6, yaw: 0 };
    if (obbOverlap(this.rs.colliderBoxes()[0], corridor)) {
      this.rs.park(RS_ZONE.start);
      this.hud.banner('正面吊已回到待命位置', '', 2);
    }
  }

  private drawMinimap(): void {
    const f = this.active.focus(new THREE.Vector3());
    const { route, stop } = this.task.mapInfo();
    const t = this.truck;
    this.minimap.draw([f.x, f.z], route, stop, [
      { x: t.x, z: t.z, yaw: t.yaw, color: '#ff5d5d', arrow: true, label: '集卡' },
      { x: this.rs.x, z: this.rs.z, yaw: this.rs.yaw, color: '#ffb020', arrow: true, label: '正面吊' },
      { x: this.gantry.gx, z: this.gantry.tz, yaw: 0, color: '#3b82f6', label: '龙门吊' },
    ]);
  }

  private render(): void {
    const r = this.renderer;
    const focus = this.active.focus(new THREE.Vector3());
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).add(new THREE.Vector3(-60, 110, 45));
    r.shadowMap.needsUpdate = true;
    for (const fn of this.renderHooks) fn(r);
    r.setRenderTarget(null);
    r.clear();
    r.render(this.scene, this.camera);
    for (const fn of this.overlayHooks) fn(r);
  }

  private resize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}
