import { describe, expect, it } from 'vitest';
import { maintenanceHistory, maintenanceHistoryHtml } from '../../src/lib/maintenance-history';
import type { ExpenseRow, OilChangeRow, WearCheckRow } from '../../src/lib/data/rows';

const oil: OilChangeRow = {
  id: 'o1', vehicle_id: 'v', performed_on: '2026-10-01', odo_km: 30000, oil_changed: true, filter_changed: true,
  source: 'ledra', shop_name: 'たにぐち自動車', ledra_record_id: 'r', created_at: '2026-10-01T00:00:00Z',
};
const base = {
  vehicle_id: 'v', odo_km: null, oil_change_id: null, note: null, fuel_liters: null, fuel_unit_price: null, fuel_type: null,
  fuel_price_basis: null, fuel_full_tank: null, on_account: false, entered_amount_yen: null, exempt_yen: null, created_at: '2026-01-01T00:00:00Z',
};
const expenses: ExpenseRow[] = [
  { ...base, id: 'e1', spent_on: '2026-10-01', category: 'oil_change', amount_yen: 6000, oil_change_id: 'o1' },
  { ...base, id: 'e2', spent_on: '2026-08-01', category: 'repair', amount_yen: 20000, parts: 'バッテリー<新品>', work_kind: 'replacement' },
  { ...base, id: 'e3', spent_on: '2026-09-01', category: 'fuel', amount_yen: 5000 },
];
const wear: WearCheckRow[] = [
  { id: 'w1', vehicle_id: 'v', kind: 'tire', performed_on: '2026-11-01', odo_km: 31000, replaced: false, remaining_mm: '5.5', note: null, source: 'manual', shop_name: null, created_at: '' },
];

describe('整備履歴', () => {
  const entries = maintenanceHistory({ oilChanges: [oil], expenses, consumableRecords: [], wearChecks: wear });

  it('整備の記録だけを新しい順に並べ、給油は入れない', () => {
    expect(entries.map((e) => e.title)).toEqual(['タイヤの点検', 'オイル・フィルター交換', '修理']);
    expect(entries[1]).toMatchObject({ amountYen: 6000, certified: true, shop: 'たにぐち自動車' });
    expect(entries[0].detail).toBe('残り 5.5mm');
  });

  it('HTML は文字をエスケープし、金額を出すかを選べる', () => {
    const html = maintenanceHistoryHtml({ vehicleName: '<ワゴン>', unit: 'km', entries, createdOn: '2026-12-08', includeAmounts: true });
    expect(html).toContain('&lt;ワゴン&gt;');
    expect(html).toContain('バッテリー&lt;新品&gt;');
    expect(html).toContain('¥20,000');
    const noAmount = maintenanceHistoryHtml({ vehicleName: 'ワゴン', unit: 'km', entries, createdOn: '2026-12-08', includeAmounts: false });
    expect(noAmount).not.toContain('¥20,000');
  });
});
