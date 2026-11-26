import { FACE_NAMES } from '../data/generators';
import { formatContainerNo } from '../data/iso6346';
import type { Input } from '../core/Input';
import type { GateRecord } from '../task/TaskLog';
import { el, esc } from './Hud';

const SHOW_SECONDS = 9;

const pct = (c: number): string => `${(c * 100).toFixed(1)}%`;
const img = (url: string | undefined): string => (url ? `<img src="${url}">` : '<div class="sc-wait">截图生成中…</div>');

/** 门禁停车后的大幅识别结果展示（几秒后自动收起，Enter 立即关闭） */
export class GateShowcase {
  private wrap: HTMLElement;
  private box: HTMLElement;
  private rec: GateRecord | null = null;
  private timer = 0;
  private elapsed = 0;
  private last = '';

  constructor(parent: HTMLElement) {
    this.wrap = el('div', 'showcase-wrap', parent);
    this.box = el('div', 'showcase', this.wrap);
    this.wrap.style.display = 'none';
  }

  get visible(): boolean { return !!this.rec; }

  show(rec: GateRecord, elapsed: number): void {
    this.rec = rec;
    this.elapsed = elapsed;
    this.timer = SHOW_SECONDS;
    this.last = '';
    this.render();
    this.wrap.style.display = '';
    this.box.classList.remove('in');
    void this.box.offsetWidth;
    this.box.classList.add('in');
  }

  hide(): void {
    this.rec = null;
    this.wrap.style.display = 'none';
  }

  update(dt: number, input: Input): void {
    if (!this.rec) return;
    this.timer -= dt;
    if (this.timer <= 0 || input.wasPressed('Enter', 'NumpadEnter')) {
      this.hide();
      return;
    }
    this.render();
  }

  private render(): void {
    const r = this.rec!, f = r.fusion, crops = r.crops;
    const plate = f.plate
      ? `<div class="sc-item k-plate">${img(crops.plate)}<div><div class="sc-k">车牌识别 · ${esc(f.plate.cam)}</div>`
        + `<div class="sc-v">${esc(f.plate.text)}</div><div class="sc-c">置信度 ${pct(f.plate.conf)}</div></div></div>`
      : '<div class="sc-item k-plate"><div class="sc-wait">车牌未识别</div></div>';
    const agree = r.camNos.filter((c) => c.text && f.container && c.text === f.container.text).length;
    const ctn = !r.hasContainer
      ? '<div class="sc-item k-container"><div><div class="sc-k">箱号识别</div><div class="sc-v">空车</div></div></div>'
      : f.container
        ? `<div class="sc-item k-container">${img(crops.container)}<div><div class="sc-k">箱号识别 · ${agree}/${r.camNos.length} 路相机一致</div>`
          + `<div class="sc-v">${esc(formatContainerNo(f.container.text))}</div>`
          + `<div class="sc-c">置信度 ${pct(f.container.conf)} · 箱型 ${esc(r.sizeType ?? '')} · `
          + `${f.container.checkOk ? '<b class="ok">ISO 6346 校验通过</b>' : '<b class="bad">校验失败</b>'}</div></div></div>`
        : '<div class="sc-item k-container"><div class="sc-wait">箱号未识别</div></div>';
    const dmg = f.damages.length
      ? f.damages.map((d) => `<div class="sc-dmg">${img(crops[`dmg:${d.id}`])}<div>${esc(d.text)}<br><small>${pct(d.conf)} · ${esc(d.cams.join('/'))}</small></div></div>`).join('')
      : '<div class="sc-dmg none">未检出箱损</div>';
    const unc = f.uncoveredFaces.length ? `未覆盖面：${f.uncoveredFaces.map((x) => FACE_NAMES[x]).join('、')}（该面箱损无法检出）· ` : '';
    const html = `<div class="sc-head"><span class="sc-tag">AI 智能识别</span>${esc(r.laneName)}`
      + `<em>${r.camNos.length} 路相机 · 识别耗时 ${this.elapsed.toFixed(1)} s</em></div>`
      + `<div class="sc-row">${plate}${ctn}</div>`
      + `<div class="sc-sub">箱损检测（${f.damages.length} 处）</div><div class="sc-dmgs">${dmg}</div>`
      + `<div class="sc-sub">侧面全景拼图（线扫，已标注识别区域）</div><img class="sc-pano" src="${r.panorama}">`
      + `<div class="sc-foot">${esc(unc)}${f.manualReview ? '识别不完整，人工复核后放行' : '识别完成，道闸即将抬起'} · Enter 关闭</div>`;
    if (html !== this.last) {
      this.box.innerHTML = html;
      this.last = html;
    }
  }
}
