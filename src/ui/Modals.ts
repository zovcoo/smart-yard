import { formatContainerNo } from '../data/iso6346';
import { GateRecord, OpRecord, TaskLog, fmtTime } from '../task/TaskLog';
import { el, esc } from './Hud';

/** 居中弹窗（作业单、路线选择、汇总） */
export class Modal {
  private wrap: HTMLElement;
  private box: HTMLElement;

  constructor(parent: HTMLElement) {
    this.wrap = el('div', 'modal-wrap', parent);
    this.box = el('div', 'panel modal', this.wrap);
    this.wrap.style.display = 'none';
  }

  show(html: string): void {
    this.box.innerHTML = html;
    this.box.scrollTop = 0;
    this.wrap.style.display = '';
  }

  hide(): void {
    this.wrap.style.display = 'none';
  }

  get visible(): boolean {
    return this.wrap.style.display !== 'none';
  }
}

const reading = (r: { text: string; conf: number } | null, fmt = (s: string): string => s): string =>
  r ? `${esc(fmt(r.text))} <small>${r.conf.toFixed(2)}</small>` : '<span style="color:#ff8c69">未识别</span>';

function gateRows(title: string, g: GateRecord | null): string {
  if (!g) return `<tr><td>${title}</td><td colspan="4">—</td></tr>`;
  const f = g.fusion;
  const no = f.container ? `${reading(f.container, formatContainerNo)}${f.container.checkOk ? ' ✓' : ' ✗'}` : g.hasContainer ? reading(null) : '空车';
  const dmg = f.damages.length ? f.damages.map((d) => esc(d.text)).join('<br>') : '无';
  return `<tr><td>${title}<br><small>${fmtTime(g.time)}</small></td><td>${reading(f.plate)}</td><td>${no}</td><td>${dmg}</td>`
    + `<td>${f.manualReview ? '人工复核' : '自动放行'}</td></tr>`
    + `<tr><td colspan="5"><img src="${g.panorama}" alt="侧面全景"></td></tr>`;
}

function opRow(o: OpRecord, i: number): string {
  const ok = o.container && o.container.text === o.truthNo;
  return `<tr><td>${i + 1}</td><td>${fmtTime(o.time)}</td><td>${o.machine}</td><td>${esc(o.label)}<br><small>${esc(o.from)} → ${esc(o.to)}</small></td>`
    + `<td>${reading(o.container, formatContainerNo)}${o.container ? (ok ? ' ✓' : ' ✗') : ''}</td>`
    + `<td>${o.needWagon ? reading(o.wagon) : '—'}</td></tr>`;
}

export function summaryHtml(log: TaskLog): string {
  const end = log.end ?? new Date();
  const secs = Math.round((end.getTime() - log.start.getTime()) / 1000);
  return `<h2>作业完成 · ${esc(log.taskNo)}</h2>`
    + `<div>车牌 ${esc(log.plate)}　开始 ${fmtTime(log.start)}　结束 ${fmtTime(end)}　用时 ${Math.floor(secs / 60)} 分 ${secs % 60} 秒</div>`
    + '<h3 style="margin-top:12px">门禁记录</h3><table><tr><th>通道</th><th>车牌</th><th>箱号</th><th>箱损</th><th>结果</th></tr>'
    + gateRows('进场', log.gateIn) + gateRows('出场', log.gateOut) + '</table>'
    + `<h3 style="margin-top:12px">吊装记录（${log.ops.length} 次）</h3>`
    + '<table><tr><th>#</th><th>时间</th><th>机械</th><th>作业</th><th>箱号识别</th><th>车号识别</th></tr>'
    + (log.ops.length ? log.ops.map(opRow).join('') : '<tr><td colspan="6">—</td></tr>') + '</table>'
    + '<div class="hint">按 Enter 关闭，继续自由行驶</div>';
}
