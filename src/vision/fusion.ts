import { isValidContainerNo } from '../data/iso6346';
import type { DamageFace } from '../data/generators';

/** 单路相机的最终结果 */
export interface CamResult { cam: string; text: string; conf: number }

export interface ContainerFusion {
  text: string;
  conf: number;
  checkOk: boolean;
  perCam: CamResult[];
}

/** 多路箱号按字符加权投票，再用 ISO 6346 校验位验证 */
export function voteContainerNo(results: CamResult[]): ContainerFusion | null {
  const valid = results.filter((r) => r.text.length === 11);
  if (!valid.length) return null;
  let text = '';
  let share = 0;
  const total = valid.reduce((s, r) => s + r.conf, 0);
  for (let i = 0; i < 11; i++) {
    const w = new Map<string, number>();
    for (const r of valid) w.set(r.text[i], (w.get(r.text[i]) ?? 0) + r.conf);
    const [ch, weight] = [...w.entries()].sort((a, b) => b[1] - a[1])[0];
    text += ch;
    share += weight / total;
  }
  const avgConf = total / valid.length;
  let conf = (share / 11) * avgConf + (valid.length > 1 ? 0.01 : 0);
  let checkOk = isValidContainerNo(text);
  if (!checkOk) {
    // 投票结果校验失败时，取置信度最高且校验通过的单路结果
    const alt = valid.filter((r) => isValidContainerNo(r.text)).sort((a, b) => b.conf - a.conf)[0];
    if (alt) {
      text = alt.text;
      conf = alt.conf;
      checkOk = true;
    }
  }
  return { text, conf: Math.min(0.999, conf), checkOk, perCam: results };
}

export interface DamageObs { id: string; text: string; conf: number; cam: string; face: DamageFace }
export interface DamageFusion { id: string; text: string; conf: number; cams: string[]; face: DamageFace }

/** 箱损按 id 去重取并集 */
export function mergeDamages(obs: DamageObs[]): DamageFusion[] {
  const map = new Map<string, DamageFusion>();
  for (const o of obs) {
    const d = map.get(o.id);
    if (!d) map.set(o.id, { id: o.id, text: o.text, conf: o.conf, cams: [o.cam], face: o.face });
    else {
      d.conf = Math.max(d.conf, o.conf);
      if (!d.cams.includes(o.cam)) d.cams.push(o.cam);
    }
  }
  return [...map.values()];
}

export const ALL_FACES: DamageFace[] = ['front', 'rear', 'left', 'right', 'roof'];

export interface GateFusion {
  plate: CamResult | null;
  container: ContainerFusion | null;
  damages: DamageFusion[];
  coveredFaces: DamageFace[];
  uncoveredFaces: DamageFace[];
  manualReview: boolean;
}

export function fuseGate(input: {
  plates: CamResult[];
  containerNos: CamResult[];
  damages: DamageObs[];
  coveredFaces: Set<DamageFace>;
  hasContainer: boolean;
}): GateFusion {
  const plate = [...input.plates].sort((a, b) => b.conf - a.conf)[0] ?? null;
  const container = input.hasContainer ? voteContainerNo(input.containerNos) : null;
  const covered = ALL_FACES.filter((f) => input.coveredFaces.has(f));
  return {
    plate,
    container,
    damages: input.hasContainer ? mergeDamages(input.damages) : [],
    coveredFaces: covered,
    uncoveredFaces: input.hasContainer ? ALL_FACES.filter((f) => !input.coveredFaces.has(f)) : [],
    manualReview: !plate || (input.hasContainer && (!container || !container.checkOk)),
  };
}
