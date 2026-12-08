/**
 * 支出の二重計上の検知（開発構想 2章・6章「二重計上の防止」）。
 *
 * 1件ずつ手で入れるときに、同じ支出をもう一度登録しようとしていないかを確かめる。
 * 決めつけて止めることはせず、「登録済みかもしれない記録」を返し、画面で利用者に確かめてもらう。
 * レシートをまとめて取り込むときの照合（src/lib/receipt-batch.ts）は、同じ日・同じ金額だけを見る。
 */
import { diffDays, formatMonthDay, type IsoDate } from './dates.ts';
import { EXPENSE_CATEGORY_LABELS, type ExpenseCategory } from './costs.ts';

/**
 * 日付の前後何日までを「同じ支出かもしれない」とみなすか。
 * 仮の値（社内資料/要確認一覧.md 110）。レシートの日付と入力した日付が1〜2日ずれることを見込んだ
 */
export const DUPLICATE_WINDOW_DAYS = 3;

/** 整備工場で払う支出。項目を選び違えても（整備で入れたものを修理で入れ直すなど）同じ支出として照合する */
const SHOP_CATEGORIES: readonly ExpenseCategory[] = ['oil_change', 'maintenance', 'repair', 'shaken'];

export interface ExpenseForMatch {
  id?: string;
  date: IsoDate;
  category: ExpenseCategory;
  amountYen: number;
  /** 給油量（給油のときだけ）。同じ日に同じ量なら、金額が少し違っても同じ給油とみなす */
  fuelLiters?: number | null;
  /** ledra：整備工場（Ledra）から届いた金額 */
  source?: 'manual' | 'ledra';
}

export type DuplicateReason =
  /** 同じ項目・同じ日・同じ金額 */
  | 'same_day'
  /** 同じ項目・同じ金額で、日付が数日だけ違う */
  | 'near_day'
  /** 同じ日に同じ量の給油 */
  | 'same_fuel'
  /** 整備工場の支出（オイル交換・整備・修理・車検）で、項目は違うが金額と日付が合う */
  | 'shop_other_category';

export interface DuplicateMatch {
  existing: ExpenseForMatch;
  reason: DuplicateReason;
  /** 画面に出す1行（例：「11/03 給油 5,000円（同じ日・同じ金額）」） */
  message: string;
}

function withinWindow(a: IsoDate, b: IsoDate): boolean {
  return Math.abs(diffDays(a, b)) <= DUPLICATE_WINDOW_DAYS;
}

function describe(e: ExpenseForMatch, reason: DuplicateReason): string {
  const amount = `${e.amountYen.toLocaleString('ja-JP')}円`;
  const from = e.source === 'ledra' ? '・整備工場から届いた記録' : '';
  const why: Record<DuplicateReason, string> = {
    same_day: '同じ日・同じ金額',
    near_day: '金額が同じで、日付が近い',
    same_fuel: '同じ日・同じ給油量',
    shop_other_category: '項目は違うが、金額が同じで日付が近い',
  };
  return `${formatMonthDay(e.date)} ${EXPENSE_CATEGORY_LABELS[e.category]} ${amount}（${why[reason]}${from}）`;
}

function reasonFor(entry: ExpenseForMatch, e: ExpenseForMatch): DuplicateReason | null {
  const sameAmount = e.amountYen === entry.amountYen;
  if (e.category === entry.category) {
    if (entry.category === 'fuel' && e.date === entry.date && entry.fuelLiters != null && e.fuelLiters != null && Math.abs(e.fuelLiters - entry.fuelLiters) < 0.005) {
      return sameAmount ? 'same_day' : 'same_fuel';
    }
    if (!sameAmount) return null;
    if (e.date === entry.date) return 'same_day';
    return withinWindow(e.date, entry.date) ? 'near_day' : null;
  }
  if (sameAmount && SHOP_CATEGORIES.includes(entry.category) && SHOP_CATEGORIES.includes(e.category) && withinWindow(e.date, entry.date)) {
    return 'shop_other_category';
  }
  return null;
}

/**
 * これから登録する支出と重なるかもしれない、登録済みの支出を返す（近い日付の順）。
 * 決まった支出（毎月の駐車場代など）は、同じ金額が毎月あっても日付が離れているので出ない
 */
export function findPossibleDuplicates(entry: ExpenseForMatch, existing: readonly ExpenseForMatch[]): DuplicateMatch[] {
  if (!(entry.amountYen > 0)) return [];
  return existing
    .filter((e) => !(entry.id && e.id === entry.id))
    .flatMap((e) => {
      const reason = reasonFor(entry, e);
      return reason ? [{ existing: e, reason, message: describe(e, reason) }] : [];
    })
    .sort((a, b) => Math.abs(diffDays(entry.date, a.existing.date)) - Math.abs(diffDays(entry.date, b.existing.date)));
}
