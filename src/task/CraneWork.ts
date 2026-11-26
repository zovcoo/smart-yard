import type { Machine } from '../core/Machine';

/** 一段吊机作业（正面吊或龙门吊），由 TaskManager 驱动 */
export interface CraneWork {
  readonly machine: Machine;
  readonly name: '正面吊' | '龙门吊';
  /** 全部吊装完成，或已中止 */
  readonly done: boolean;
  /** 本次已完成 / 计划的吊装次数 */
  readonly completed: number;
  readonly total: number;
  /** 进度文字，例如 2/3 */
  readonly progress: string;
  start(count: number): void;
  update(dt: number): void;
  stop(): void;
  /** 提前结束：吊具上的箱子放回原位 */
  abort(): void;
  /** 任务面板上的当前操作提示 */
  instruction(): string;
  /** 当前目标点（源箱或目标位），小地图用 */
  goal(): [number, number] | null;
}
