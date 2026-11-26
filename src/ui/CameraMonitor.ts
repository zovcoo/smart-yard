import type { CameraSession, TrackRecord } from '../vision/Recognizer';
import type { FeedCompositor } from '../vision/FeedCompositor';
import type { TargetKind } from '../vision/targets';
import type { VisionCamera } from '../vision/VisionCamera';
import { el, esc } from './Hud';

export interface MonitorFeed {
  vcam: VisionCamera;
  session: CameraSession | null;
  /** 需要突出显示的对象 id（箱号/车号）；其他目标只画细框 */
  focus?: () => (string | null)[];
}

const KIND_STYLE: Record<TargetKind, { color: string; name: string }> = {
  container: { color: '#00e5ff', name: '箱号' },
  plate: { color: '#ffd166', name: '车牌' },
  wagon: { color: '#b794f6', name: '车号' },
  damage: { color: '#ff5d5d', name: '箱损' },
};

/** 右下角监控面板：画面格子（由 FeedCompositor 绘制）+ 识别框 + 全景条 */
export class CameraMonitor {
  readonly root: HTMLElement;
  private head: HTMLElement;
  private grid: HTMLElement;
  private pano: HTMLElement;
  private slots: { feed: MonitorFeed; ctx: CanvasRenderingContext2D; w: number; h: number }[] = [];

  constructor(parent: HTMLElement, private compositor: FeedCompositor) {
    this.root = el('div', 'panel monitor', parent);
    this.root.style.background = 'transparent';
    this.head = el('h3', '', this.root);
    this.grid = el('div', 'grid', this.root);
    this.pano = el('div', 'pano', this.root);
    this.root.style.display = 'none';
  }

  show(title: string, feeds: MonitorFeed[], pano: HTMLCanvasElement | null, panoCaption = '侧面全景拼图（线扫）'): void {
    this.root.style.display = '';
    this.head.textContent = title;
    this.grid.innerHTML = '';
    this.slots = [];
    const dpr = Math.min(window.devicePixelRatio, 2);
    for (const f of feeds) {
      const slot = el('div', 'slot', this.grid);
      slot.style.background = 'transparent';
      el('div', 'label', slot, esc(f.vcam.name));
      el('div', 'rec', slot);
      const c = el('canvas', '', slot);
      const w = 288, h = 162;
      c.width = w * dpr;
      c.height = h * dpr;
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      const ctx = c.getContext('2d')!;
      ctx.scale(dpr, dpr);
      this.slots.push({ feed: f, ctx, w, h });
    }
    this.pano.innerHTML = '';
    this.pano.style.display = pano ? '' : 'none';
    if (pano) {
      el('div', 'cap', this.pano, esc(panoCaption));
      this.pano.appendChild(pano);
    }
    this.compositor.setSlots(feeds.map((f, i) => ({ vcam: f.vcam, el: this.grid.children[i] as HTMLElement })), this.root);
  }

  hide(): void {
    this.root.style.display = 'none';
    this.compositor.setSlots([], null);
    this.slots = [];
  }

  get visible(): boolean {
    return this.root.style.display !== 'none';
  }

  /** 每帧重画识别框 */
  update(): void {
    for (const s of this.slots) {
      const { ctx, w, h } = s;
      ctx.clearRect(0, 0, w, h);
      const sess = s.feed.session;
      if (!sess) continue;
      const focus = s.feed.focus?.() ?? null;
      let scanning = false;
      for (const r of sess.records.values()) {
        if (sess.now - r.lastSeen > 0.35) continue;
        const main = !focus || focus.includes(r.target.ownerId);
        if (!main && (!r.final || r.evidence <= 0)) continue;
        if (main && !r.final && r.evidence > 0) scanning = true;
        this.drawBox(ctx, r, w, h, main, sess.now);
      }
      if (scanning) this.drawSweep(ctx, w, h, sess.now);
    }
  }

  /** 识别进行中：扫描线 + 角标 */
  private drawSweep(ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    const y = ((now * 0.8) % 1) * h;
    const g = ctx.createLinearGradient(0, y - 18, 0, y);
    g.addColorStop(0, 'rgba(34,211,238,0)');
    g.addColorStop(1, 'rgba(34,211,238,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 18, w, 18);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(0, y, w, 1.5);
    ctx.font = 'bold 11px Menlo, monospace';
    ctx.fillStyle = Math.floor(now * 3) % 2 ? '#22d3ee' : 'rgba(34,211,238,0.4)';
    ctx.fillText('AI 识别中', w - 70, h - 8);
  }

  private drawBox(ctx: CanvasRenderingContext2D, r: TrackRecord, w: number, h: number, main: boolean, now: number): void {
    const st = KIND_STYLE[r.target.kind];
    const [x0, y0, x1, y1] = r.bbox;
    const bx = x0 * w, by = y0 * h, bw = Math.max(4, (x1 - x0) * w), bh = Math.max(4, (y1 - y0) * h);
    ctx.strokeStyle = st.color;
    if (!main) {
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.globalAlpha = 1;
      return;
    }
    // 完成后 0.6 s 内填充闪烁
    const since = r.final && r.finalAt !== undefined ? now - r.finalAt : Infinity;
    if (since < 0.6) {
      ctx.globalAlpha = 0.45 * (1 - since / 0.6);
      ctx.fillStyle = st.color;
      ctx.fillRect(bx - 3, by - 3, bw + 6, bh + 6);
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = r.final ? 2 : 1;
    ctx.setLineDash(r.final ? [] : [4, 3]);
    ctx.strokeRect(bx, by, bw, bh);
    ctx.setLineDash([]);
    if (r.final) {
      // 角标
      const k = Math.min(8, bw / 3, bh / 2);
      ctx.lineWidth = 3;
      for (const [cx, cy, sx, sy] of [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]]) {
        ctx.beginPath();
        ctx.moveTo(cx, cy + sy * k);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + sx * k, cy);
        ctx.stroke();
      }
    }
    const label = r.target.kind === 'damage'
      ? (r.final ? `箱损 ${r.conf.toFixed(2)}` : '箱损…')
      : r.final ? `${st.name} ${r.text} ${(r.conf * 100).toFixed(1)}%` : r.evidence > 0 ? `${st.name} ${r.text}…` : `${st.name} 距离过远`;
    ctx.font = '10px Menlo, monospace';
    const tw = ctx.measureText(label).width + 6;
    const ly = by > 14 ? by - 13 : by + bh + 1;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(bx, ly, tw, 12);
    ctx.fillStyle = st.color;
    ctx.fillText(label, bx + 3, ly + 9);
  }
}
