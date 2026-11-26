// 冒烟测试：启动 vite，用本机 Chrome 打开 ?debug=1，按场景执行并截图到 screenshots/。
// 用法：node scripts/smoke.mjs [场景名...]，不带参数时跑全部场景。
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { SCENARIOS } from './scenarios.mjs';

const PORT = 5174;
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENARIOS);
mkdirSync('screenshots', { recursive: true });

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('vite 启动超时')), 30000);
  server.stdout.on('data', (d) => {
    if (String(d).includes('Local')) { clearTimeout(timer); resolve(); }
  });
  server.on('exit', (c) => reject(new Error(`vite 退出 ${c}`)));
});

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});

let failed = false;
try {
  for (const name of names) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${PORT}/?debug=1&seed=42`);
    await page.waitForFunction(() => window.__game !== undefined, null, { timeout: 30000 });
    const ctx = {
      page,
      wait: (ms) => page.waitForTimeout(ms),
      game: (fn, arg) => page.evaluate(fn, arg),
      hold: async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); },
      press: (key) => page.keyboard.press(key),
      shot: (tag, clip) => page.screenshot({ path: `screenshots/${name}${tag ? '-' + tag : ''}.png`, clip }),
      until: (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 250 }),
    };
    const t0 = Date.now();
    try {
      await SCENARIOS[name](ctx);
    } catch (e) {
      errors.push(`场景异常: ${e.message}`);
      const st = await page.evaluate(() => {
        const g = window.__game, t = g.truck, a = g.autopilot;
        return `state=${g.task.state} truck=(${t.x.toFixed(2)},${t.z.toFixed(2)},${(t.yaw * 57.3).toFixed(1)}°) v=${t.speed.toFixed(2)} ap=${a.active}/${a.done} hint=${document.querySelector('.task .warn')?.textContent ?? ''}`;
      }).catch(() => '');
      errors.push(st);
      await ctx.shot('error').catch(() => {});
    }
    const fps = await page.evaluate(() => window.__game.fps ?? 0).catch(() => 0);
    console.log(`[${name}] ${((Date.now() - t0) / 1000).toFixed(1)}s fps≈${Number(fps).toFixed(0)} ${errors.length ? '失败' : '通过'}`);
    for (const e of errors) console.log(`  - ${e}`);
    if (errors.length) failed = true;
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
