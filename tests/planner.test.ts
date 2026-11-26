import { describe, expect, it } from 'vitest';
import { GANTRY_TEMPLATE, PlanSurface, RS_TEMPLATE, planOps } from '../src/task/opsPlanner';

const surf = (id: string, kind: PlanSurface['kind'], count: number, max: number, dist = 10): PlanSurface => ({ id, kind, count, max, dist });

describe('作业规划', () => {
  it('正面吊默认模板：卸车、火车卸箱、装车', () => {
    const ops = planOps(RS_TEMPLATE, 3, [
      surf('truck', 'truck', 1, 1, 0),
      surf('A-1', 'stack', 1, 3, 40), surf('A-2', 'stack', 2, 3, 42),
      surf('w1', 'wagon', 1, 1, 30), surf('w2', 'wagon', 0, 1, 20),
    ]);
    expect(ops.map((o) => o.kind)).toEqual(['truck→stack', 'wagon→stack', 'stack→truck']);
    expect(ops[0].to).toBe('A-1');
    // 刚放下箱子的列不能再当源
    expect(ops[2].from).not.toBe(ops[0].to);
    expect(ops[2].from).not.toBe(ops[1].to);
  });

  it('堆场满时改为装火车', () => {
    const ops = planOps(RS_TEMPLATE, 3, [
      surf('truck', 'truck', 1, 1, 0),
      surf('A-1', 'stack', 3, 3), surf('A-2', 'stack', 3, 3),
      surf('w1', 'wagon', 0, 1), surf('w2', 'wagon', 1, 1),
    ]);
    expect(ops[0].kind).toBe('truck→wagon');
    // 每一步对集卡空重状态都合法：最后集卡上有箱
    let truck = 1;
    for (const o of ops) {
      if (o.from === 'truck') truck--;
      if (o.to === 'truck') truck++;
      expect(truck === 0 || truck === 1).toBe(true);
    }
  });

  it('空车进场时跳过卸车', () => {
    const ops = planOps(RS_TEMPLATE, 2, [
      surf('truck', 'truck', 0, 1, 0), surf('A-1', 'stack', 1, 3), surf('A-2', 'stack', 1, 3), surf('w1', 'wagon', 1, 1),
    ]);
    expect(ops.length).toBe(2);
    expect(ops.every((o) => o.from !== 'truck')).toBe(true);
  });

  it('龙门吊模板', () => {
    const ops = planOps(GANTRY_TEMPLATE, 3, [
      surf('truck', 'truck', 1, 1, 0),
      surf('B-1', 'stack', 2, 4), surf('B-2', 'stack', 0, 4),
      surf('w1', 'wagon', 1, 1), surf('w2', 'wagon', 0, 1),
    ]);
    expect(ops.map((o) => o.kind)).toEqual(['truck→wagon', 'stack→truck', 'wagon→stack']);
    expect(ops[0].to).toBe('w2');
  });
});
