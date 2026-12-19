import { describe, expect, it } from 'vitest';
import { statusOfDays, statusOfForecast } from '../../src/lib/status';

describe('状態の3色（緑・黄・赤）', () => {
  it('期限までの日数：過ぎたら赤、30日以内は黄、それより先は緑', () => {
    expect(statusOfDays(-1)).toBe('danger');
    expect(statusOfDays(0)).toBe('caution');
    expect(statusOfDays(30)).toBe('caution');
    expect(statusOfDays(31)).toBe('good');
  });

  it('オイル・フィルターの目安：距離か日数のどちらかを過ぎたら赤、近ければ黄、それ以外は緑', () => {
    expect(statusOfForecast({ remainingKm: 0, remainingDays: 100 }, true)).toBe('danger');
    expect(statusOfForecast({ remainingKm: 2000, remainingDays: -1 }, true)).toBe('danger');
    expect(statusOfForecast({ remainingKm: 300, remainingDays: 40 }, true)).toBe('caution');
    expect(statusOfForecast({ remainingKm: 3000, remainingDays: null }, false)).toBe('good');
    expect(statusOfForecast({ remainingKm: null, remainingDays: null }, false)).toBe('good');
  });
});
