/** DOM 工具与 HUD 基础面板（任务、状态、横幅） */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
}

export const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface StepView { label: string; state: 'done' | 'active' | 'todo' }

export class Hud {
  readonly root: HTMLElement;
  private task: HTMLElement;
  private status: HTMLElement;
  private bannerEl: HTMLElement;
  private bannerTimer = 0;
  private lastKeys = '';
  private lastTask = '';
  private lastStatus = '';
  private keysHidden = false;

  constructor() {
    this.root = document.getElementById('hud')!;
    this.task = el('div', 'panel task', this.root);
    this.status = el('div', 'panel status', this.root);
    this.bannerEl = el('div', 'banner', this.root);
    this.setTask(null, [], '自由行驶中。驶入智能货场门前广场即可领取作业任务。');
  }

  setTask(taskNo: string | null, steps: StepView[], instruction: string, warn = ''): void {
    const html = `<h3>作业任务</h3>`
      + (taskNo ? `<div class="no">作业单号 ${esc(taskNo)}</div>` : '')
      + (steps.length ? `<ol>${steps.map((s) => `<li class="${s.state}">${esc(s.label)}</li>`).join('')}</ol>` : '')
      + `<div class="instr">${esc(instruction)}</div>`
      + (warn ? `<div class="warn">${esc(warn)}</div>` : '');
    if (html !== this.lastTask) {
      this.task.innerHTML = html;
      this.lastTask = html;
    }
  }

  toggleKeys(): void {
    this.keysHidden = !this.keysHidden;
  }

  setStatus(machine: string, speedKmh: number | null, view: string, limit: string, keys: [string, string][]): void {
    const keyHtml = this.keysHidden ? '<tr><td class="k">H</td><td>显示按键提示</td></tr>' : [...keys, ['M', '作业菜单'], ['C', '切换视角'], ['H', '隐藏按键提示'], ['Esc', '暂停']].map(([k, d]) => `<tr><td class="k">${esc(k)}</td><td>${esc(d)}</td></tr>`).join('');
    const head = `<h3>${esc(machine)}</h3>`
      + (speedKmh === null ? '' : `<div class="speed">${Math.abs(speedKmh).toFixed(0)}<small>km/h</small></div>`)
      + (limit ? `<div class="limit">${esc(limit)}</div>` : '')
      + `<div class="meta">${esc(view)}（C 切换）</div>`;
    if (head !== this.lastStatus || keyHtml !== this.lastKeys) {
      this.status.innerHTML = `${head}<table>${keyHtml}</table>`;
      this.lastStatus = head;
      this.lastKeys = keyHtml;
    }
  }

  banner(text: string, kind: '' | 'ok' | 'warn' = '', seconds = 3): void {
    this.bannerEl.textContent = text;
    this.bannerEl.className = `banner show ${kind}`;
    this.bannerTimer = seconds;
  }

  update(dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.remove('show');
    }
  }
}
