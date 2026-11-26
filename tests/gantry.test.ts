import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ColliderWorld } from '../src/core/collision';
import type { Input } from '../src/core/Input';
import type { Container } from '../src/entities/Container';
import { GantryCrane } from '../src/entities/GantryCrane';
import { LandingSurface, Stacks } from '../src/world/Stacks';

const fake = (h: number): Container => ({ group: new THREE.Group(), height: h, no: `T${Math.random()}` }) as unknown as Container;

/** 只实现 axis 的假键盘 */
function keys(down: Set<string>): Input {
  return { axis: (neg: string[], pos: string[]) => (pos.some((k) => down.has(k)) ? 1 : 0) - (neg.some((k) => down.has(k)) ? 1 : 0) } as unknown as Input;
}

function setup(): { g: GantryCrane; stacks: Stacks; colliders: ColliderWorld } {
  const stacks = new Stacks();
  // 两排相邻箱位：北排 1 层、南排 2 层（与 B 堆场排距 2.8 m 一致）
  for (const [z, n] of [[-53.0, 1], [-55.8, 2]] as const) {
    const s = new LandingSurface(`c${z}`, 'stack', 'c', 'B', 4);
    s.anchor.position.set(245, 0, z);
    stacks.add(s);
    for (let i = 0; i < n; i++) s.push(fake(2.896));
  }
  const colliders = new ColliderWorld();
  const g = new GantryCrane(stacks, new THREE.Scene(), colliders);
  return { g, stacks, colliders };
}

function clearance(g: GantryCrane, stacks: Stacks): number {
  return g.h - (g.carried?.height ?? 0) - stacks.floorUnder({ cx: g.gx, cz: g.tz, hx: 6.096, hz: 1.219, yaw: 0 });
}

describe('龙门吊防穿模', () => {
  it('边移动边下降时不会压进相邻的高箱位', () => {
    const { g, stacks, colliders } = setup();
    const dt = 1 / 60;
    const run = (ks: string[], secs: number): void => {
      const input = keys(new Set(ks));
      for (let t = 0; t < secs; t += dt) {
        g.update(dt, input, colliders);
        expect(clearance(g, stacks)).toBeGreaterThan(-0.025);
      }
    };
    run(['KeyD'], 1.5);
    run(['KeyW'], 1.5);
    run(['KeyK', 'KeyS'], 6);
    run(['KeyK'], 6);
    // 正对两排之间（同时压到高低两列）一直按下降，吊具应停在高列顶面
    g.debugAlign(245, -54.4, 9);
    run(['KeyK'], 12);
    expect(clearance(g, stacks)).toBeLessThan(0.1);
  });

  it('已经卡在箱子里时仍能起升脱出', () => {
    const { g, stacks, colliders } = setup();
    g.debugAlign(245, -54.4, 3.0);
    expect(clearance(g, stacks)).toBeLessThan(-1);
    const input = keys(new Set(['KeyI']));
    for (let i = 0; i < 300; i++) g.update(1 / 60, input, colliders);
    expect(clearance(g, stacks)).toBeGreaterThan(0);
  });
});
