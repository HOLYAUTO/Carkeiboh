import { describe, expect, it } from 'vitest';
import type { ExpenseRow, VehicleBundle } from '../../src/lib/data';
import { buildWatchContext, parseWatchRecord, toWatchSave, watchMeter, watchRecordRef, watchRecordWarnings } from '../../src/lib/watch/records';

const base = { id: 'r1', vehicleId: 'v1', date: '2026-12-20' };

function bundle(patch: { unit?: 'km' | 'mile'; expenses?: Partial<ExpenseRow>[]; points?: { date: string; odo_km: number }[] } = {}) {
  const points = patch.points ?? [
    { date: '2026-11-01', odo_km: 40000 },
    { date: '2026-12-01', odo_km: 41000 },
  ];
  return {
    vehicle: { id: 'v1', name: 'N-BOX', distance_unit: patch.unit ?? 'km', annual_km_estimate: 10000 },
    expenses: (patch.expenses ?? []).map((e, i) => ({ id: `e${i}`, category: 'fuel', spent_on: '2026-12-01', amount_yen: 5000, fuel_liters: null, source: 'manual', ...e })),
    points: points.map((p) => ({ vehicle_id: 'v1', source: 'manual', ...p })),
    meterReplacements: [],
    state: { readings: points.map((p) => ({ date: p.date, odoKm: p.odo_km })) },
    today: '2026-12-20',
  } as unknown as VehicleBundle;
}

describe('parseWatchRecord', () => {
  it('給油：金額・給油量・走行距離・満タンを読む（給油量は小数2桁まで）', () => {
    expect(parseWatchRecord({ ...base, kind: 'fuel', amountYen: 6200, liters: 38.456, odo: 41500, fullTank: false })).toEqual({
      ...base,
      kind: 'fuel',
      amountYen: 6200,
      liters: 38.46,
      odo: 41500,
      fullTank: false,
    });
  });
  it('満タンが無ければ満タンにする。無い値は null', () => {
    expect(parseWatchRecord({ ...base, kind: 'fuel', amountYen: 3000 })).toMatchObject({ fullTank: true, liters: null, odo: null });
  });
  it('給油は金額、走行距離・オイル交換は走行距離が無ければ読まない', () => {
    expect(parseWatchRecord({ ...base, kind: 'fuel', odo: 41500 })).toBeNull();
    expect(parseWatchRecord({ ...base, kind: 'odometer' })).toBeNull();
    expect(parseWatchRecord({ ...base, kind: 'oil_change', amountYen: 5000 })).toBeNull();
  });
  it('知らない項目・形の違う日付・おかしい値は読まない', () => {
    expect(parseWatchRecord({ ...base, kind: 'tire', odo: 1 })).toBeNull();
    expect(parseWatchRecord({ ...base, kind: 'odometer', odo: 1, date: '2026/12/20' })).toBeNull();
    expect(parseWatchRecord({ ...base, kind: 'odometer', odo: -1 })).toBeNull();
    expect(parseWatchRecord({ ...base, kind: 'odometer', odo: 1.5 })).toBeNull();
    expect(parseWatchRecord({ ...base, kind: 'fuel', amountYen: 0 })).toBeNull();
    expect(parseWatchRecord({ ...base, kind: 'fuel', amountYen: 3000, liters: 1000 })).toBeNull();
    expect(parseWatchRecord({ kind: 'odometer', odo: 1, vehicleId: 'v1', date: '2026-12-20' })).toBeNull();
  });
});

describe('toWatchSave', () => {
  it('給油は、前回の油種・その場で払った（税込）として保存する', () => {
    const record = parseWatchRecord({ ...base, kind: 'fuel', amountYen: 6200, liters: 38, odo: 41500 })!;
    const save = toWatchSave(record, bundle({ expenses: [{ fuel_type: 'premium' } as Partial<ExpenseRow>] }));
    expect(save).toEqual({
      type: 'expense',
      input: {
        vehicleId: 'v1',
        category: 'fuel',
        date: '2026-12-20',
        amountYen: 6200,
        odoKm: 41500,
        note: null,
        fuel: { liters: 38, unitPrice: null, priceBasis: null, fuelType: 'premium', fullTank: true },
        payment: { onAccount: false, enteredAmountYen: null, exemptYen: null },
      },
    });
  });
  it('走行距離は、クルマの単位（mile）から km に直す', () => {
    const record = parseWatchRecord({ ...base, kind: 'odometer', odo: 10000 })!;
    expect(toWatchSave(record, bundle({ unit: 'mile' }))).toEqual({ type: 'odometer', input: { vehicleId: 'v1', date: '2026-12-20', odoKm: 16093 } });
  });
  it('オイル交換は、オイルだけ交換・金額があれば一緒に保存する', () => {
    const record = parseWatchRecord({ ...base, kind: 'oil_change', odo: 42000, amountYen: 4800 })!;
    const save = toWatchSave(record, bundle());
    expect(save).toMatchObject({ type: 'oil', input: { odoKm: 42000, oilChanged: true, filterChanged: false, amountYen: 4800 } });
    expect(watchRecordRef(save, 'x')).toBe('oil:x');
  });
});

describe('watchRecordWarnings', () => {
  it('前の記録より少ない走行距離は知らせる', () => {
    const record = parseWatchRecord({ ...base, kind: 'odometer', odo: 39000 })!;
    expect(watchRecordWarnings(record, bundle()).length).toBeGreaterThan(0);
  });
  it('前後の記録と合っていれば何も言わない', () => {
    const record = parseWatchRecord({ ...base, kind: 'odometer', odo: 41600 })!;
    expect(watchRecordWarnings(record, bundle())).toEqual([]);
  });
  it('同じ日・同じ金額の給油が登録済みなら知らせる', () => {
    const record = parseWatchRecord({ ...base, kind: 'fuel', amountYen: 5000 })!;
    const warnings = watchRecordWarnings(record, bundle({ expenses: [{ spent_on: '2026-12-20', amount_yen: 5000 }] }));
    expect(warnings.some((w) => w.includes('同じ支出'))).toBe(true);
  });
});

describe('Apple Watch に渡す内容', () => {
  it('メーターの見込みは、今日の見込みと1日あたりの距離（クルマの単位）', () => {
    const meter = watchMeter(bundle())!;
    expect(meter.asOf).toBe('2026-12-20');
    expect(meter.value).toBeGreaterThan(41000);
    expect(meter.perDay).toBeGreaterThan(0);
  });
  it('記録が無ければ見込みは出さない', () => {
    expect(watchMeter(bundle({ points: [] }))).toBeNull();
  });
  it('選んでいるクルマが一覧に無ければ、先頭のクルマにする', () => {
    const vehicles = [
      { id: 'a', name: 'A', distance_unit: 'km' as const },
      { id: 'b', name: 'B', distance_unit: 'mile' as const },
    ];
    const context = buildWatchContext(vehicles, { b: { value: 100, asOf: '2026-12-20', perDay: 1 } }, 'gone');
    expect(context).toEqual({
      v: 1,
      signedIn: true,
      selectedId: 'a',
      vehicles: [
        { id: 'a', name: 'A', unit: 'km', meter: null },
        { id: 'b', name: 'B', unit: 'mile', meter: { value: 100, asOf: '2026-12-20', perDay: 1 } },
      ],
    });
  });
});
