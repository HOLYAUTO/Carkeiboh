/**
 * 整備履歴の PDF（開発構想 7章）。記録から整備の履歴の表を作り、端末で PDF にして共有する。
 * 表の組み立て（この関数群）は React Native に依存しない（試験から読むため）。PDF にするのは src/lib/share-pdf.ts。
 * 名義・住所・ナンバーなどの個人情報は入れない（クルマの呼び名と記録だけ）。
 */
import { CONSUMABLE_LABELS, isConsumableItem } from '@domain/consumables.ts';
import { EXPENSE_CATEGORY_LABELS } from '@domain/costs.ts';
import type { IsoDate } from '@domain/dates.ts';
import type { DistanceUnit } from '@domain/units.ts';
import { fullDate, km, yen } from './format';
import { WORK_KIND_LABELS, type ConsumableRecordRow, type ExpenseRow, type OilChangeRow, type WearCheckRow } from './data/rows';

export interface HistoryEntry {
  date: IsoDate;
  odoKm: number | null;
  /** 何をしたか（オイル交換・車検・タイヤの点検など） */
  title: string;
  /** 交換した部品・測った値・メモなど */
  detail: string;
  /** 記録した整備工場。整備工場（Ledra）から受け取った記録は「証明付き」 */
  shop: string | null;
  certified: boolean;
  amountYen: number | null;
}

/** 整備の履歴に入れる支出の項目（給油・保険・税金・駐車場などは入れない） */
const SERVICE_CATEGORIES = new Set(['maintenance', 'repair', 'shaken']);

export function maintenanceHistory(input: {
  oilChanges: OilChangeRow[];
  expenses: ExpenseRow[];
  consumableRecords: ConsumableRecordRow[];
  wearChecks: WearCheckRow[];
}): HistoryEntry[] {
  const oilAmount = new Map<string, number>();
  for (const e of input.expenses) if (e.oil_change_id) oilAmount.set(e.oil_change_id, (oilAmount.get(e.oil_change_id) ?? 0) + e.amount_yen);

  const entries: HistoryEntry[] = [
    ...input.oilChanges.map((o) => ({
      date: o.performed_on,
      odoKm: o.odo_km,
      title: o.oil_changed && o.filter_changed ? 'オイル・フィルター交換' : o.filter_changed ? 'オイルフィルター交換' : 'オイル交換',
      detail: '',
      shop: o.shop_name,
      certified: o.source === 'ledra',
      amountYen: oilAmount.get(o.id) ?? null,
    })),
    ...input.expenses
      .filter((e) => SERVICE_CATEGORIES.has(e.category))
      .map((e) => ({
        date: e.spent_on,
        odoKm: e.odo_km,
        title: EXPENSE_CATEGORY_LABELS[e.category],
        detail: [e.work_kind ? WORK_KIND_LABELS[e.work_kind] : null, e.parts, e.note].filter(Boolean).join('／'),
        shop: null,
        certified: e.source === 'ledra',
        amountYen: e.amount_yen,
      })),
    ...input.consumableRecords
      .filter((r) => isConsumableItem(r.item))
      .map((r) => {
        const kpa =
          r.measured_front_kpa != null || r.measured_rear_kpa != null
            ? `前 ${r.measured_front_kpa ?? '—'}kPa・後 ${r.measured_rear_kpa ?? '—'}kPa`
            : null;
        return {
          date: r.performed_on,
          odoKm: r.odo_km,
          title: `${CONSUMABLE_LABELS[r.item]}${r.item === 'tire_pressure' ? '' : r.action === 'checked' ? '（点検・補充）' : '（交換）'}`,
          detail: [kpa, r.note].filter(Boolean).join('／'),
          shop: null,
          certified: false,
          amountYen: null,
        };
      }),
    ...input.wearChecks.map((w) => ({
      date: w.performed_on,
      odoKm: w.odo_km,
      title: `${w.kind === 'tire' ? 'タイヤ' : 'ブレーキ'}の${w.replaced ? '交換' : '点検'}`,
      detail: [w.remaining_mm != null ? `残り ${Number(w.remaining_mm)}mm` : null, w.note].filter(Boolean).join('／'),
      shop: w.shop_name,
      certified: w.source === 'ledra',
      amountYen: null,
    })),
  ];
  return entries.sort((a, b) => (a.date === b.date ? (b.odoKm ?? 0) - (a.odoKm ?? 0) : a.date < b.date ? 1 : -1));
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** PDF の元になる HTML。A4 縦で印刷する前提 */
export function maintenanceHistoryHtml(input: {
  vehicleName: string;
  unit: DistanceUnit;
  entries: HistoryEntry[];
  createdOn: IsoDate;
  includeAmounts: boolean;
}): string {
  const rows = input.entries
    .map(
      (e) => `<tr>
<td class="nowrap">${escapeHtml(fullDate(e.date))}</td>
<td class="num">${e.odoKm != null ? escapeHtml(km(e.odoKm, input.unit)) : '—'}</td>
<td>${escapeHtml(e.title)}${e.certified ? ' <span class="badge">整備工場の記録</span>' : ''}${e.detail ? `<div class="sub">${escapeHtml(e.detail)}</div>` : ''}</td>
<td>${e.shop ? escapeHtml(e.shop) : ''}</td>
${input.includeAmounts ? `<td class="num">${e.amountYen != null ? escapeHtml(yen(e.amountYen)) : ''}</td>` : ''}
</tr>`,
    )
    .join('\n');
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<style>
@page { size: A4; margin: 16mm 12mm; }
body { font-family: -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif; font-size: 10.5pt; color: #111; }
h1 { font-size: 16pt; margin: 0 0 4px; }
p.meta { color: #555; margin: 0 0 12px; font-size: 9pt; }
table { width: 100%; border-collapse: collapse; }
th, td { border-bottom: 1px solid #ccc; padding: 6px 4px; text-align: left; vertical-align: top; }
th { background: #f2f2f2; font-size: 9pt; }
td.num, th.num { text-align: right; white-space: nowrap; }
.nowrap { white-space: nowrap; }
.sub { color: #555; font-size: 9pt; margin-top: 2px; }
.badge { font-size: 8pt; border: 1px solid #888; border-radius: 3px; padding: 0 3px; }
p.note { color: #555; font-size: 8.5pt; margin-top: 12px; }
</style></head><body>
<h1>整備履歴　${escapeHtml(input.vehicleName)}</h1>
<p class="meta">${escapeHtml(fullDate(input.createdOn))} 作成・${input.entries.length}件・イジログ</p>
${
  input.entries.length === 0
    ? '<p>整備の記録はまだありません。</p>'
    : `<table><thead><tr><th>日付</th><th class="num">走行距離</th><th>内容</th><th>整備工場</th>${input.includeAmounts ? '<th class="num">金額</th>' : ''}</tr></thead>
<tbody>
${rows}
</tbody></table>`
}
<p class="note">ご本人がイジログに記録した内容です（「整備工場の記録」は、連携した整備工場から受け取った記録）。給油・保険・税金などの支出は含みません。</p>
</body></html>`;
}
