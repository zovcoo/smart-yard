import { CameraSubject } from './CameraRig';
import { ColliderWorld, OBB2 } from './collision';
import { Input } from './Input';

/** 可被玩家操控的机械（集卡、正面吊、龙门吊） */
export interface Machine extends CameraSubject {
  readonly id: 'truck' | 'rs' | 'gantry';
  readonly label: string;
  keyHints(): [string, string][];
  /** null 表示不显示车速 */
  speedKmh(): number | null;
  /** input 为 null 表示当前不受玩家控制 */
  update(dt: number, input: Input | null, colliders: ColliderWorld): void;
  /** 作为其他机械的碰撞体 */
  colliderBoxes(): OBB2[];
}
