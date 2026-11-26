import * as THREE from 'three';
import type { RecognitionTarget } from './targets';
import type { VisionCamera } from './VisionCamera';

const RW = 512, RH = 224, W = 256, H = 112;

/**
 * 识别区域截图：从识别相机所在位置，用窄视场对准目标区域渲染一张小图，
 * 相当于高分辨率传感器上的裁剪。渲染放在 onRender 钩子里，每帧最多两张。
 */
export class SnapshotQueue {
  private rt = new THREE.WebGLRenderTarget(RW, RH);
  private cam = new THREE.PerspectiveCamera(20, RW / RH, 0.1, 120);
  private buf = new Uint8Array(RW * RH * 4);
  private tmp = document.createElement('canvas');
  private out = document.createElement('canvas');
  private queue: { vcam: VisionCamera; t: RecognitionTarget; cb: (url: string) => void }[] = [];

  constructor() {
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;
    this.tmp.width = RW;
    this.tmp.height = RH;
    this.out.width = W;
    this.out.height = H;
  }

  request(vcam: VisionCamera, t: RecognitionTarget, cb: (url: string) => void): void {
    this.queue.push({ vcam, t, cb });
  }

  process(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    for (const job of this.queue.splice(0, 2)) job.cb(this.shoot(renderer, scene, job.vcam, job.t));
  }

  private shoot(renderer: THREE.WebGLRenderer, scene: THREE.Scene, vcam: VisionCamera, t: RecognitionTarget): string {
    vcam.cam.updateWorldMatrix(true, false);
    t.owner.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3().setFromMatrixPosition(vcam.cam.matrixWorld);
    const wc = t.corners.map((c) => c.clone().applyMatrix4(t.owner.matrixWorld));
    const center = wc.reduce((s, c) => s.add(c), new THREE.Vector3()).multiplyScalar(1 / wc.length);
    const w = wc[1].distanceTo(wc[0]), h = wc[3].distanceTo(wc[0]);
    const d = Math.max(0.5, pos.distanceTo(center));
    const cam = this.cam;
    cam.position.copy(pos);
    cam.up.copy(wc[3].clone().sub(wc[0]).normalize());
    cam.lookAt(center);
    const half = Math.max(h, w / cam.aspect) * 0.72;
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half / d));
    cam.updateProjectionMatrix();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(this.rt, 0, 0, RW, RH, this.buf);
    const tctx = this.tmp.getContext('2d')!;
    const img = tctx.createImageData(RW, RH);
    for (let y = 0; y < RH; y++) img.data.set(this.buf.subarray((RH - 1 - y) * RW * 4, (RH - y) * RW * 4), y * RW * 4);
    tctx.putImageData(img, 0, 0);
    const octx = this.out.getContext('2d')!;
    octx.drawImage(this.tmp, 0, 0, W, H);
    return this.out.toDataURL('image/jpeg', 0.85);
  }
}
