import * as THREE from 'three';
import type { Game } from '../core/Game';
import { el } from '../ui/Hud';
import { Dest, Place, TELEPORTS } from '../task/routes';
import type { TaskState } from '../task/TaskManager';
import { Pose2, SPAWN } from '../world/layout';

const JUMPS: Record<string, { state: TaskState; pose: Pose2; label: string; dest?: Dest; place?: Place }> = {
  F1: { state: 'FREE_DRIVE', pose: SPAWN, label: '自由行驶' },
  F2: { state: 'TO_IN_LANE', pose: { x: -45, z: 4.5, yaw: 0 }, label: '驶入进场通道' },
  F3: { state: 'YARD', pose: { x: 50, z: 4.5, yaw: 0 }, label: '前往正面吊', dest: 'rs', place: 'in' },
  F4: { state: 'OPERATE_RS', pose: TELEPORTS.rs, label: '正面吊作业' },
  F5: { state: 'OPERATE_GANTRY', pose: TELEPORTS.gantry, label: '龙门吊作业' },
  F6: { state: 'YARD', pose: { x: 100, z: -3.5, yaw: Math.PI }, label: '驶入出场通道', dest: 'out', place: 'rs' },
};

/** ?debug=1：FPS/状态面板、F1–F6 跳阶段、F8 显示碰撞盒 */
export class Debug {
  private panel: HTMLElement;
  private boxes = new THREE.Group();

  constructor(private g: Game) {
    this.panel = el('div', 'panel debug', g.hud.root);
    g.scene.add(this.boxes);
    this.boxes.visible = false;
    g.onPostUpdate(() => this.update());
  }

  jump(key: string): void {
    const j = JUMPS[key];
    if (!j) return;
    const g = this.g, task = g.task;
    g.autopilot.stop();
    task.leaveWork();
    if (j.state !== 'FREE_DRIVE' && !task.log) task.enter('TASK_BRIEF');
    g.truck.setPose(j.pose);
    g.setActive(g.truck);
    if (j.dest) task.dest = j.dest;
    if (j.place) task.place = j.place;
    task.enter(j.state);
  }

  private update(): void {
    const g = this.g;
    for (const k of Object.keys(JUMPS)) if (g.input.wasPressed(k)) this.jump(k);
    if (g.input.wasPressed('F8')) {
      this.boxes.visible = !this.boxes.visible;
      if (this.boxes.visible) this.drawColliders();
    }
    const t = g.truck;
    this.panel.textContent = `FPS ${g.fps.toFixed(0)} | ${g.task.state} | 集卡 (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) ${(t.yaw * 57.3).toFixed(0)}° `
      + `| ${Object.entries(JUMPS).map(([k, j]) => `${k} ${j.label}`).join(' · ')} · F8 碰撞盒`;
  }

  private drawColliders(): void {
    this.boxes.clear();
    const m = new THREE.LineBasicMaterial({ color: 0xff00ff });
    for (const [, e] of this.g.colliders.all()) {
      const o = e.obb;
      const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(o.hx * 2, 1.5, o.hz * 2));
      const l = new THREE.LineSegments(geo, m);
      l.position.set(o.cx, 0.75, o.cz);
      l.rotation.y = o.yaw;
      this.boxes.add(l);
    }
  }
}
