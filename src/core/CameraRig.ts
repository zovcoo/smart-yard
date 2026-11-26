import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { damp } from './util';

export type ViewMode = 'chase' | 'cab' | 'top' | 'orbit';

/** 相机跟随的对象需要提供的视角参数 */
export interface CameraSubject {
  /** 跟随目标点（世界坐标） */
  focus(out: THREE.Vector3): THREE.Vector3;
  /** 跟随视角下相机的期望位置 */
  chasePosition(out: THREE.Vector3): THREE.Vector3;
  /** 驾驶室视角：相机位置与注视点 */
  cabView(pos: THREE.Vector3, look: THREE.Vector3): void;
  /** 可选：俯视视角（吊机对位用） */
  topView?(pos: THREE.Vector3, look: THREE.Vector3): void;
}

const VIEW_NAMES: Record<ViewMode, string> = { chase: '跟随视角', cab: '驾驶室视角', top: '俯视视角', orbit: '自由视角（鼠标拖动）' };

export class CameraRig {
  mode: ViewMode = 'chase';
  private orbit: OrbitControls;
  private subject: CameraSubject | null = null;
  private tmpPos = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();
  private lookAt = new THREE.Vector3();
  private snap = true;

  constructor(readonly camera: THREE.PerspectiveCamera, dom: HTMLElement) {
    this.orbit = new OrbitControls(camera, dom);
    this.orbit.enabled = false;
    this.orbit.enableDamping = true;
    this.orbit.maxPolarAngle = Math.PI * 0.48;
    this.orbit.minDistance = 6;
    this.orbit.maxDistance = 160;
  }

  get modeName(): string {
    return VIEW_NAMES[this.mode];
  }

  follow(subject: CameraSubject): void {
    this.subject = subject;
    if (this.mode === 'top' && !subject.topView) this.mode = 'chase';
    this.snap = true;
  }

  cycle(): void {
    const order: ViewMode[] = this.subject?.topView ? ['chase', 'cab', 'top', 'orbit'] : ['chase', 'cab', 'orbit'];
    const i = order.indexOf(this.mode);
    this.setMode(order[(i + 1) % order.length]);
  }

  setMode(mode: ViewMode): void {
    this.mode = mode;
    this.orbit.enabled = mode === 'orbit';
    if (mode === 'orbit' && this.subject) {
      this.subject.focus(this.orbit.target);
    }
    this.snap = true;
  }

  update(dt: number): void {
    const s = this.subject;
    if (!s) return;
    const cam = this.camera;
    if (this.mode === 'orbit') {
      const prev = this.orbit.target.clone();
      s.focus(this.orbit.target);
      cam.position.add(this.orbit.target.clone().sub(prev));
      this.orbit.update();
      return;
    }
    if (this.mode === 'cab') {
      s.cabView(cam.position, this.lookAt);
      cam.lookAt(this.lookAt);
      return;
    }
    if (this.mode === 'top' && s.topView) s.topView(this.tmpPos, this.tmpLook);
    else {
      s.chasePosition(this.tmpPos);
      s.focus(this.tmpLook);
    }
    if (this.snap) {
      cam.position.copy(this.tmpPos);
      this.lookAt.copy(this.tmpLook);
      this.snap = false;
    } else {
      cam.position.lerp(this.tmpPos, damp(4, dt));
      this.lookAt.lerp(this.tmpLook, damp(8, dt));
    }
    cam.lookAt(this.lookAt);
  }
}
