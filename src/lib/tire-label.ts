/**
 * 指定空気圧のラベル（運転席のドアの開口部）を、端末で読んだ文字から読み取る。React Native に依存しない（試験から読むため）。
 * ラベルの書き方は車種で違うため、読めた値は必ず利用者に確かめてもらう（入力欄に入れるだけで、保存はしない）。
 */

export interface TirePressureLabel {
  frontKpa: number;
  rearKpa: number;
}

const MIN_KPA = 100;
const MAX_KPA = 900;
/** 応急用タイヤ（スペア）の値は使わない */
const SPARE = /スペア|SPARE|TEMPORARY|応急|テンポラリー/;
/** F・R の1文字は、ほかの英字（KGF など）の一部でないときだけ印とみなす */
const FRONT = /前輪|前|FRONT|(?<![A-Z])FR?(?![A-Z])/;
const REAR = /後輪|後|REAR|(?<![A-Z])RR?(?![A-Z])/;

function normalize(line: string): string {
  return line
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[．]/g, '.')
    .toUpperCase();
}

interface Found {
  kpa: number;
  /** 値の前（同じ行か、1つ前の行）に書かれた前輪・後輪の印 */
  side: 'front' | 'rear' | null;
}

/** 行の中の値（kPa。kPa が無く kgf/cm² だけなら ×100 で kPa に直す。ラベルは 2.4kgf/cm² を 240kPa と書くため） */
function valuesIn(line: string): { kpa: number; index: number }[] {
  const out: { kpa: number; index: number }[] = [];
  for (const m of line.matchAll(/(?<![\d.])(\d{3})\s*K\s*P\s*A/g)) out.push({ kpa: Number(m[1]), index: m.index ?? 0 });
  if (out.length === 0) {
    for (const m of line.matchAll(/(?<![\d.])(\d\.\d{1,2})\s*K\s*G\s*F/g)) out.push({ kpa: Math.round(Number(m[1]) * 100), index: m.index ?? 0 });
  }
  return out.filter((v) => v.kpa >= MIN_KPA && v.kpa <= MAX_KPA);
}

function sideBefore(text: string): 'front' | 'rear' | null {
  // いちばん近い印を使う
  const f = Math.max(...[...text.matchAll(new RegExp(FRONT, 'g'))].map((m) => m.index ?? -1), -1);
  const r = Math.max(...[...text.matchAll(new RegExp(REAR, 'g'))].map((m) => m.index ?? -1), -1);
  if (f < 0 && r < 0) return null;
  return f > r ? 'front' : 'rear';
}

/**
 * 読み取った行から前輪・後輪の指定空気圧を出す。値が1つしか無ければ前後とも同じとみなす。
 * 前後の区別がつかない値が2つ以上あるときや、読み取れないときは null（推測しない）
 */
export function parseTirePressureLabel(rawLines: string[]): TirePressureLabel | null {
  const lines = rawLines.map(normalize);
  const found: Found[] = [];
  lines.forEach((line, i) => {
    if (SPARE.test(line)) return;
    for (const v of valuesIn(line)) {
      const before = line.slice(0, v.index);
      const side = sideBefore(before) ?? (i > 0 && !SPARE.test(lines[i - 1]) && valuesIn(lines[i - 1]).length === 0 ? sideBefore(lines[i - 1]) : null);
      found.push({ kpa: v.kpa, side });
    }
  });
  if (found.length === 0) return null;
  const front = found.find((f) => f.side === 'front')?.kpa;
  const rear = found.find((f) => f.side === 'rear')?.kpa;
  if (front != null && rear != null) return { frontKpa: front, rearKpa: rear };
  const distinct = [...new Set(found.map((f) => f.kpa))];
  if (distinct.length === 1) return { frontKpa: distinct[0], rearKpa: distinct[0] };
  // 片方だけ印があり、もう1つの値がある（例：前 240・230）
  if (found.length === 2 && (front != null || rear != null)) {
    const other = found.find((f) => f.side == null)?.kpa;
    if (other != null) return front != null ? { frontKpa: front, rearKpa: other } : { frontKpa: other, rearKpa: rear! };
  }
  return null;
}
