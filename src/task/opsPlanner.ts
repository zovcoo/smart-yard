/** 吊装作业规划（纯逻辑，便于单测） */

export type SurfKind = 'stack' | 'truck' | 'wagon';
export type OpKind = 'truck→stack' | 'wagon→stack' | 'stack→truck' | 'truck→wagon' | 'stack→wagon' | 'wagon→truck';

export interface PlanSurface {
  id: string;
  kind: SurfKind;
  count: number;
  max: number;
  /** 到集卡停车位的距离，用于就近选择 */
  dist: number;
}

export interface PlannedOp { kind: OpKind; from: string; to: string }

export const OP_LABELS: Record<OpKind, string> = {
  'truck→stack': '卸车（集卡 → 堆场）',
  'wagon→stack': '火车卸箱（平车 → 堆场）',
  'stack→truck': '装车（堆场 → 集卡）',
  'truck→wagon': '装火车（集卡 → 平车）',
  'stack→wagon': '装火车（堆场 → 平车）',
  'wagon→truck': '火车卸箱装车（平车 → 集卡）',
};

const FALLBACK: Record<OpKind, OpKind[]> = {
  'truck→stack': ['truck→wagon'],
  'truck→wagon': ['truck→stack'],
  'wagon→stack': ['stack→wagon', 'wagon→truck'],
  'stack→wagon': ['wagon→stack'],
  'stack→truck': ['wagon→truck'],
  'wagon→truck': ['stack→truck'],
};

export const RS_TEMPLATE: OpKind[] = ['truck→stack', 'wagon→stack', 'stack→truck'];
export const GANTRY_TEMPLATE: OpKind[] = ['truck→wagon', 'stack→truck', 'wagon→stack'];

/**
 * 按模板生成 count 次作业。模拟各落箱面的箱数变化，保证每一步都可执行；
 * 本次作业刚放下的箱子不会再被选为源箱。
 */
export function planOps(template: OpKind[], count: number, surfaces: PlanSurface[]): PlannedOp[] {
  const s = surfaces.map((x) => ({ ...x, touched: false }));
  const byDist = <T extends { dist: number }>(a: T[]): T[] => [...a].sort((p, q) => p.dist - q.dist);
  const source = (k: SurfKind) => byDist(s.filter((x) => x.kind === k && x.count > 0 && !x.touched))[0];
  const target = (k: SurfKind) => {
    const free = s.filter((x) => x.kind === k && x.count < x.max);
    // 堆场优先放低层，平车和集卡只能放一层
    return [...free].sort((p, q) => p.count - q.count || p.dist - q.dist)[0];
  };
  const ops: PlannedOp[] = [];
  for (let i = 0; ops.length < count && i < count * 4; i++) {
    const want = template[i % template.length];
    for (const kind of [want, ...FALLBACK[want]]) {
      const [a, b] = kind.split('→') as [SurfKind, SurfKind];
      const from = source(a), to = target(b);
      if (!from || !to || from === to) continue;
      from.count--;
      to.count++;
      to.touched = true;
      ops.push({ kind, from: from.id, to: to.id });
      break;
    }
  }
  return ops;
}
