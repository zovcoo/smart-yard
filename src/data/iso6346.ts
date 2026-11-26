/** ISO 6346 集装箱箱号：3 位箱主代码 + 设备类别 U + 6 位序号 + 1 位校验码 */

const LETTER_VALUES: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  let v = 10;
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (v % 11 === 0) v++;
    map[ch] = v++;
  }
  return map;
})();

function charValue(ch: string): number {
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48;
  const v = LETTER_VALUES[ch];
  if (v === undefined) throw new Error(`非法字符: ${ch}`);
  return v;
}

/** 由前 10 位计算校验码 */
export function checkDigit(first10: string): number {
  if (!/^[A-Z]{4}\d{6}$/.test(first10)) throw new Error(`箱号格式错误: ${first10}`);
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += charValue(first10[i]) * 2 ** i;
  return (sum % 11) % 10;
}

/** 校验完整 11 位箱号 */
export function isValidContainerNo(no: string): boolean {
  if (!/^[A-Z]{4}\d{7}$/.test(no)) return false;
  return checkDigit(no.slice(0, 10)) === Number(no[10]);
}

export function makeContainerNo(owner: string, serial: number): string {
  const first10 = `${owner}U${String(serial).padStart(6, '0')}`;
  return first10 + checkDigit(first10);
}

/** 显示格式：CSNU 123456 7 */
export function formatContainerNo(no: string): string {
  return `${no.slice(0, 4)} ${no.slice(4, 10)} ${no.slice(10)}`;
}
