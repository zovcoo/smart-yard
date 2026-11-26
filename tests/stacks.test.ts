import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Container } from '../src/entities/Container';
import { LandingSurface, Stacks } from '../src/world/Stacks';

/** 只需要 group 和 height 的假箱子（真实 Container 依赖 canvas） */
const fake = (h: number): Container => ({ group: new THREE.Group(), height: h, no: `T${h}` }) as unknown as Container;

function column(id: string, x: number, z: number, yaw = 0): LandingSurface {
  const s = new LandingSurface(id, 'stack', id, 'B', 3);
  s.anchor.position.set(x, 0, z);
  s.anchor.rotation.y = yaw;
  return s;
}

describe('落箱面', () => {
  it('顶面高度按层累加，pop 后回落', () => {
    const s = column('B-1', 0, 0);
    s.push(fake(2.896));
    s.push(fake(2.591));
    expect(s.topY()).toBeCloseTo(5.487);
    expect(s.levelY(1)).toBeCloseTo(2.896);
    expect(s.full).toBe(false);
    s.push(fake(2.896));
    expect(s.full).toBe(true);
    s.pop();
    expect(s.topY()).toBeCloseTo(5.487);
    expect(s.slotName()).toBe('B-1-3');
  });

  it('adopt 保持世界位置并返回目标层高度', () => {
    const s = column('B-2', 10, -5);
    s.push(fake(2.9));
    const c = fake(2.9);
    c.group.position.set(10.3, 8, -5.1);
    const y = s.adopt(c);
    expect(y).toBeCloseTo(2.9);
    const p = new THREE.Vector3();
    c.group.getWorldPosition(p);
    expect(p.x).toBeCloseTo(10.3);
    expect(p.y).toBeCloseTo(8);
  });

  it('floorUnder 取投影重叠的最高顶面，邻列不计入', () => {
    const st = new Stacks();
    const a = st.add(column('a', 0, 0));
    const b = st.add(column('b', 0, 2.8));
    a.push(fake(2.9));
    b.push(fake(2.9));
    b.push(fake(2.9));
    const foot = { cx: 0, cz: 0, hx: 6.096, hz: 1.219, yaw: 0 };
    expect(st.floorUnder(foot)).toBeCloseTo(2.9);
    expect(st.floorUnder({ ...foot, cz: 2.8 })).toBeCloseTo(5.8);
    expect(st.floorUnder({ ...foot, cz: 30 })).toBe(0);
  });

  it('朝向 90° 的箱位（箱长沿 Z）', () => {
    const s = column('A-1', 5, 5, Math.PI / 2);
    const p = s.pose();
    expect(p.yaw).toBeCloseTo(Math.PI / 2);
    const f = s.footprint();
    expect(f.hx).toBeCloseTo(6.096);
  });
});
