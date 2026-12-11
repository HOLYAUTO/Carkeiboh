import { describe, expect, it } from 'vitest';
import { batchCautions, batchStatus, isDuplicate, receiptEntries } from '../../src/lib/receipt-batch';

describe('batchStatus', () => {
  it('項目・日付・金額がそろえばそのまま登録できる', () => {
    expect(batchStatus({ category: 'fuel', date: '2026-11-01', amountYen: 5000 })).toBe('ready');
    expect(batchStatus({ category: 'parking_toll', date: '2026-11-01', amountYen: 800 })).toBe('ready');
  });
  it('足りなければ開いて入力。オイル交換・走行距離は走行距離が要るので開いて入力', () => {
    expect(batchStatus({ category: 'fuel', amountYen: 5000 })).toBe('needs_input');
    expect(batchStatus({ date: '2026-11-01', amountYen: 5000 })).toBe('needs_input');
    expect(batchStatus({ category: 'oil_change', date: '2026-11-01', amountYen: 5000 })).toBe('needs_input');
    expect(batchStatus({ category: 'odometer', odo: 41200 })).toBe('needs_input');
  });
  it('何も読めなければ読み取れなかった', () => {
    expect(batchStatus({})).toBe('unreadable');
    expect(batchStatus(null)).toBe('unreadable');
  });
});

describe('isDuplicate', () => {
  it('同じ項目・日・金額なら登録済み', () => {
    const existing = [{ category: 'fuel' as const, spent_on: '2026-11-01', amount_yen: 5000 }];
    expect(isDuplicate({ category: 'fuel', date: '2026-11-01', amountYen: 5000 }, existing)).toBe(true);
    expect(isDuplicate({ category: 'fuel', date: '2026-11-02', amountYen: 5000 }, existing)).toBe(false);
  });
});

describe('まとめての取り込みで確かめてほしいこと', () => {
  it('車に関係しない品目を除いたもの・レシートより前に撮った写真を挙げる', () => {
    const c = batchCautions(
      { date: '2026-11-05', amountYen: 3150, receiptTotalYen: 3300, excludedItems: [{ name: 'お茶', amountYen: 150 }], photoTakenOn: '2026-11-01' },
      '2026-12-08',
    );
    expect(c).toHaveLength(2);
    expect(c[0]).toContain('お茶');
  });
  it('何もなければ空', () => {
    expect(batchCautions({ date: '2026-11-05', amountYen: 3000, photoTakenOn: '2026-12-08' }, '2026-12-08')).toEqual([]);
  });
});

describe('1枚のレシートを項目ごとの件に分ける', () => {
  it('内訳があれば項目ごとの件にし、オイル交換は開いて入力、整備はそのまま登録できる', () => {
    const entries = receiptEntries({
      category: 'oil_change',
      date: '2026-12-10',
      amountYen: 8000,
      splits: [
        { category: 'oil_change', amountYen: 5000, itemNames: ['エンジンオイル'] },
        { category: 'maintenance', amountYen: 3000, itemNames: ['ワイパーゴム'] },
      ],
    });
    expect(entries.map((e) => [e.draft.category, e.draft.amountYen, e.split])).toEqual([
      ['oil_change', 5000, { index: 1, count: 2 }],
      ['maintenance', 3000, { index: 2, count: 2 }],
    ]);
    expect(entries.map((e) => batchStatus(e.draft))).toEqual(['needs_input', 'ready']);
  });

  it('内訳が無ければ1件のまま', () => {
    const draft = { category: 'fuel' as const, date: '2026-12-10', amountYen: 5000 };
    expect(receiptEntries(draft)).toEqual([{ draft }]);
  });

  it('割合で分けた見込みなら確かめてもらう', () => {
    expect(batchCautions({ splitEstimated: true }, '2026-12-11')).toEqual(['税の書き方から、品目の金額の割合で項目ごとに分けた見込みです。']);
  });
});
