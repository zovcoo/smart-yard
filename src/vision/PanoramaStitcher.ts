import * as THREE from 'three';
import { TRUCK } from '../world/layout';

/** 全景图上的标注框：x 为集卡局部坐标（沿车长），y 为世界高度 */
export interface PanoBox { x0: number; x1: number; y0: number; y1: number; color: string; label: string }

const STRIP_W = 32;
const H = 256;

/** 像素列数换算：位移 / 每像素对应的米数，保留小数余量。导出供单测。 */
export function stripColumns(acc: number, displacement: number, metersPerPx: number): { n: number; acc: number } {
  if (displacement > 0) acc += displacement / metersPerPx;
  let n = Math.floor(acc);
  acc -= n;
  if (n > STRIP_W) {
    n = STRIP_W;
    acc = 0;
  }
  return { n, acc };
}

/**
 * 线扫拼图：侧相机配一个窄条 RenderTarget，车辆经过时每帧读取中间若干列，
 * 从右往左拼入全景画布。车辆在画面中向右移动，所以本帧越过中线的点位于 [中线, 中线+n)。
 */
export class PanoramaStitcher {
  readonly canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private rt: THREE.WebGLRenderTarget;
  private cam: THREE.PerspectiveCamera;
  private buf = new Uint8Array(STRIP_W * H * 4);
  private cursor = 0;
  private uMax = -Infinity;
  private acc = 0;
  /** 每次写入的列块：起始列、列数、扫描线处的车身局部 x */
  private blocks: { c0: number; n: number; xs: number }[] = [];
  private mpp = 0.0185;
  private eyeY: number;
  state: 'idle' | 'capturing' | 'done' = 'idle';

  constructor(fov: number, pos: THREE.Vector3, lookAt: THREE.Vector3) {
    this.canvas.width = 1200;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.rt = new THREE.WebGLRenderTarget(STRIP_W, H);
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;
    this.cam = new THREE.PerspectiveCamera(fov, STRIP_W / H, 0.2, 30);
    this.eyeY = pos.y;
    this.cam.position.copy(pos);
    this.cam.lookAt(lookAt);
    this.cam.updateMatrixWorld();
    this.clear();
  }

  private clear(): void {
    this.ctx.fillStyle = '#05080b';
    this.ctx.fillRect(0, 0, this.canvas.width, H);
    this.cursor = this.canvas.width;
    this.uMax = -Infinity;
    this.acc = 0;
    this.blocks = [];
  }

  begin(): void {
    this.clear();
    this.state = 'capturing';
  }

  /**
   * frontU/rearU：车头、车尾在车道上的位置；camU：相机所在 u；planeDist：相机到车身侧面的距离
   */
  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, frontU: number, rearU: number, camU: number, planeDist: number): void {
    if (this.state !== 'capturing') return;
    if (frontU < camU - 0.6) return;
    if (rearU > camU + 0.6 || this.cursor <= 0) {
      this.state = 'done';
      return;
    }
    if (this.uMax === -Infinity) this.uMax = frontU;
    const mpp = (2 * planeDist * Math.tan(THREE.MathUtils.degToRad(this.cam.fov) / 2)) / H;
    const r = stripColumns(this.acc, frontU - this.uMax, mpp);
    this.uMax = Math.max(this.uMax, frontU);
    this.acc = r.acc;
    const n = Math.min(r.n, this.cursor);
    if (n <= 0) return;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, this.cam);
    const c = STRIP_W / 2;
    renderer.readRenderTargetPixels(this.rt, c, 0, n, H, this.buf);
    const img = this.ctx.createImageData(n, H);
    for (let y = 0; y < H; y++) {
      const src = (H - 1 - y) * n * 4;
      img.data.set(this.buf.subarray(src, src + n * 4), y * n * 4);
    }
    this.cursor -= n;
    this.ctx.putImageData(img, this.cursor, 0);
    this.mpp = mpp;
    this.blocks.push({ c0: this.cursor, n, xs: TRUCK.front - (frontU - camU) });
  }

  private colFor(x: number): number | null {
    if (!this.blocks.length) return null;
    const b = this.blocks.find((k) => x >= k.xs && x <= k.xs + k.n * this.mpp)
      ?? this.blocks.reduce((p, k) => (Math.abs(k.xs - x) < Math.abs(p.xs - x) ? k : p));
    return b.c0 + (x - b.xs) / this.mpp;
  }

  private rowFor(y: number): number {
    return H / 2 - (y - this.eyeY) / this.mpp;
  }

  /** 裁剪后的全景图，并画上识别框 */
  annotated(boxes: PanoBox[]): HTMLCanvasElement {
    const out = this.cropped();
    const g = out.getContext('2d')!;
    for (const b of boxes) {
      const ca = this.colFor(b.x0), cb = this.colFor(b.x1);
      if (ca === null || cb === null) continue;
      const x = Math.min(ca, cb) - this.cursor - 4, w = Math.abs(cb - ca) + 8;
      const y = this.rowFor(b.y1) - 4, h = this.rowFor(b.y0) - this.rowFor(b.y1) + 8;
      g.strokeStyle = b.color;
      g.lineWidth = 3;
      g.strokeRect(x, y, w, h);
      g.font = 'bold 15px "PingFang SC","Microsoft YaHei",sans-serif';
      const tw = g.measureText(b.label).width + 10;
      const ly = y > 22 ? y - 21 : y + h + 2;
      g.fillStyle = 'rgba(0,0,0,0.7)';
      g.fillRect(x, ly, tw, 19);
      g.fillStyle = b.color;
      g.fillText(b.label, x + 5, ly + 15);
    }
    return out;
  }

  /** 已拼接部分（裁掉左侧空白） */
  cropped(): HTMLCanvasElement {
    const w = Math.max(1, this.canvas.width - this.cursor);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = H;
    out.getContext('2d')!.drawImage(this.canvas, this.cursor, 0, w, H, 0, 0, w, H);
    return out;
  }
}
