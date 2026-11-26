import { GANTRY, LANE, LANES, Pose2, RS_ZONE, TRUCK, XZ } from '../world/layout';
import { laneToWorld, wrapAngle } from '../core/util';

/** 停车框：箱中心的目标位姿，以及向后、向前、横向的容差 */
export interface StopBox extends Pose2 { tolBack: number; tolFwd: number; tolLat: number }

const laneBox = (i: number): StopBox => {
  const l = LANES[i];
  const [x, z] = laneToWorld(l.origin, l.yaw, LANE.stopBoxU, 0);
  return { x, z, yaw: l.yaw, tolBack: LANE.stopTol.back, tolFwd: LANE.stopTol.fwd, tolLat: LANE.stopTol.lat };
};

/** 作业区停车位：吊机按集卡实际位置作业，容差可以放宽 */
const YARD_TOL = { tolBack: 2.5, tolFwd: 2.5, tolLat: 1.5 };

export const STOP_BOXES = {
  inLane: laneBox(0),
  outLane: laneBox(1),
  rs: { ...RS_ZONE.truckBox, ...YARD_TOL } as StopBox,
  gantry: { ...GANTRY.truckBox, ...YARD_TOL } as StopBox,
};

export interface BoxCheck { ok: boolean; along: number; lat: number; yawOk: boolean }

/** 箱中心 (cx, cz)、车头朝向 yaw 是否在停车框内 */
export function checkBox(box: StopBox, cx: number, cz: number, yaw: number, maxYaw: number): BoxCheck {
  const dx = cx - box.x, dz = cz - box.z;
  const along = dx * Math.cos(box.yaw) - dz * Math.sin(box.yaw);
  const lat = dx * Math.sin(box.yaw) + dz * Math.cos(box.yaw);
  const yawOk = Math.abs(wrapAngle(yaw - box.yaw)) <= maxYaw;
  return { ok: along >= -box.tolBack && along <= box.tolFwd && Math.abs(lat) <= box.tolLat && yawOk, along, lat, yawOk };
}

/** 停车提示文字 */
export function boxHint(box: StopBox, c: BoxCheck): string {
  if (!c.yawOk) return '车身未摆正';
  if (c.along < -box.tolBack) return `请继续向前 ${(-box.tolBack - c.along).toFixed(1)} m`;
  if (c.along > box.tolFwd) return `已越过停车位 ${(c.along - box.tolFwd).toFixed(1)} m，请倒车`;
  if (Math.abs(c.lat) > box.tolLat) return '横向偏离停车位';
  return '';
}

/** 弯道按半径 15 m 的圆弧取点（集卡最小转弯半径约 14 m） */
const OUT_TAIL: XZ[] = [[60, -3.5], [48, -4.3], [40, -4.5], [STOP_BOXES.outLane.x, STOP_BOXES.outLane.z]];

/** 各段路线（箱中心轨迹） */
export const ROUTES: Record<'toInLane' | 'toRS' | 'toGantry' | 'rsToOut' | 'gantryToOut' | 'exit', XZ[]> = {
  toInLane: [[-45, 4.5], [-20, 4.5], [0, 4.5], [STOP_BOXES.inLane.x, STOP_BOXES.inLane.z]],
  toRS: [
    [STOP_BOXES.inLane.x, 4.5], [40, 4.5], [60, 4.5], [67.5, 2.5], [73, -3], [75, -10.5],
    [75, -21], [77, -28.5], [82.5, -34], [90, -36], [RS_ZONE.truckBox.x, RS_ZONE.truckBox.z],
  ],
  toGantry: [[RS_ZONE.truckBox.x, -36], [200, -36], [GANTRY.truckBox.x, GANTRY.truckBox.z]],
  rsToOut: [
    [RS_ZONE.truckBox.x, -36], [175, -36], [182.5, -34], [188, -28.5], [190, -21],
    [190, -18.5], [188, -11], [182.5, -5.5], [175, -3.5], ...OUT_TAIL,
  ],
  gantryToOut: [
    [GANTRY.truckBox.x, -36], [315, -36], [322.5, -34], [328, -28.5], [330, -21],
    [330, -18.5], [328, -11], [322.5, -5.5], [315, -3.5], ...OUT_TAIL,
  ],
  exit: [[STOP_BOXES.outLane.x, -4.5], [0, -4.5], [-25, -4.5]],
};

export type Place = 'in' | 'rs' | 'gantry';
export type Dest = 'rs' | 'gantry' | 'out';

/** 从龙门吊绕东支路、主路西行，再经西支路回到正面吊停车位 */
const GANTRY_TO_RS: XZ[] = [
  [GANTRY.truckBox.x, -36], [315, -36], [322.5, -34], [328, -28.5], [330, -21],
  [330, -18.5], [328, -11], [322.5, -5.5], [315, -3.5], [90, -3.5], [82.5, -5.5], [77, -11], [75, -18.5],
  [75, -21], [77, -28.5], [82.5, -34], [90, -36], [RS_ZONE.truckBox.x, RS_ZONE.truckBox.z],
];

const join = (...parts: XZ[][]): XZ[] => parts.reduce<XZ[]>((acc, p) => (acc.length ? [...acc, ...p.slice(1)] : [...p]), []);

/** 场内路线：按集卡最近到过的位置和目的地取一条，再从离集卡最近的航点开始 */
export function routeFor(from: Place, to: Dest, x: number, z: number): XZ[] {
  const table: Record<Place, Record<Dest, XZ[]>> = {
    in: { rs: ROUTES.toRS, gantry: join(ROUTES.toRS, ROUTES.toGantry), out: join(ROUTES.toRS, ROUTES.rsToOut) },
    rs: { rs: [], gantry: ROUTES.toGantry, out: ROUTES.rsToOut },
    gantry: { rs: GANTRY_TO_RS, gantry: [], out: ROUTES.gantryToOut },
  };
  const r = table[from][to];
  if (r.length < 2) return r;
  let best = 0, bd = Infinity;
  r.forEach(([px, pz], i) => {
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  });
  return r.slice(Math.min(best, r.length - 2));
}

/** 箱中心位姿 → 集卡后轴位姿 */
export const truckPoseForBox = (b: Pose2): Pose2 => ({
  x: b.x - Math.cos(b.yaw) * TRUCK.containerX, z: b.z + Math.sin(b.yaw) * TRUCK.containerX, yaw: b.yaw,
});

/** 传送目的地（集卡后轴位姿） */
export const TELEPORTS: Record<Dest | 'inLane', Pose2> = {
  inLane: { x: -28, z: 4.5, yaw: 0 },
  rs: truckPoseForBox(STOP_BOXES.rs),
  gantry: truckPoseForBox(STOP_BOXES.gantry),
  out: { x: 64, z: -3.5, yaw: Math.PI },
};
