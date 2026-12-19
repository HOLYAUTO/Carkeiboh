import { describe, expect, it } from 'vitest';
import { parseTirePressureLabel } from '../../src/lib/tire-label';

describe('指定空気圧のラベルの読み取り', () => {
  it('前輪・後輪の値を読む（kPa と kgf/cm² の併記）', () => {
    expect(parseTirePressureLabel(['タイヤ空気圧', '前輪 240kPa (2.4kgf/cm²)', '後輪 230kPa (2.3kgf/cm²)'])).toEqual({ frontKpa: 240, rearKpa: 230 });
  });

  it('英語の表記と全角の数字も読む', () => {
    expect(parseTirePressureLabel(['TIRE PRESSURE', 'FRONT ２５０ｋＰａ  REAR 240 kPa'])).toEqual({ frontKpa: 250, rearKpa: 240 });
  });

  it('前後の印が1つ前の行にあっても読む', () => {
    expect(parseTirePressureLabel(['前輪', '230kPa', '後輪', '220kPa'])).toEqual({ frontKpa: 230, rearKpa: 220 });
  });

  it('値が1つだけなら前後とも同じ。スペアタイヤの値は使わない', () => {
    expect(parseTirePressureLabel(['空気圧 240kPa', 'スペアタイヤ 420kPa'])).toEqual({ frontKpa: 240, rearKpa: 240 });
  });

  it('F・R の1文字の印を読み、KGF の F は印とみなさない', () => {
    expect(parseTirePressureLabel(['F 240kPa(2.4kgf/cm2) R 220kPa(2.2kgf/cm2)'])).toEqual({ frontKpa: 240, rearKpa: 220 });
  });

  it('kgf/cm² だけなら kPa に直す', () => {
    expect(parseTirePressureLabel(['前 2.5kgf/cm2', '後 2.3kgf/cm2'])).toEqual({ frontKpa: 250, rearKpa: 230 });
  });

  it('前後の区別がつかない値が複数あるとき・読めないときは推測しない', () => {
    expect(parseTirePressureLabel(['240kPa', '230kPa'])).toBeNull();
    expect(parseTirePressureLabel(['タイヤ空気圧'])).toBeNull();
    expect(parseTirePressureLabel(['最大 1200kPa'])).toBeNull();
  });
});
