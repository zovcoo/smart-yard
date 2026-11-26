// 冒烟测试场景。每个场景拿到 ctx：{ page, wait, game, hold, press, shot, until }

/** 把主相机固定在某处看向某点 */
async function look(ctx, pos, at) {
  await ctx.game(([p, a]) => {
    window.__game.rig.follow({
      focus: (o) => o.set(a[0], a[1], a[2]),
      chasePosition: (o) => o.set(p[0], p[1], p[2]),
      cabView() {},
    });
  }, [pos, at]);
  await ctx.wait(400);
}

export const SCENARIOS = {
  async spawn({ wait, shot, hold }) {
    await wait(1500);
    await shot('start');
    await hold('KeyW', 2500);
    await shot('driving');
  },

  async views(ctx) {
    await ctx.game(() => window.__game.truck.setPose({ x: -12, z: 4.5, yaw: 0 }));
    await look(ctx, [-30, 9, 22], [5, 3, 0]);
    await ctx.shot('gate');
    await look(ctx, [-6, 3.5, 9], [-8, 2.5, 4.5]);
    await ctx.shot('truck-side');
    await look(ctx, [-14, 4, 9], [-16, 3.6, 5.5]);
    await ctx.shot('marking-side');
    await look(ctx, [-24, 4.5, 6], [-17.5, 3.4, 4.6]);
    await ctx.shot('marking-door');
    await look(ctx, [-11, 12, 4.6], [-11, 4, 4.5]);
    await ctx.shot('marking-roof');
    await look(ctx, [137, 3, -56], [137.5, 1.5, -62]);
    await ctx.shot('wagon-no');
    await look(ctx, [120, 25, -20], [110, 0, -55]);
    await ctx.shot('rs-zone');
    await look(ctx, [235, 35, -5], [240, 0, -50]);
    await ctx.shot('gantry-zone');
  },
};

SCENARIOS.gate = async (ctx) => {
  await ctx.press('F2');
  await ctx.until(() => window.__game.task.state === 'TO_IN_LANE');
  await ctx.game(() => window.__game.autopilot.drive(window.__game.task.guide.points, 6));
  await ctx.until(() => window.__game.gates.lane('in').phase === 'scanning');
  await ctx.until(() => window.__game.truck.front()[0] > 18);
  await ctx.shot('scanning');
  await ctx.shot('scanning-monitor', { x: 990, y: 420, width: 610, height: 480 });
  await ctx.shot('toasts', { x: 540, y: 50, width: 520, height: 440 });
  await ctx.until(() => window.__game.gates.lane('in').phase === 'result');
  await ctx.wait(300);
  await ctx.shot('result');
  await ctx.shot('result-panel', { x: 320, y: 300, width: 350, height: 600 });
  await ctx.shot('showcase', { x: 380, y: 90, width: 840, height: 720 });
  await ctx.shot('monitor', { x: 990, y: 420, width: 610, height: 480 });
  const pano = await ctx.game(() => window.__game.gates.lane('in').record.panorama);
  (await import('node:fs')).writeFileSync('screenshots/gate-pano.jpg', Buffer.from(pano.split(',')[1], 'base64'));
  await ctx.game(() => {
    const g = window.__game;
    g.rig.follow({ focus: (o) => o.set(28, 3.2, 1.4), chasePosition: (o) => o.set(23.5, 3.6, 3.2), cabView() {} });
  });
  await ctx.wait(500);
  await ctx.shot('screen');
  await ctx.game(() => window.__game.rig.follow(window.__game.truck));
  await ctx.until(() => window.__game.gates.lane('in').phase === 'open');
  await ctx.game(() => window.__game.autopilot.drive([[21.6, 4.5], [45, 4.5], [70, 3.5]], 6));
  await ctx.until(() => window.__game.gates.lane('in').phase === 'idle');
  await ctx.shot('exit');
  const rec = await ctx.game(() => {
    const r = window.__game.gates.lane('in').record;
    return { plate: r.fusion.plate, no: r.fusion.container, dmg: r.fusion.damages.map((d) => d.text), unc: r.fusion.uncoveredFaces, camNos: r.camNos };
  });
  console.log(JSON.stringify(rec, null, 1));
};

/** 等待任务状态 */
const state = (ctx, s, timeout = 90000) => ctx.until((x) => window.__game.task.state === x, s, timeout);
const drive = (ctx, routeName) => ctx.game((r) => {
  const g = window.__game;
  g.autopilot.drive(r ? g.task.routes[r] : g.task.guide.points, 8);
}, routeName);

SCENARIOS.flow = async (ctx) => {
  await ctx.game(() => {
    const g = window.__game;
    g.truck.setPose({ x: -58, z: 4.5, yaw: 0 });
    g.autopilot.drive([[-58, 4.5], [-28, 4.5]], 6);
  });
  await state(ctx, 'TASK_BRIEF');
  await ctx.wait(500);
  await ctx.shot('brief');
  await ctx.press('Enter');
  await state(ctx, 'TO_IN_LANE');
  await drive(ctx, null);
  await ctx.wait(1500);
  await ctx.shot('to-in-lane');
  await state(ctx, 'IN_GATE_RESULT');
  await ctx.until(() => window.__game.gates.lane('in').phase === 'open');
  await drive(ctx, 'toRS');
  await state(ctx, 'YARD');
  await ctx.wait(4000);
  await ctx.shot('to-rs');
  await ctx.until(() => ['OPERATE_RS', 'CHOICE'].includes(window.__game.task.state), null, 120000);
  await ctx.shot('at-rs');
  await ctx.game(() => window.__game.autopilot.stop());
  await ctx.after?.('rs');
};

SCENARIOS.flowOut = async (ctx) => {
  await ctx.press('F6');
  await state(ctx, 'YARD');
  await drive(ctx, null);
  await state(ctx, 'OUT_GATE_RESULT', 120000);
  await ctx.shot('out-result');
  await ctx.until(() => window.__game.gates.lane('out').phase === 'open');
  await drive(ctx, 'exit');
  await state(ctx, 'SUMMARY');
  await ctx.wait(500);
  await ctx.shot('summary');
  await ctx.press('Enter');
  await state(ctx, 'FREE_DRIVE');
};

/** 用调试对位完成当前吊机的全部作业，每步截图 */
async function runCraneOps(ctx, workKey, tag) {
  await ctx.game((k) => window.__game.setActive(window.__game.task[k].machine), workKey);
  await ctx.wait(800);
  for (let i = 0; i < 6; i++) {
    const st = await ctx.game((k) => window.__game.task.state, workKey);
    if (!st.startsWith('OPERATE')) break;
    for (const phase of ['pick', 'place']) {
      // 宽松对位：沿箱长偏 1.5 m，吊具高出 1.0 m
      await ctx.game((k) => window.__game.task[k].debugAlign(1.5, 1.0), workKey);
      await ctx.wait(1500);
      if (i === 0 || phase === 'place') await ctx.shot(`${tag}-${i + 1}-${phase}`);
      if (i === 1 && phase === 'pick') {
        await ctx.shot(`${tag}-monitor`, { x: 990, y: 640, width: 610, height: 260 });
        await ctx.shot(`${tag}-panel`, { x: 320, y: 360, width: 350, height: 540 });
      }
      await ctx.press('Space');
      await ctx.wait(700);
    }
  }
}

SCENARIOS.rs = async (ctx) => {
  await ctx.press('F4');
  await state(ctx, 'OPERATE_RS');
  await ctx.wait(500);
  await ctx.shot('start');
  await runCraneOps(ctx, 'rsWork', 'op');
  await state(ctx, 'CHOICE', 20000);
  await ctx.shot('choice');
  const ops = await ctx.game(() => window.__game.task.log.ops.map((o) => `${o.label} ${o.from}→${o.to} 箱号=${o.container?.text ?? '-'} 车号=${o.wagon?.text ?? '-'} 真值=${o.truthNo}`));
  console.log(ops.join('\n'));
};

SCENARIOS.gantry = async (ctx) => {
  await ctx.press('F5');
  await state(ctx, 'OPERATE_GANTRY');
  await ctx.wait(500);
  await ctx.shot('start');
  // 吊具偏离目标时的引导效果
  await ctx.press('Tab');
  await ctx.wait(1500);
  await ctx.shot('guide');
  await ctx.shot('guide-panel', { x: 320, y: 300, width: 350, height: 600 });
  await runCraneOps(ctx, 'gantryWork', 'op');
  await state(ctx, 'CHOICE', 20000);
  const ops = await ctx.game(() => window.__game.task.log.ops.map((o) => `${o.label} ${o.from}→${o.to} 箱号=${o.container?.text ?? '-'} 车号=${o.wagon?.text ?? '-'} 真值=${o.truthNo}`));
  console.log(ops.join('\n'));
};

/** 完整流程：触发 → 进门 → 正面吊 → 龙门吊 → 出门 → 汇总 → 第二单进门 */
SCENARIOS.full = async (ctx) => {
  await ctx.game(() => {
    const g = window.__game;
    g.truck.setPose({ x: -58, z: 4.5, yaw: 0 });
    g.autopilot.drive([[-58, 4.5], [-28, 4.5]], 6);
  });
  await state(ctx, 'TASK_BRIEF');
  await ctx.press('Enter');
  await state(ctx, 'TO_IN_LANE');
  await drive(ctx, null);
  await ctx.until(() => window.__game.gates.lane('in').phase === 'open', null, 120000);
  await drive(ctx, 'toRS');
  await state(ctx, 'OPERATE_RS', 120000);
  await ctx.game(() => window.__game.autopilot.stop());
  await runCraneOps(ctx, 'rsWork', 'rs');
  await state(ctx, 'CHOICE', 20000);
  await ctx.press('Digit1');
  await state(ctx, 'YARD');
  await drive(ctx, null);
  await state(ctx, 'OPERATE_GANTRY', 120000);
  await ctx.game(() => window.__game.autopilot.stop());
  await runCraneOps(ctx, 'gantryWork', 'gantry');
  await state(ctx, 'CHOICE', 20000);
  await ctx.press('Digit2');
  await state(ctx, 'YARD');
  const loaded = await ctx.game(() => window.__game.truckSurface.top()?.no ?? null);
  await drive(ctx, null);
  await ctx.until(() => window.__game.gates.lane('out').phase === 'open', null, 180000);
  await drive(ctx, 'exit');
  await state(ctx, 'SUMMARY', 60000);
  await ctx.wait(500);
  await ctx.shot('summary');
  const sum = await ctx.game(() => {
    const l = window.__game.task.log;
    return { in: l.gateIn?.fusion.container?.text, out: l.gateOut?.fusion.container?.text, ops: l.ops.length, okOps: l.ops.filter((o) => o.container?.text === o.truthNo).length };
  });
  console.log('任务1', JSON.stringify(sum), '出门时车载箱', loaded);
  if (sum.out !== loaded) throw new Error('出门识别箱号与车载箱不一致');
  await ctx.press('Enter');
  await state(ctx, 'FREE_DRIVE');
  // 第二单
  await ctx.game(() => {
    const g = window.__game;
    g.autopilot.stop();
    g.truck.setPose({ x: -58, z: 4.5, yaw: 0 });
    g.autopilot.drive([[-58, 4.5], [-28, 4.5]], 6);
  });
  await state(ctx, 'TASK_BRIEF');
  await ctx.press('Enter');
  await state(ctx, 'TO_IN_LANE');
  await drive(ctx, null);
  await state(ctx, 'IN_GATE_RESULT', 120000);
  const no2 = await ctx.game(() => window.__game.task.log.gateIn.fusion.container?.text);
  console.log('任务2 进门箱号', no2);
  if (no2 !== loaded) throw new Error('第二单进门箱号不是上一单装上的箱子');
  await ctx.shot('task2-in');
};

/** 手动按键操作吊机：检查各轴响应和防穿模 */
SCENARIOS.manual = async (ctx) => {
  const rs = () => ctx.game(() => { const r = window.__game.rs; return { x: r.x, z: r.z, sx: r.sx, sy: r.sy, rot: r.rot, active: window.__game.active.id }; });
  await ctx.press('F4');
  await state(ctx, 'OPERATE_RS');
  await ctx.press('Tab');
  await ctx.wait(300);
  const a = await rs();
  await ctx.hold('KeyI', 1000);
  await ctx.hold('KeyL', 1000);
  await ctx.hold('KeyQ', 500);
  await ctx.hold('KeyW', 1200);
  await ctx.wait(1500);
  const b = await rs();
  console.log('正面吊', JSON.stringify(a), '→', JSON.stringify(b));
  if (b.active !== 'rs' || b.sy <= a.sy + 0.5 || b.sx <= a.sx + 0.5 || b.rot <= 0.1 || Math.hypot(b.x - a.x, b.z - a.z) < 0.5) throw new Error('正面吊按键无响应');
  // 一直下降，吊具应停在下方物体顶面
  await ctx.hold('KeyK', 6000);
  const c = await ctx.game(() => {
    const g = window.__game, p = g.rs.spreaderPose();
    return { y: p.y, floor: g.stacks.floorUnder({ cx: p.x, cz: p.z, hx: 6.096, hz: 1.219, yaw: p.yaw }) };
  });
  console.log('正面吊下降后', JSON.stringify(c));
  if (c.y < c.floor - 0.05) throw new Error('正面吊吊具穿模');
  await ctx.shot('rs');

  await ctx.press('F5');
  await state(ctx, 'OPERATE_GANTRY');
  await ctx.press('Tab');
  await ctx.wait(300);
  const g0 = await ctx.game(() => ({ gx: window.__game.gantry.gx, tz: window.__game.gantry.tz, h: window.__game.gantry.h }));
  await ctx.hold('KeyD', 1500);
  await ctx.hold('KeyW', 1500);
  await ctx.hold('KeyK', 12000);
  await ctx.wait(800);
  const g1 = await ctx.game(() => {
    const g = window.__game, k = g.gantry;
    return { gx: k.gx, tz: k.tz, h: k.h, floor: g.stacks.floorUnder({ cx: k.gx, cz: k.tz, hx: 6.096, hz: 1.219, yaw: 0 }) };
  });
  console.log('龙门吊', JSON.stringify(g0), '→', JSON.stringify(g1));
  if (g1.gx <= g0.gx + 1 || g1.tz >= g0.tz - 1 || g1.h >= g0.h - 1 || g1.h < g1.floor - 0.05) throw new Error('龙门吊按键或防穿模异常');
  await ctx.shot('gantry');
  await ctx.press('KeyC');
  await ctx.wait(800);
  await ctx.shot('gantry-cab');
};

/** 作业菜单：吊着箱子中途改去龙门吊（箱子放回原位），再传送过去 */
SCENARIOS.skip = async (ctx) => {
  await ctx.press('F4');
  await state(ctx, 'OPERATE_RS');
  await ctx.press('Tab');
  await ctx.wait(500);
  await ctx.game(() => window.__game.task.rsWork.debugAlign(1.5, 1.0));
  await ctx.wait(800);
  const lock = await ctx.game(() => document.querySelector('.result .lockstate')?.textContent ?? '');
  if (!lock.includes('可锁定')) throw new Error(`宽松对位未能锁定：${lock}`);
  await ctx.shot('ready', { x: 320, y: 360, width: 350, height: 540 });
  await ctx.press('Space');
  await ctx.wait(900);
  const carried = await ctx.game(() => window.__game.rs.carried?.no ?? null);
  if (!carried) throw new Error('未闭锁');
  await ctx.press('KeyM');
  await ctx.wait(300);
  await ctx.shot('menu');
  await ctx.press('Digit2');
  await state(ctx, 'YARD');
  const back = await ctx.game(() => {
    const g = window.__game;
    return { carried: g.rs.carried?.no ?? null, onTruck: g.truckSurface.top()?.no ?? null, dest: g.task.dest, active: g.active.id };
  });
  console.log('中途改去龙门吊', JSON.stringify(back), '原吊箱', carried);
  if (back.carried || back.onTruck !== carried || back.dest !== 'gantry' || back.active !== 'truck') throw new Error('中止作业后状态不对');
  await ctx.press('KeyM');
  await ctx.wait(300);
  await ctx.press('KeyT');
  await state(ctx, 'OPERATE_GANTRY', 20000);
  await ctx.wait(500);
  await ctx.shot('gantry');
  // 放弃本单
  await ctx.press('KeyM');
  await ctx.wait(300);
  await ctx.press('KeyX');
  await state(ctx, 'FREE_DRIVE');
};

/** 停车框外观 */
SCENARIOS.boxes = async (ctx) => {
  await ctx.press('F2');
  await state(ctx, 'TO_IN_LANE');
  await look(ctx, [5, 30, 28], [20, 0, 4.5]);
  await ctx.shot('lane');
  await ctx.press('F3');
  await state(ctx, 'YARD');
  await look(ctx, [128, 26, -62], [141, 0, -36]);
  await ctx.shot('rs');
  await ctx.shot('rs-crop', { x: 500, y: 250, width: 700, height: 450 });
};

/** 正面吊从火车上吊起箱子后手动倒车、转向，检查能移动且识别到车号 */
SCENARIOS.rsWagon = async (ctx) => {
  await ctx.press('F4');
  await state(ctx, 'OPERATE_RS');
  await ctx.game(() => window.__game.setActive(window.__game.rs));
  await ctx.wait(500);
  // 第 1 次作业：集卡 → 堆场
  for (const k of [0, 1]) {
    await ctx.game(() => window.__game.task.rsWork.debugAlign(1.5, 1.0));
    await ctx.wait(1500);
    await ctx.press('Space');
    await ctx.wait(1200);
  }
  // 第 2 次作业：平车上的箱子。车身稍微斜一点再对位，模拟手动开到铁路边
  await ctx.game(() => {
    const g = window.__game;
    g.task.rsWork.debugAlign(1.5, 1.0);
    g.rs.yaw += 0.08;
  });
  await ctx.wait(1200);
  await ctx.shot('side-cams', { x: 990, y: 420, width: 610, height: 480 });
  await ctx.press('Space');
  await ctx.wait(1200);
  const a = await ctx.game(() => ({ x: window.__game.rs.x, z: window.__game.rs.z, carried: window.__game.rs.carried?.no ?? null }));
  if (!a.carried) throw new Error('未能从平车吊起箱子');
  await ctx.hold('KeyS', 1500);
  await ctx.page.keyboard.down('KeyS');
  await ctx.hold('KeyA', 1200);
  await ctx.page.keyboard.up('KeyS');
  await ctx.wait(800);
  const b = await ctx.game(() => ({ x: window.__game.rs.x, z: window.__game.rs.z }));
  const moved = Math.hypot(b.x - a.x, b.z - a.z);
  const panel = await ctx.game(() => document.querySelector('.result')?.textContent ?? '');
  console.log(`吊起 ${a.carried} 后移动 ${moved.toFixed(2)} m；面板：${panel.match(/箱号[^车]*/)?.[0] ?? ''} ${panel.match(/车号.{0,30}/)?.[0] ?? ''}`);
  await ctx.shot('moved');
  if (moved < 1) throw new Error('吊起平车上的箱子后正面吊无法移动');
};
