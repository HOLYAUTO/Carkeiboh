/** 消耗品の状態を画面の言葉にする */
import type { ConsumableState, IntervalSource } from '@domain/consumables.ts';
import { formatDaysLeft } from '@domain/dates.ts';
import type { ServiceInterval } from '@domain/service.ts';
import type { DistanceUnit } from '@domain/units.ts';
import { fullDate, km } from './format';

export const INTERVAL_SOURCE_LABELS: Record<IntervalSource, string> = {
  maker: 'メーカー指定',
  user: 'ご自身の設定',
};

/** 「12か月・15,000km ごと（既定の目安）」 */
export function intervalText(interval: ServiceInterval, source: IntervalSource | null, unit: DistanceUnit): string {
  const parts = [interval.months != null ? `${interval.months}か月` : null, interval.km != null ? km(interval.km, unit) : null].filter(Boolean);
  const origin = source ? INTERVAL_SOURCE_LABELS[source] : '既定の目安';
  return `${parts.join('・')}ごと（${origin}）`;
}

/** 一覧の1行の説明。予測が無ければ、最後の記録か「未記録」 */
export function consumableStatus(c: ConsumableState, unit: DistanceUnit): string {
  if (c.reservedOn) return `予約済み：${fullDate(c.reservedOn)}`;
  if (c.forecast?.dueDate && c.forecast.remainingDays != null) {
    const days = c.forecast.remainingDays;
    return days < 0 ? `目安を過ぎています（推定・${formatDaysLeft(days)}）` : `次の目安 ${fullDate(c.forecast.dueDate)}（推定・${formatDaysLeft(days)}）`;
  }
  if (c.lastRecord) return `前回 ${fullDate(c.lastRecord.date)}（${c.lastRecord.action === 'replaced' ? '交換' : '点検'}）`;
  return `未記録・${intervalText(c.interval, c.source, unit)}`;
}
