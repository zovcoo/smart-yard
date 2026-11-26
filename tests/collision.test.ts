import { describe, expect, it } from 'vitest';
import { ColliderWorld, obbIntersectArea, obbOverlap, pointInObb, rectObb, toLocal } from '../src/core/collision';
import { laneToWorld, worldToLane, yawDiffMod180, wrapAngle } from '../src/core/util';

describe('OBB SAT', () => {
  it('轴对齐盒相交与分离', () => {
    expect(obbOverlap(rectObb(0, 0, 2, 2), rectObb(1, 1, 3, 3))).toBe(true);
    expect(obbOverlap(rectObb(0, 0, 2, 2), rectObb(2.1, 0, 3, 2))).toBe(false);
  });

  it('旋转 45° 的盒子：包围盒相交但实际分离', () => {
    const a = { cx: 0, cz: 0, hx: 1, hz: 1, yaw: Math.PI / 4 };
    const b = { cx: 1.6, cz: 1.6, hx: 0.5, hz: 0.5, yaw: Math.PI / 4 };
    expect(obbOverlap(a, b)).toBe(false);
    expect(obbOverlap(a, { ...b, cx: 1.0, cz: 0.6 })).toBe(true);
  });

  it('局部坐标：yaw=90° 时前方为 -Z', () => {
    const o = { cx: 0, cz: 0, hx: 3, hz: 1, yaw: Math.PI / 2 };
    const [lx, lz] = toLocal(o, 0, -2);
    expect(lx).toBeCloseTo(2);
    expect(lz).toBeCloseTo(0);
    expect(pointInObb(o, 0, -2.9)).toBe(true);
    expect(pointInObb(o, 2.9, 0)).toBe(false);
  });

  it('碰撞注册表支持禁用和前缀忽略', () => {
    const w = new ColliderWorld();
    w.set('wall', rectObb(0, 0, 1, 10));
    w.set('truck-0', rectObb(7, 0, 8, 1));
    const probe = rectObb(0.5, 1, 5.5, 2);
    expect(w.hit(probe)).toBe('wall');
    w.setEnabled('wall', false);
    expect(w.hit(probe)).toBe(null);
    w.set('truck-0', rectObb(5, 1, 6, 2));
    expect(w.hit(probe, ['truck'])).toBe(null);
  });
});

describe('卡住后脱困', () => {
  const w = new ColliderWorld();
  w.set('rail', rectObb(0, -2, 100, 2));
  const car = (z: number) => ({ cx: 50, cz: z, hx: 4, hz: 2, yaw: 0 });

  it('原本不重叠时，撞上去被挡住', () => {
    expect(w.blocked(car(5), car(3.5))).toBe(true);
    expect(w.blocked(car(5), car(6))).toBe(false);
  });

  it('已经压进去时，往外退可以走，往里走仍被挡住', () => {
    expect(w.blocked(car(3), car(3.2))).toBe(false);
    expect(w.blocked(car(3), car(2.8))).toBe(true);
  });
});

describe('OBB 重叠面积', () => {
  const box = { cx: 0, cz: 0, hx: 6.096, hz: 1.219, yaw: 0 };
  const area = 4 * box.hx * box.hz;

  it('完全重合、错开一半、完全分离', () => {
    expect(obbIntersectArea(box, box)).toBeCloseTo(area);
    expect(obbIntersectArea(box, { ...box, cx: box.hx })).toBeCloseTo(area / 2);
    expect(obbIntersectArea(box, { ...box, cz: 3 })).toBe(0);
  });

  it('旋转 90° 的十字交叉', () => {
    const a = obbIntersectArea(box, { ...box, yaw: Math.PI / 2 });
    expect(a).toBeCloseTo((2 * box.hz) ** 2);
  });

  it('沿长边偏 1.2 m 仍有八成以上重合', () => {
    expect(obbIntersectArea(box, { ...box, cx: 1.2 }) / area).toBeGreaterThan(0.8);
  });
});

describe('车道坐标', () => {
  it('出口通道（朝 -X）往返转换', () => {
    const origin: [number, number] = [40, -4.5];
    const [x, z] = laneToWorld(origin, Math.PI, 32, 5.5);
    expect(x).toBeCloseTo(8);
    expect(z).toBeCloseTo(-10);
    const [u, v] = worldToLane(origin, Math.PI, x, z);
    expect(u).toBeCloseTo(32);
    expect(v).toBeCloseTo(5.5);
  });

  it('角度工具', () => {
    expect(wrapAngle(2.5 * Math.PI)).toBeCloseTo(0.5 * Math.PI);
    expect(yawDiffMod180(0.05, Math.PI)).toBeCloseTo(0.05);
  });
});
