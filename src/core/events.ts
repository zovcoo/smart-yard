import type { GateRecord, OpRecord } from '../task/TaskLog';

export type LaneId = 'in' | 'out';

export interface GameEvents extends Record<string, unknown> {
  'lane:enter': { lane: LaneId };
  'lane:result': { lane: LaneId; record: GateRecord };
  'lane:open': { lane: LaneId };
  'lane:exit': { lane: LaneId };
  'lane:wrong': { lane: LaneId };
  'crane:op': { record: OpRecord };
  'crane:done': { machine: 'rs' | 'gantry' };
}
