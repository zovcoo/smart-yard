import * as THREE from 'three';
import type { VisionCamera } from './VisionCamera';

const FEED_INTERVAL = 1 / 15;
const MAX_PER_FRAME = 2;

/**
 * 监控画面合成：各路相机轮询渲染到 RT，再用正交场景把 RT 贴到 DOM 格子的屏幕位置。
 * DOM 格子本身透明，只负责布局、标签和识别框。
 */
export class FeedCompositor {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private slots: { vcam: VisionCamera; el: HTMLElement; quad: THREE.Mesh }[] = [];
  private backing: THREE.Mesh;
  private backingEl: HTMLElement | null = null;
  private geo = new THREE.PlaneGeometry(1, 1);

  constructor() {
    this.backing = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: 0x0b141d, depthTest: false }));
    this.backing.renderOrder = -1;
    this.scene.add(this.backing);
  }

  /** 设置当前显示的画面；backingEl 为整个监控面板（画一块深色底） */
  setSlots(list: { vcam: VisionCamera; el: HTMLElement }[], backingEl: HTMLElement | null): void {
    for (const s of this.slots) {
      s.vcam.active = false;
      this.scene.remove(s.quad);
      (s.quad.material as THREE.Material).dispose();
    }
    this.slots = list.map(({ vcam, el }) => {
      vcam.active = true;
      const quad = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ map: vcam.rt.texture, depthTest: false }));
      this.scene.add(quad);
      return { vcam, el, quad };
    });
    this.backingEl = backingEl;
  }

  /** 主渲染之前：挑最久未更新的画面重新渲染 */
  renderFeeds(renderer: THREE.WebGLRenderer, scene: THREE.Scene, now: number): void {
    const due = this.slots
      .filter((s) => now - s.vcam.lastRender >= FEED_INTERVAL)
      .sort((a, b) => a.vcam.lastRender - b.vcam.lastRender)
      .slice(0, MAX_PER_FRAME);
    for (const s of due) s.vcam.render(renderer, scene, now);
  }

  /** 主渲染之后：把画面画到格子位置 */
  overlay(renderer: THREE.WebGLRenderer): void {
    if (!this.slots.length) return;
    const W = window.innerWidth, H = window.innerHeight;
    this.camera.right = W;
    this.camera.top = H;
    this.camera.updateProjectionMatrix();
    const place = (m: THREE.Mesh, el: HTMLElement): void => {
      const r = el.getBoundingClientRect();
      m.visible = r.width > 0;
      m.position.set(r.left + r.width / 2, H - (r.top + r.height / 2), 0);
      m.scale.set(r.width, r.height, 1);
    };
    this.backing.visible = !!this.backingEl;
    if (this.backingEl) place(this.backing, this.backingEl);
    for (const s of this.slots) place(s.quad, s.el);
    renderer.setRenderTarget(null);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
