const DEG = Math.PI / 180;

export const CONFIG = {
  /** 每次正面吊/龙门吊作业的吊装次数 */
  RS_OPS: 3,
  GANTRY_OPS: 3,

  truck: {
    maxSpeed: 40 / 3.6,
    laneSpeed: 15 / 3.6,
    reverseSpeed: 8 / 3.6,
    accel: 2.5,
    brake: 7,
    drag: 0.6,
    /** 运动学轴距与最大转角：最小转弯半径约 8 m */
    wheelbase: 7,
    maxSteer: 40 * DEG,
    steerRate: 2.0,
    /** 转角随车速衰减：实际转角 = 输入 / (1 + 车速 / steerFade) */
    steerFade: 25,
  },

  rs: {
    maxSpeed: 15 / 3.6,
    reverseSpeed: 10 / 3.6,
    accel: 1.6,
    brake: 4,
    wheelbase: 6,
    maxSteer: 45 * DEG,
    steerRate: 1.2,
    spreaderSpeed: 1.6,
    rotateSpeed: 40 * DEG,
  },

  gantry: {
    travelSpeed: 4,
    trolleySpeed: 2.5,
    hoistSpeed: 2,
    accel: 2.5,
  },

  vision: {
    tickHz: 12,
    sensorH: 1080,
    minCharPx: 12,
    evidence: 0.6,
    damageEvidence: 0.4,
    maxRange: 45,
    maxAngle: 70 * DEG,
  },

  /** 吊具对位容差：投影重合度、角度、吊具底面到目标顶面的高度 */
  lock: { overlap: 0.6, yaw: 15 * DEG, height: 1.5 },
  /** 停车判定容差 */
  park: { yaw: 10 * DEG, speed: 0.2, hold: 1.0 },

  feed: { w: 320, h: 180 },
};

export { DEG };
