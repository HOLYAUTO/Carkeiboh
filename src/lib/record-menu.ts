/**
 * 「記録する」タブの並び（2026-12-11 の要望で整理）。
 * よく使うオイル交換・給油を大きく出し、ほかの維持費は写真での記録を中心にする。
 * 手で入れる項目は、似たものをグループにまとめる（アイコンを13個並べると、何を押せばよいか迷うため）。
 * 画面から切り離して試験できるよう、React Native に依存しない。
 */
import type { RecordKind } from './record-kinds';

/** 大きく出す2つ（要望の優先順：①オイル交換（フィルター交換） ②給油（燃費管理）） */
export const PRIMARY_KINDS: readonly { kind: RecordKind; icon: string; detail: string }[] = [
  { kind: 'oil_change', icon: 'water-outline', detail: 'フィルター交換も一緒に' },
  { kind: 'fuel', icon: 'speedometer-outline', detail: '満タンなら燃費も計算' },
];

/** グループの中の1行。項目の入力画面か、別の画面（消耗品）を開く */
export type RecordMenuEntry =
  | { kind: RecordKind; detail?: string }
  | { href: '/consumables'; title: string; detail: string };

export interface RecordMenuGroup {
  id: string;
  title: string;
  icon: string;
  entries: readonly RecordMenuEntry[];
}

/** 手で入力するときのグループ。1つしか無いグループは、押すとすぐ入力画面を開く */
export const RECORD_GROUPS: readonly RecordMenuGroup[] = [
  {
    id: 'maintenance',
    title: '整備・車検',
    icon: 'construct-outline',
    entries: [
      { kind: 'maintenance', detail: '点検・部品の交換・洗車' },
      { kind: 'repair', detail: '故障・事故・板金・塗装' },
      { kind: 'shaken' },
      { kind: 'tire', detail: '溝の点検・タイヤ交換' },
      { kind: 'brake', detail: 'パッドの点検・交換' },
      { href: '/consumables', title: '消耗品・空気圧', detail: 'ワイパー・バッテリー・エアコンフィルターなど' },
    ],
  },
  {
    id: 'fixed',
    title: '税・保険・ローン',
    icon: 'document-text-outline',
    entries: [{ kind: 'car_tax' }, { kind: 'insurance' }, { kind: 'loan_lease' }],
  },
  { id: 'parking', title: '駐車場・高速', icon: 'car-outline', entries: [{ kind: 'parking_toll' }] },
  {
    id: 'other',
    title: 'その他',
    icon: 'ellipsis-horizontal-circle-outline',
    entries: [{ kind: 'other' }, { kind: 'odometer', detail: 'メーターの数字だけを記録' }],
  },
];

/** 並びに出てくる項目（大きく出す2つとグループの中）。すべての項目が一度ずつ出ることを試験で確かめる */
export function menuKinds(): RecordKind[] {
  return [
    ...PRIMARY_KINDS.map((p) => p.kind),
    ...RECORD_GROUPS.flatMap((g) => g.entries.flatMap((e) => ('kind' in e ? [e.kind] : []))),
  ];
}
