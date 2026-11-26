import { isValidContainerNo, formatContainerNo } from '../data/iso6346';
import type { TargetKind } from '../vision/targets';
import { el, esc } from './Hud';

export interface ToastInput {
  /** 同一 key 的结果合并到一张卡片（例如多路相机读到同一个箱号） */
  key: string;
  kind: TargetKind;
  cam: string;
  text: string;
  conf: number;
  sub?: string;
}

const TITLES: Record<TargetKind, string> = { container: '箱号识别', plate: '车牌识别', wagon: '车号识别', damage: '箱损检测' };
const TTL = 6;
const MAX = 4;

interface Card { el: HTMLElement; img: HTMLImageElement; cams: Set<string>; conf: number; text: string; ttl: number }

/** 屏幕上方的 AI 识别结果卡片流 */
export class RecognitionToasts {
  private root: HTMLElement;
  private cards = new Map<string, Card>();

  constructor(parent: HTMLElement) {
    this.root = el('div', 'toasts', parent);
  }

  push(t: ToastInput): void {
    let c = this.cards.get(t.key);
    if (!c) {
      const node = document.createElement('div');
      node.className = `toast kind-${t.kind}`;
      this.root.prepend(node);
      c = { el: node, img: document.createElement('img'), cams: new Set(), conf: 0, text: '', ttl: TTL };
      this.cards.set(t.key, c);
      while (this.cards.size > MAX) this.drop(this.cards.keys().next().value!);
    }
    c.cams.add(t.cam);
    if (t.conf >= c.conf) {
      c.conf = t.conf;
      c.text = t.text;
    }
    c.ttl = TTL;
    const shown = t.kind === 'container' && c.text.length === 11 ? formatContainerNo(c.text) : c.text;
    const check = t.kind === 'container' ? (isValidContainerNo(c.text) ? '<b class="ok">✓ 校验通过</b>' : '<b class="bad">校验失败</b>') : '';
    const src = c.img.src;
    c.el.innerHTML = `<div class="ti"></div><div class="tb">`
      + `<div class="tt">${TITLES[t.kind]}<span>${esc([...c.cams].join(' / '))}${c.cams.size > 1 ? ` · ${c.cams.size} 路一致` : ''}</span></div>`
      + `<div class="tv">${esc(shown)}</div>`
      + (t.sub ? `<div class="ts">${esc(t.sub)}</div>` : '')
      + `<div class="tc"><div class="bar"><i style="width:${(c.conf * 100).toFixed(1)}%"></i></div><em>${(c.conf * 100).toFixed(1)}%</em>${check}</div></div>`;
    c.el.querySelector('.ti')!.appendChild(c.img);
    if (src) c.img.src = src;
    c.el.classList.remove('flash');
    void c.el.offsetWidth;
    c.el.classList.add('flash');
  }

  /** 截图生成后补上缩略图 */
  setImage(key: string, url: string): void {
    const c = this.cards.get(key);
    if (c) c.img.src = url;
  }

  /** 大幅结果展示期间暂时隐藏 */
  setHidden(hidden: boolean): void {
    this.root.style.visibility = hidden ? 'hidden' : '';
  }

  private drop(key: string): void {
    this.cards.get(key)?.el.remove();
    this.cards.delete(key);
  }

  update(dt: number): void {
    for (const [k, c] of this.cards) {
      c.ttl -= dt;
      if (c.ttl < 0.6) c.el.classList.add('out');
      if (c.ttl <= 0) this.drop(k);
    }
  }
}
