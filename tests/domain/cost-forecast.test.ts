import { describe, expect, it } from 'vitest';
import { forecastNext12Months, ownershipCost, type ExpenseLike } from '../../supabase/functions/_shared/domain/costs.ts';
import { fuelEconomyTrend, type FuelEconomySegment } from '../../supabase/functions/_shared/domain/fuel.ts';

const e = (date: string, category: ExpenseLike['category'], amountYen: number): ExpenseLike => ({ date, category, amountYen });

describe('今後12か月の維持費の見込み', () => {
  it('記録が無ければ出さない', () => {
    expect(forecastNext12Months([], '2026-11-29', null)).toBeNull();
  });

  it('1年分の記録はそのまま、満たなければ月平均から12か月分に伸ばす。保険・税は伸ばさない', () => {
    const f = forecastNext12Months(
      [e('2026-09-10', 'fuel', 6000), e('2026-10-10', 'fuel', 6000), e('2026-11-10', 'fuel', 6000), e('2026-10-01', 'insurance', 48000)],
      '2026-11-29',
      null,
    )!;
    expect(f.basisMonths).toBe(3);
    expect(f.byCategory).toEqual([
      { category: 'fuel', totalYen: 72000 },
      { category: 'insurance', totalYen: 48000 },
    ]);
    expect(f.totalYen).toBe(120000);
    expect(f.shaken).toBe('not_due');
  });

  it('1年より前の記録は見込みに使わない', () => {
    const f = forecastNext12Months([e('2025-06-01', 'repair', 200000), e('2026-06-01', 'parking_toll', 1200)], '2026-11-29', null)!;
    expect(f.basisMonths).toBe(12);
    expect(f.byCategory).toEqual([{ category: 'parking_toll', totalYen: 1200 }]);
  });

  it('車検は今後12か月に満了があるときだけ、前回の金額を見込む', () => {
    const expenses = [e('2025-03-01', 'shaken', 98000), e('2026-11-01', 'fuel', 5000)];
    expect(forecastNext12Months(expenses, '2026-11-29', '2027-03-01')!.shaken).toBe('included');
    expect(forecastNext12Months(expenses, '2026-11-29', '2027-03-01')!.byCategory[0]).toEqual({ category: 'shaken', totalYen: 98000 });
    expect(forecastNext12Months(expenses, '2026-11-29', '2028-03-01')!.shaken).toBe('not_due');
    expect(forecastNext12Months([e('2026-11-01', 'fuel', 5000)], '2026-11-29', '2027-03-01')!.shaken).toBe('due_amount_unknown');
  });
});

describe('トータルコスト', () => {
  it('購入額＋維持費−売却額。購入額が分からなければ出さない', () => {
    const expenses = [e('2026-01-01', 'fuel', 5000), e('2026-02-01', 'repair', 15000)];
    expect(ownershipCost(1500000, 600000, expenses)).toEqual({ totalYen: 920000, purchaseYen: 1500000, runningYen: 20000, saleYen: 600000 });
    expect(ownershipCost(null, 600000, expenses)).toBeNull();
  });
});

describe('燃費の推移', () => {
  const seg = (kmPerLiter: number): FuelEconomySegment => ({ from: '2026-01-01', to: '2026-01-10', distanceKm: kmPerLiter * 30, liters: 30, kmPerLiter });

  it('区間が3つ未満なら出さない', () => {
    expect(fuelEconomyTrend([seg(15), seg(15)])).toBeNull();
  });

  it('直近が前の平均より10%以上悪ければ確認項目を出す', () => {
    const t = fuelEconomyTrend([seg(15), seg(15), seg(12)])!;
    expect(t.trend).toBe('worse');
    expect(t.changePercent).toBe(-20);
    expect(t.tips[0]).toContain('空気圧');
  });

  it('変わらなければ stable', () => {
    expect(fuelEconomyTrend([seg(15), seg(15), seg(14.5)])!.trend).toBe('stable');
    expect(fuelEconomyTrend([seg(12), seg(12), seg(14)])!.trend).toBe('better');
  });
});
