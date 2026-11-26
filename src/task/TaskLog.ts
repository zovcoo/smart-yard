import type { GateFusion } from '../vision/fusion';

export interface GateRecord {
  laneId: 'in' | 'out';
  laneName: string;
  time: Date;
  fusion: GateFusion;
  /** 各路相机识别到的箱号（未识别为 null） */
  camNos: { cam: string; text: string | null; conf: number }[];
  sizeType: string | null;
  hasContainer: boolean;
  /** 侧面全景（dataURL，已标注识别区域） */
  panorama: string;
  /** 识别区域截图：plate、container、dmg:<id> */
  crops: Record<string, string>;
}

export interface Reading { text: string; conf: number; cam: string }

export interface OpRecord {
  time: Date;
  machine: '正面吊' | '龙门吊';
  label: string;
  from: string;
  to: string;
  container: Reading | null;
  wagon: Reading | null;
  /** 是否需要读车号（源或目标是平车） */
  needWagon: boolean;
  truthNo: string;
}

export class TaskLog {
  start = new Date();
  end: Date | null = null;
  gateIn: GateRecord | null = null;
  gateOut: GateRecord | null = null;
  ops: OpRecord[] = [];

  constructor(readonly taskNo: string, readonly plate: string, readonly containerNo: string | null) {}
}

export const fmtTime = (d: Date): string =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
