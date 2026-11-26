import * as THREE from 'three';
import { CONFIG } from '../config';
import type { TargetKind } from './targets';

/** 场景中的一路识别摄像头：透视相机 + 监控画面 RenderTarget */
export class VisionCamera {
  readonly cam: THREE.PerspectiveCamera;
  readonly rt: THREE.WebGLRenderTarget;
  /** 是否在监控面板上渲染画面 */
  active = false;
  lastRender = -1;

  constructor(readonly name: string, fov: number, readonly kinds: TargetKind[], far = 220) {
    this.cam = new THREE.PerspectiveCamera(fov, CONFIG.feed.w / CONFIG.feed.h, 0.2, far);
    this.rt = new THREE.WebGLRenderTarget(CONFIG.feed.w, CONFIG.feed.h, { samples: 2 });
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;
  }

  /** 固定安装：位置、注视点、上方向 */
  mount(pos: THREE.Vector3, lookAt: THREE.Vector3, up = new THREE.Vector3(0, 1, 0)): this {
    this.cam.position.copy(pos);
    this.cam.up.copy(up);
    this.cam.lookAt(lookAt);
    this.cam.updateMatrixWorld();
    return this;
  }

  /** 焦距（虚拟传感器像素） */
  get focalPx(): number {
    return CONFIG.vision.sensorH / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov) / 2));
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, now: number): void {
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, this.cam);
    this.lastRender = now;
  }
}
