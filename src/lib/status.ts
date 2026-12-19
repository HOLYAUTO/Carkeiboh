/**
 * 状態の3色（緑・黄・赤）の決め方。色の値は src/palettes.ts の good / caution / danger。
 * 画面から切り離して試験できるよう、React Native に依存しない。
 */
import { SOON_DAYS } from '@domain/reminders.ts';

/** good＝問題なし（緑）、caution＝もうすぐ（黄）、danger＝超過・危険（赤） */
export type Status = 'good' | 'caution' | 'danger';

/** 期限までの日数から。過ぎていれば赤、30日以内なら黄、それより先なら緑 */
export function statusOfDays(remainingDays: number): Status {
  if (remainingDays < 0) return 'danger';
  if (remainingDays <= SOON_DAYS) return 'caution';
  return 'good';
}

/** 予測の目安（オイル・フィルター）から。残りの距離か日数のどちらかが過ぎていれば赤、近ければ黄 */
export function statusOfForecast(f: { remainingKm: number | null; remainingDays: number | null }, near: boolean): Status {
  if ((f.remainingKm != null && f.remainingKm <= 0) || (f.remainingDays != null && f.remainingDays < 0)) return 'danger';
  return near ? 'caution' : 'good';
}
