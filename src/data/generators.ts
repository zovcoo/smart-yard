import { makeContainerNo } from './iso6346';
import { Rng, pick, randInt, randRange } from './rng';

/** 箱主代码与配色 */
export const OWNERS: { code: string; color: string }[] = [
  { code: 'COS', color: '#2f5fa8' },
  { code: 'CSN', color: '#3b6fb6' },
  { code: 'TGH', color: '#c9c3b5' },
  { code: 'MSC', color: '#e3d8b8' },
  { code: 'OOL', color: '#6c7a89' },
  { code: 'CMA', color: '#1d3f6e' },
  { code: 'EGH', color: '#2e7d4f' },
  { code: 'HLX', color: '#d9762b' },
  { code: 'TCN', color: '#8b2f2f' },
  { code: 'SEG', color: '#b6402e' },
];

export interface ContainerSpec {
  no: string;
  sizeType: '45G1' | '42G1';
  height: number;
  color: string;
  damages: DamageSpec[];
}

export type DamageFace = 'front' | 'rear' | 'left' | 'right' | 'roof';
export type DamageType = 'dent' | 'hole' | 'rust' | 'deform' | 'scratch';

export interface DamageSpec {
  id: string;
  face: DamageFace;
  /** 面内归一化坐标：u 沿面宽（从观察者左到右），v 沿面高（从下到上） */
  u: number;
  v: number;
  size: number;
  type: DamageType;
}

export const DAMAGE_NAMES: Record<DamageType, string> = {
  dent: '凹陷', hole: '破洞', rust: '锈蚀', deform: '变形', scratch: '划痕',
};

export const FACE_NAMES: Record<DamageFace, string> = {
  front: '前端', rear: '箱门端', left: '左侧', right: '右侧', roof: '箱顶',
};

const third = (t: number, lo: string, mid: string, hi: string): string => (t < 1 / 3 ? lo : t > 2 / 3 ? hi : mid);

/** 箱损位置描述，例如"右侧 · 前部 · 上部" */
export function damageLocation(d: DamageSpec): string {
  const face = FACE_NAMES[d.face];
  const vert = third(d.v, '下部', '中部', '上部');
  switch (d.face) {
    case 'right': return `${face} · ${third(d.u, '后部', '中部', '前部')} · ${vert}`;
    case 'left': return `${face} · ${third(1 - d.u, '后部', '中部', '前部')} · ${vert}`;
    case 'roof': return `${face} · ${third(d.u, '后部', '中部', '前部')} · ${third(d.v, '靠右', '居中', '靠左')}`;
    default: return `${face} · ${third(d.u, '左侧', '中间', '右侧')} · ${vert}`;
  }
}

let damageSeq = 0;

export function makeDamage(rng: Rng, face?: DamageFace, type?: DamageType): DamageSpec {
  const faces: DamageFace[] = ['right', 'right', 'left', 'left', 'roof', 'front', 'rear'];
  const types: DamageType[] = ['dent', 'dent', 'hole', 'rust', 'rust', 'deform', 'scratch'];
  const f = face ?? pick(rng, faces);
  const t = type ?? pick(rng, types);
  return {
    id: `dmg-${++damageSeq}`,
    face: f,
    u: randRange(rng, 0.15, 0.85),
    v: randRange(rng, 0.2, 0.8),
    size: t === 'scratch' ? randRange(rng, 0.6, 1.1) : randRange(rng, 0.35, 0.8),
    type: t,
  };
}

const usedNos = new Set<string>();

export function makeContainerSpec(rng: Rng, damageChance = 0.3): ContainerSpec {
  const owner = pick(rng, OWNERS);
  let no: string;
  do no = makeContainerNo(owner.code, randInt(rng, 100000, 999999)); while (usedNos.has(no));
  usedNos.add(no);
  const hc = rng() < 0.65;
  const damages: DamageSpec[] = [];
  if (rng() < damageChance) {
    const n = randInt(rng, 1, 2);
    for (let i = 0; i < n; i++) damages.push(makeDamage(rng));
  }
  return { no, sizeType: hc ? '45G1' : '42G1', height: hc ? 2.896 : 2.591, color: owner.color, damages };
}

const PROVINCES = ['鲁', '津', '冀', '辽', '沪', '苏', '浙', '粤'];
const PLATE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** 黄牌：省简称 + 字母 + · + 5 位 */
export function makePlate(rng: Rng): string {
  const pool = PLATE_LETTERS + '0123456789'.repeat(3);
  let tail = '';
  for (let i = 0; i < 5; i++) tail += i === 0 ? String(randInt(rng, 0, 9)) : pool[randInt(rng, 0, pool.length - 1)];
  return `${pick(rng, PROVINCES)}${pick(rng, PLATE_LETTERS.split(''))}·${tail}`;
}

const WAGON_TYPES: { type: string; prefix: string }[] = [
  { type: 'X70', prefix: '50' },
  { type: 'X2K', prefix: '52' },
  { type: 'X4K', prefix: '54' },
];

/** 平车车号：车型 + 7 位数字，例如 X70 5012345 */
export function makeWagonNo(rng: Rng): string {
  const w = pick(rng, WAGON_TYPES);
  return `${w.type} ${w.prefix}${String(randInt(rng, 0, 99999)).padStart(5, '0')}`;
}

/** 作业单号：ZY + 日期 + 4 位流水 */
export function makeTaskNo(date: Date, seq: number): string {
  const d = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return `ZY${d}-${String(seq).padStart(4, '0')}`;
}
