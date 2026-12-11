/**
 * レシートをまとめて取り込むときの、1枚ごとの扱い（そのまま登録できるか・登録済みと重なるか）。
 * 画面から切り離して試験できるよう、React Native に依存しない。
 */
import type { ExpenseCategory } from '@domain/costs.ts';
import type { IsoDate } from '@domain/dates.ts';
import { checkPhotoDate } from '@domain/photo-date.ts';
import { draftsForSplits, type RecordDraft } from '@shared/record-draft.ts';

export type BatchStatus =
  /** そのまま登録できる */
  | 'ready'
  /** 項目・日付・金額などが足りないので、開いて入力する */
  | 'needs_input'
  /** 読み取れなかった */
  | 'unreadable';

/** まとめて登録できる項目（オイル交換は走行距離が要るので開いて入力する） */
const BATCH_CATEGORIES: readonly string[] = ['fuel', 'maintenance', 'repair', 'shaken', 'insurance', 'car_tax', 'parking_toll', 'loan_lease', 'other'];

export function batchStatus(draft: RecordDraft | null): BatchStatus {
  if (!draft || Object.keys(draft).length === 0) return 'unreadable';
  if (!draft.category || !BATCH_CATEGORIES.includes(draft.category)) return 'needs_input';
  if (!draft.date || draft.amountYen == null) return 'needs_input';
  return 'ready';
}

/** 一覧に並べる1件。1枚のレシートに項目の違う品目があれば、項目ごとに分けた何件かになる */
export interface ReceiptEntry {
  draft: RecordDraft;
  /** 1枚のレシートを分けたときの、何件中の何件目か（1から） */
  split?: { index: number; count: number };
}

/** 読み取った1枚を、一覧に並べる件に分ける（2026-12-11 要望「複数項目あったら切り分けて欲しい」） */
export function receiptEntries(draft: RecordDraft): ReceiptEntry[] {
  const parts = draftsForSplits(draft);
  if (parts.length === 0) return [{ draft }];
  return parts.map((d, i) => ({ draft: d, split: { index: i + 1, count: parts.length } }));
}

/** 登録済みの支出と同じか（同じ項目・同じ日・同じ金額） */
export function isDuplicate(draft: RecordDraft, existing: { category: ExpenseCategory; spent_on: IsoDate; amount_yen: number }[]): boolean {
  return existing.some((e) => e.category === draft.category && e.spent_on === draft.date && e.amount_yen === draft.amountYen);
}

/**
 * 一覧で確かめてほしいこと。あれば、最初は登録する対象に選ばない（利用者が見て選ぶ）。
 * - 車に関係しない品目を除いた（金額がレシートの合計と違う）
 * - 撮影日がレシートの日付より前・古いメーターの写真
 */
export function batchCautions(draft: RecordDraft, today: IsoDate): string[] {
  const cautions: string[] = [];
  if (draft.excludedItems?.length && draft.receiptTotalYen != null) {
    const names = draft.excludedItems.map((i) => i.name).join('、');
    cautions.push(`車に関係しない品目（${names}）を除いた金額です（レシートの合計 ${draft.receiptTotalYen.toLocaleString('ja-JP')}円${draft.excludedEstimated ? '、割合で分けた見込み' : ''}）。`);
  }
  if (draft.splitEstimated) cautions.push('税の書き方から、品目の金額の割合で項目ごとに分けた見込みです。');
  if (draft.uncertainItems?.length) cautions.push(`車に関係するか分からない品目（${draft.uncertainItems.map((i) => i.name).join('、')}）を含めています。`);
  // まとめての登録では走行距離を使わないので、メーターの写真としての照合はしない
  const photo = checkPhotoDate({ takenOn: draft.photoTakenOn ?? null, recordDate: draft.date ?? null, hasOdo: false, today });
  return [...cautions, ...photo.map((w) => w.message)];
}
