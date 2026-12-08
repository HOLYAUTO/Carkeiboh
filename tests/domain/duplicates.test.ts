import { describe, expect, it } from 'vitest';
import { findPossibleDuplicates, type ExpenseForMatch } from '../../supabase/functions/_shared/domain/duplicates.ts';

const existing: ExpenseForMatch[] = [
  { id: 'a', date: '2026-11-03', category: 'fuel', amountYen: 5000, fuelLiters: 30 },
  { id: 'b', date: '2026-11-10', category: 'maintenance', amountYen: 12000, source: 'ledra' },
  { id: 'c', date: '2026-10-25', category: 'parking_toll', amountYen: 8000 },
  { id: 'd', date: '2026-11-25', category: 'parking_toll', amountYen: 8000 },
];

describe('手入力の二重計上の検知', () => {
  it('同じ項目・同じ日・同じ金額は重なりとして出す', () => {
    const m = findPossibleDuplicates({ date: '2026-11-03', category: 'fuel', amountYen: 5000 }, existing);
    expect(m.map((x) => [x.existing.id, x.reason])).toEqual([['a', 'same_day']]);
    expect(m[0].message).toBe('11/03 給油 5,000円（同じ日・同じ金額）');
  });

  it('日付が3日以内なら、近い日付として出す。4日離れたら出さない', () => {
    expect(findPossibleDuplicates({ date: '2026-11-06', category: 'fuel', amountYen: 5000 }, existing)[0].reason).toBe('near_day');
    expect(findPossibleDuplicates({ date: '2026-11-07', category: 'fuel', amountYen: 5000 }, existing)).toEqual([]);
  });

  it('同じ日に同じ量の給油は、金額が違っても出す', () => {
    const m = findPossibleDuplicates({ date: '2026-11-03', category: 'fuel', amountYen: 4980, fuelLiters: 30 }, existing);
    expect(m.map((x) => x.reason)).toEqual(['same_fuel']);
  });

  it('整備工場の支出は、項目が違っても金額と日付が合えば出す（整備工場から届いた記録と明記する）', () => {
    const m = findPossibleDuplicates({ date: '2026-11-11', category: 'repair', amountYen: 12000 }, existing);
    expect(m.map((x) => x.reason)).toEqual(['shop_other_category']);
    expect(m[0].message).toContain('整備工場から届いた記録');
  });

  it('毎月の駐車場代のように、日付が離れた同じ金額は出さない', () => {
    expect(findPossibleDuplicates({ date: '2026-12-25', category: 'parking_toll', amountYen: 8000 }, existing)).toEqual([]);
  });

  it('項目が違えば（整備工場の支出どうしを除き）出さない', () => {
    expect(findPossibleDuplicates({ date: '2026-11-03', category: 'other', amountYen: 5000 }, existing)).toEqual([]);
  });

  it('編集中の記録自身とは比べない。金額が無ければ比べない', () => {
    expect(findPossibleDuplicates({ id: 'a', date: '2026-11-03', category: 'fuel', amountYen: 5000 }, existing)).toEqual([]);
    expect(findPossibleDuplicates({ date: '2026-11-03', category: 'fuel', amountYen: 0 }, existing)).toEqual([]);
  });

  it('近い日付の順に並べる', () => {
    const m = findPossibleDuplicates({ date: '2026-11-24', category: 'parking_toll', amountYen: 8000 }, existing);
    expect(m.map((x) => x.existing.id)).toEqual(['d']);
  });
});
