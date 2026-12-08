import { describe, expect, it } from 'vitest';
import { parseParkingSign } from '../../src/lib/parking';

describe('駐車場の看板の読み取り', () => {
  it.each([
    [['地下2階', 'C-12'], { floor: 'B2', spot: 'C-12' }],
    [['Ｂ１', '柱 Ａ３'], { floor: 'B1', spot: 'A3' }],
    [['3F', 'D 05'], { floor: '3F', spot: 'D05' }],
    [['ここは 4階 です', '区画：12'], { floor: '4F', spot: '12' }],
    [['屋上駐車場', 'E-1'], { floor: '屋上', spot: 'E-1' }],
    [['出口はこちら'], { floor: null, spot: null }],
  ])('%j', (lines, expected) => {
    expect(parseParkingSign(lines)).toEqual(expected);
  });

  it('階の表記を柱の番号にしない', () => {
    expect(parseParkingSign(['B2'])).toEqual({ floor: 'B2', spot: null });
  });
});
