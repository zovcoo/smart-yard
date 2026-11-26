import { FACE_NAMES } from '../data/generators';
import { formatContainerNo } from '../data/iso6346';
import { GateRecord, fmtTime } from '../task/TaskLog';
import { el, esc } from './Hud';

const row = (k: string, v: string, cls = ''): string =>
  `<div class="row"><span class="k">${esc(k)}</span><span class="v ${cls}">${v}</span></div>`;

/** 中下方结果面板：门禁识别结果或吊机作业面板 */
export class ResultPanel {
  private root: HTMLElement;
  private last = '';

  constructor(parent: HTMLElement) {
    this.root = el('div', 'panel result', parent);
    this.hide();
  }

  show(html: string): void {
    if (html !== this.last) {
      this.root.innerHTML = html;
      this.last = html;
    }
    this.root.style.display = '';
  }

  hide(): void {
    this.root.style.display = 'none';
    this.last = '';
  }
}

export interface CraneView {
  name: string;
  progress: string;
  label: string;
  from: string;
  to: string;
  containerNo: string;
  state: 'idle' | 'ready' | 'locked' | 'place';
  /** 对位：投影重合度 0..1、角度偏差 °、高度差 m */
  err: [number, number, number];
  reading: { container: string | null; wagon: string | null; needWagon: boolean };
  hints: { text: string; ok: boolean }[];
  history: string[];
}

const LOCK_TEXT = { idle: '未对位（重合 ≥ 60% 即可）', ready: '可锁定 · 按空格闭锁', locked: '已闭锁 · 吊往绿色虚影处', place: '可放置 · 按空格开锁' };

export function craneHtml(v: CraneView): string {
  const cls = v.state === 'idle' ? 'idle' : v.state === 'locked' ? 'locked' : 'ready';
  let h = `<h3>${esc(v.name)}作业 ${esc(v.progress)}</h3>`;
  h += row('作业', esc(v.label));
  h += row('源位', esc(v.from));
  h += row('目标位', esc(v.to));
  h += row('箱号（作业单）', esc(formatContainerNo(v.containerNo)));
  h += `<div class="lockstate ${cls}">${LOCK_TEXT[v.state]}</div>`;
  if (v.hints.length && v.state !== 'ready' && v.state !== 'place') {
    h += `<div class="hints">${v.hints.map((x) => `<div class="${x.ok ? 'ok' : ''}">${esc(x.text)}</div>`).join('')}</div>`;
  }
  h += `<div class="overlap"><i style="width:${(v.err[0] * 100).toFixed(0)}%" class="${v.err[0] >= 0.6 ? 'ok' : ''}"></i><span>投影重合 ${(v.err[0] * 100).toFixed(0)}%</span></div>`;
  h += row('角度偏差', `${v.err[1].toFixed(1)}°`, v.err[1] <= 15 ? 'ok' : '');
  h += row('高度差', `${v.err[2].toFixed(2)} m`, v.err[2] >= -0.05 && v.err[2] <= 1.5 ? 'ok' : '');
  h += '<div class="sub">识别结果</div>';
  h += row('箱号', v.reading.container ?? '识别中…', v.reading.container ? '' : 'bad');
  if (v.reading.needWagon) h += row('车号', v.reading.wagon ?? '识别中…', v.reading.wagon ? '' : 'bad');
  if (v.history.length) h += `<div class="sub">已完成</div><ul>${v.history.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  return h;
}

export function gateRecordHtml(rec: GateRecord): string {
  const f = rec.fusion;
  let h = `<h3>门禁识别结果 · ${esc(rec.laneName)}</h3>`;
  h += row('时间', fmtTime(rec.time));
  h += row('车牌', f.plate ? `${esc(f.plate.text)} <small>${f.plate.conf.toFixed(2)}</small>` : '未识别', f.plate ? '' : 'bad');
  if (f.container) {
    const chk = f.container.checkOk ? '<span class="ok">✓校验通过</span>' : '<span class="bad">校验失败</span>';
    h += row('箱号', `${esc(formatContainerNo(f.container.text))} <small>${f.container.conf.toFixed(2)}</small>`);
    h += row('校验 / 箱型', `${chk} ${esc(rec.sizeType ?? '')}`);
  } else {
    h += row('箱号', rec.hasContainer ? '未识别' : '空车', rec.hasContainer ? 'bad' : '');
  }
  if (rec.hasContainer) {
    h += `<div class="sub">各路相机箱号</div><ul>${rec.camNos.map((c) =>
      `<li>${esc(c.cam)}：${c.text ? `${esc(c.text)} <small>${c.conf.toFixed(2)}</small>` : '<span class="bad">未识别</span>'}</li>`).join('')}</ul>`;
    h += `<div class="sub">箱损（${f.damages.length}）</div><ul>${f.damages.length
      ? f.damages.map((d) => `<li class="bad">${esc(d.text)} <small>${d.conf.toFixed(2)} · ${esc(d.cams.join('/'))}</small></li>`).join('')
      : '<li class="ok">未发现箱损</li>'}</ul>`;
    if (f.uncoveredFaces.length) h += `<div class="sub">未覆盖面：${esc(f.uncoveredFaces.map((x) => FACE_NAMES[x]).join('、'))}（该面箱损无法检出）</div>`;
  }
  h += `<div class="sub">侧面全景拼图</div><img src="${rec.panorama}" style="width:100%;border:1px solid #2a4258">`;
  h += `<div class="lockstate ${f.manualReview ? 'idle' : 'ready'}">${f.manualReview ? '识别不完整，人工复核后放行' : '识别完成，道闸放行'}</div>`;
  return h;
}
