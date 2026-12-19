/**
 * 維持費の項目ごとのアイコン（Ionicons の名前）。内訳や見込みの行で、文字を読まなくても項目が分かるようにする。
 * 記録する画面のアイコン（record-menu.ts）と、同じものには同じ絵を使う。
 */
import type { ExpenseCategory } from '@domain/costs.ts';

export const CATEGORY_ICONS: Record<ExpenseCategory, string> = {
  oil_change: 'water-outline',
  fuel: 'speedometer-outline',
  maintenance: 'construct-outline',
  repair: 'hammer-outline',
  shaken: 'shield-checkmark-outline',
  insurance: 'umbrella-outline',
  car_tax: 'document-text-outline',
  parking_toll: 'car-outline',
  loan_lease: 'card-outline',
  other: 'ellipsis-horizontal-circle-outline',
};
