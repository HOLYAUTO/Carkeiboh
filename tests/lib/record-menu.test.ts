import { describe, expect, it } from 'vitest';
import { EXPENSE_CATEGORIES } from '../../supabase/functions/_shared/domain/costs';
import { PRIMARY_KINDS, RECORD_GROUPS, menuKinds } from '../../src/lib/record-menu';

describe('「記録する」タブの並び（2026-12-11）', () => {
  it('すべての項目が一度ずつ出る（グループにまとめても、選べなくなる項目が無い）', () => {
    const all = [...EXPENSE_CATEGORIES, 'tire', 'brake', 'odometer'];
    const shown = menuKinds();
    expect([...shown].sort()).toEqual([...all].sort());
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('オイル交換・給油を大きく出す（この順）', () => {
    expect(PRIMARY_KINDS.map((p) => p.kind)).toEqual(['oil_change', 'fuel']);
  });

  it('グループは空にしない', () => {
    for (const g of RECORD_GROUPS) expect(g.entries.length).toBeGreaterThan(0);
  });
});
