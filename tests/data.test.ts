import { describe, expect, it } from 'vitest';
import { checkDigit, formatContainerNo, isValidContainerNo, makeContainerNo } from '../src/data/iso6346';
import { damageLocation, makeContainerSpec, makePlate, makeTaskNo, makeWagonNo } from '../src/data/generators';
import { makeRng } from '../src/data/rng';

describe('ISO 6346', () => {
  it('计算已知样例的校验位', () => {
    expect(checkDigit('CSQU305438')).toBe(3);
    expect(checkDigit('MSKU907032')).toBe(3);
  });

  it('校验位余 10 记为 0', () => {
    // 找一个 sum % 11 === 10 的样例并确认结果为 0
    let found = false;
    for (let s = 0; s < 2000 && !found; s++) {
      const first10 = `ABCU${String(s).padStart(6, '0')}`;
      let sum = 0;
      const vals: Record<string, number> = { A: 10, B: 12, C: 13, U: 32 };
      for (let i = 0; i < 10; i++) sum += (vals[first10[i]] ?? Number(first10[i])) * 2 ** i;
      if (sum % 11 === 10) {
        expect(checkDigit(first10)).toBe(0);
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('验证完整箱号', () => {
    expect(isValidContainerNo('CSQU3054383')).toBe(true);
    expect(isValidContainerNo('CSQU3054384')).toBe(false);
    expect(isValidContainerNo('CSQU305438')).toBe(false);
    expect(isValidContainerNo(makeContainerNo('COS', 123456))).toBe(true);
    expect(formatContainerNo('CSQU3054383')).toBe('CSQU 305438 3');
  });
});

describe('生成器', () => {
  const rng = makeRng(7);

  it('生成合法箱号且不重复', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const s = makeContainerSpec(rng);
      expect(isValidContainerNo(s.no)).toBe(true);
      expect(seen.has(s.no)).toBe(false);
      seen.add(s.no);
    }
  });

  it('车牌、车号、作业单号格式', () => {
    for (let i = 0; i < 50; i++) {
      expect(makePlate(rng)).toMatch(/^[鲁津冀辽沪苏浙粤][A-HJ-NP-Z]·[0-9][A-HJ-NP-Z0-9]{4}$/);
      expect(makeWagonNo(rng)).toMatch(/^X(70|2K|4K) \d{7}$/);
    }
    expect(makeTaskNo(new Date(2026, 10, 25), 3)).toBe('ZY20261125-0003');
  });

  it('箱损位置描述', () => {
    expect(damageLocation({ id: 'd', face: 'right', u: 0.9, v: 0.9, size: 0.5, type: 'dent' })).toBe('右侧 · 前部 · 上部');
    expect(damageLocation({ id: 'd', face: 'left', u: 0.9, v: 0.1, size: 0.5, type: 'dent' })).toBe('左侧 · 后部 · 下部');
    expect(damageLocation({ id: 'd', face: 'rear', u: 0.5, v: 0.5, size: 0.5, type: 'dent' })).toBe('箱门端 · 中间 · 中部');
    expect(damageLocation({ id: 'd', face: 'roof', u: 0.1, v: 0.9, size: 0.5, type: 'rust' })).toBe('箱顶 · 后部 · 靠左');
  });
});
