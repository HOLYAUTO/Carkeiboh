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

describe('今後12か月の見込み：修理と決まった支出', () => {
  const monthly = { id: 'r1', frequency: 'monthly' as const, monthOfYear: null, dayOfMonth: 25, startsOn: '2026-01-01', endsOn: null };

  it('修理は伸ばさずに見込みから外し、外した額を返す', () => {
    const f = forecastNext12Months([e('2026-10-01', 'repair', 200000), e('2026-11-01', 'fuel', 5000)], '2026-11-29', null)!;
    expect(f.byCategory).toEqual([{ category: 'fuel', totalYen: 30000 }]);
    expect(f.excludedRepairYen).toBe(200000);
  });

  it('決まった支出は登録の金額×回数で見込み、そこから記録した支出は実績に数えない', () => {
    const expenses = [
      { ...e('2026-10-25', 'parking_toll', 8000), id: 'x1' },
      { ...e('2026-11-25', 'parking_toll', 8000), id: 'x2' },
      { ...e('2026-11-10', 'parking_toll', 1000), id: 'x3' },
    ];
    const f = forecastNext12Months(expenses, '2026-11-29', null, [
      { rule: monthly, category: 'parking_toll', amountYen: 8000, recordedExpenseIds: new Set(['x1', 'x2']) },
    ])!;
    // 決まった支出 8,000円×12回 ＋ それ以外の高速代 1,000円（2か月分の記録を12か月分に）
    expect(f.recurringYen).toBe(96000);
    expect(f.byCategory).toEqual([{ category: 'parking_toll', totalYen: 96000 + 6000 }]);
  });

  it('金額の無い決まった支出（自動車税の自動計算）は、実績で見込む', () => {
    const yearly = { id: 'r2', frequency: 'yearly' as const, monthOfYear: 5, dayOfMonth: 31, startsOn: '2026-01-01', endsOn: null };
    const f = forecastNext12Months([{ ...e('2026-05-31', 'car_tax', 36000), id: 't1' }], '2026-11-29', null, [
      { rule: yearly, category: 'car_tax', amountYen: null, recordedExpenseIds: new Set(['t1']) },
    ])!;
    expect(f.byCategory).toEqual([{ category: 'car_tax', totalYen: 36000 }]);
    expect(f.recurringYen).toBe(0);
  });

  it('車検を決まった支出に登録していれば、満了日からは足さない', () => {
    const shakenRule = { id: 'r3', frequency: 'yearly' as const, monthOfYear: 3, dayOfMonth: 1, startsOn: '2027-01-01', endsOn: null };
    const f = forecastNext12Months([e('2025-03-01', 'shaken', 98000)], '2026-11-29', '2027-03-01', [
      { rule: shakenRule, category: 'shaken', amountYen: 50000, recordedExpenseIds: new Set() },
    ])!;
    expect(f.byCategory).toEqual([{ category: 'shaken', totalYen: 50000 }]);
    expect(f.shaken).toBe('included');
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
