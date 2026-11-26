import { describe, expect, it } from 'vitest';
import { STOP_BOXES, boxHint, checkBox, routeFor } from '../src/task/routes';
import { LANE, TRUCK } from '../src/world/layout';

const DEG = Math.PI / 180;

describe('停车框', () => {
  const lane = STOP_BOXES.inLane;
  const at = (along: number, lat = 0, yaw = 0) => checkBox(lane, lane.x + along, lane.z + lat, yaw, 10 * DEG);

  it('进场通道：往后 3 m、往前 1.6 m、横向 1 m 以内都算停好', () => {
    expect(at(0).ok).toBe(true);
    expect(at(-2.9).ok).toBe(true);
    expect(at(-3.1).ok).toBe(false);
    expect(at(1.5).ok).toBe(true);
    expect(at(1.7).ok).toBe(false);
    expect(at(0, 0.9).ok).toBe(true);
    expect(at(0, 1.1).ok).toBe(false);
  });

  it('最靠前的允许位置车头碰不到道闸，最靠后时车尾已越过侧相机', () => {
    const frontU = LANE.stopBoxU + LANE.stopTol.fwd + (TRUCK.front - TRUCK.containerX);
    expect(frontU).toBeLessThan(LANE.barrierU - 0.25);
    const rearU = LANE.stopBoxU - LANE.stopTol.back + (TRUCK.rear - TRUCK.containerX);
    expect(rearU).toBeGreaterThan(LANE.camSide.u);
  });

  it('作业区停车位容差和提示', () => {
    const b = STOP_BOXES.rs;
    const c = (along: number, lat = 0, yaw = 0) => checkBox(b, b.x + along, b.z + lat, yaw, 10 * DEG);
    expect(c(2.4, 1.4, 9 * DEG).ok).toBe(true);
    expect(c(0, 0, 11 * DEG).ok).toBe(false);
    expect(boxHint(b, c(-4))).toBe('请继续向前 1.5 m');
    expect(boxHint(b, c(3))).toBe('已越过停车位 0.5 m，请倒车');
    expect(boxHint(b, c(0, 2))).toBe('横向偏离停车位');
  });

  it('出场通道朝 -X，前后方向相反', () => {
    const o = STOP_BOXES.outLane;
    // 沿行驶方向（-X）前进 1 m 仍在框内
    expect(checkBox(o, o.x - 1, o.z, Math.PI, 10 * DEG).ok).toBe(true);
    expect(checkBox(o, o.x + 3.5, o.z, Math.PI, 10 * DEG).ok).toBe(false);
  });
});

describe('场内路线', () => {
  it('从集卡附近的航点开始', () => {
    const r = routeFor('rs', 'gantry', 200, -36);
    expect(r[0][0]).toBe(200);
    expect(routeFor('rs', 'rs', 140, -36).length).toBe(0);
  });
});
