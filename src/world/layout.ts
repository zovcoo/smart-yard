/**
 * 世界布局：所有坐标的唯一数据源。
 * 单位米；Y 向上，+X 东，+Z 南。朝向 yaw 的前进方向为 (cos yaw, 0, -sin yaw)，右侧为 (sin yaw, 0, cos yaw)。
 */
const HALF_PI = Math.PI / 2;

export type XZ = [number, number];

export interface Pose2 { x: number; z: number; yaw: number }

export const CONTAINER = { L: 12.192, W: 2.438, H_GP: 2.591, H_HC: 2.896 };

/** 集卡局部坐标：原点在后轴中心，+X 车头 */
export const TRUCK = {
  front: 11.3,
  rear: -5.2,
  width: 2.5,
  deckH: 1.35,
  containerX: 0.904,
};

export const WORLD = { x0: -150, x1: 410, z0: -95, z1: 210 };
export const YARD = { x0: 0, x1: 400, z0: -80, z1: 20 };
export const SPAWN: Pose2 = { x: -60, z: 60, yaw: HALF_PI };
export const TRIGGER_ZONE = { x0: -35, x1: 0, z0: -20, z1: 20 };

export const GATE = {
  x0: 0,
  x1: 40,
  /** 罩棚抬高到 13 m，跟随视角的视线从下方穿过，不挡车 */
  canopy: { x0: 2, x1: 38, z0: -8, z1: 8, h: 13 },
  laneWidth: 4.5,
  islandHalf: 2.25,
  curbZ: 7,
};

export interface LaneDef { id: 'in' | 'out'; name: string; origin: XZ; yaw: number }

export const LANES: LaneDef[] = [
  { id: 'in', name: '进口 1 号通道', origin: [0, 4.5], yaw: 0 },
  { id: 'out', name: '出口 1 号通道', origin: [40, -4.5], yaw: Math.PI },
];

/** 通道局部坐标 (u 沿行驶方向, v 行驶方向右侧) */
export const LANE = {
  length: 40,
  camTail: { u: 4, v: 0, h: 6, pitch: -25 },
  camTop: { u: 8, v: 0, h: 9 },
  camSide: { u: 12, v: 5.5, h: 2.3, fov: 58 },
  camFront: { u: 38, v: 0, h: 5, look: [28, 1.2] as XZ, fov: 40 },
  display: { u: 28, v: -3.1, h: 3.4 },
  stopU: 32,
  barrierU: 34,
  /** 停车时箱中心的 u：车头 32 − 车头到后轴 11.3 + 箱中心 0.904 */
  stopBoxU: 21.6,
  /**
   * 停车容差（箱中心）：往前 1.6 m（车头到不了道闸），往后 3 m（车尾仍越过侧相机，全景完整），
   * 横向 1 m（车道两侧各剩约 1 m）
   */
  stopTol: { back: 3.0, fwd: 1.6, lat: 1.0 },
};

export const RAIL = {
  z: -64, x0: 60, x1: 380, gauge: 1.435,
  wagonLen: 15, wagonCount: 12, wagonX0: 100, wagonWidth: 3.0, deckH: 1.2,
  locoX0: 280, locoLen: 21,
};

export const RS_ZONE = {
  aisle: { x0: 100, x1: 170, z0: -62, z1: -42 },
  start: { x: 125, z: -50, yaw: -HALF_PI } as Pose2,
  truckBox: { x: 140, z: -36, yaw: 0 } as Pose2,
};

/** A 堆场：作业通道东端，箱长轴沿 Z；靠通道的前两列在正面吊作业范围内 */
export const STACK_A = { rows: [171.9, 174.7, 177.5, 180.3], z: -54, yaw: HALF_PI, maxTier: 3, reachable: 2 };

export const GANTRY = {
  railZN: -68.5, railZS: -27,
  xMin: 200, xMax: 284,
  trolleyMin: -66, trolleyMax: -30,
  beamH: 20, hoistMin: 0.3, hoistMax: 15.5,
  legHalfX: 7,
  start: { x: 240, trolley: -50, hoist: 12 },
  truckBox: { x: 245, z: -36, yaw: 0 } as Pose2,
};

export const STACK_B = {
  bays: [206, 219, 232, 245, 258, 271],
  rows: [-58.6, -55.8, -53.0, -50.2, -47.4, -44.6],
  yaw: 0, maxTier: 4,
};

/** 沥青路面矩形 [x0, z0, x1, z1] */
export const ROADS: [number, number, number, number][] = [
  [-66, -210, -54, 210],   // 场外公路
  [-60, -25, 0, 25],       // 门前广场
  [-60, 54, 300, 66],      // 南侧外环路
  [-2, -7, 42, 7],         // 门禁车道
  [40, -7, 336, 7],        // 场内主路
  [69, -42, 81, 0],        // 西支路
  [69, -42, 336, -30],     // 作业车道
  [184, -42, 196, 0],      // 直出支路
  [324, -42, 336, 7],      // 东支路
];

/** 建筑 [x0, z0, x1, z1, 高, 名称] */
export const BUILDINGS: [number, number, number, number, number, string][] = [
  [110, -24, 160, -12, 14, '调度中心'],
  [230, -22, 280, -12, 9, '维修车间'],
  [-120, -80, -80, -40, 12, '物流仓库'],
  [-115, 10, -85, 45, 9, '停车场管理'],
  [-125, 110, -85, 160, 15, '配送中心'],
  [40, 90, 100, 130, 11, '冷链仓库'],
  [160, 90, 230, 140, 13, '保税仓库'],
];
