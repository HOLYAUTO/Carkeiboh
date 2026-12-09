/**
 * 複数台プランの課金（App Store / Google Play のアプリ内課金）。
 * アプリの購入画面と、購入を確かめる Edge Functions（billing-verify など）の両方で使う。
 * 料金は各ストアで設定する（仮に月額500円・事務手数料1,000円。社内資料/要確認一覧.md 30）。
 */

/** ストアに登録する商品ID（App Store Connect と Google Play Console で同じIDにする） */
export const BILLING_PRODUCTS = {
  /** 複数台プラン（自動更新の定期購入・1か月） */
  plusMonthly: 'ijilog_plus_monthly',
  /** 休止から90日を過ぎたクルマの表示を戻す、復旧の事務手数料（1回限りの購入・消費型） */
  restoreFee: 'ijilog_restore_fee',
} as const;

export type BillingKind = 'subscription' | 'restore_fee';

export function billingKindOf(productId: string): BillingKind | null {
  if (productId === BILLING_PRODUCTS.plusMonthly) return 'subscription';
  if (productId === BILLING_PRODUCTS.restoreFee) return 'restore_fee';
  return null;
}

/** 無料プランで登録できる台数（DB の vehicle_limit('free') と同じ値。2026-12-09 に1台から2台へ） */
export const FREE_VEHICLE_LIMIT = 2;
/** 複数台プランで登録できる台数（DB の vehicle_limit('plus') と同じ値）。null は上限なし（2026-12-09 に5台から上限なしへ） */
export const PLUS_VEHICLE_LIMIT: number | null = null;

/** 「最大5台」「台数の上限なし」のような、複数台プランの台数の書き方 */
export function plusVehicleLimitLabel(): string {
  return PLUS_VEHICLE_LIMIT == null ? '台数の上限なし' : `最大${PLUS_VEHICLE_LIMIT}台`;
}

/** 休止から、事務手数料なしで表示を戻せる日数（DB の plan_restore_grace_days と同じ値） */
export const PLAN_RESTORE_GRACE_DAYS = 90;

const DAY_MS = 86_400_000;

/** 事務手数料なしで戻せる残りの日数（切り上げ。期限を過ぎていれば 0） */
export function restoreFreeDaysLeft(restoreFreeUntil: string, now: Date): number {
  const left = Date.parse(restoreFreeUntil) - now.getTime();
  return left <= 0 ? 0 : Math.ceil(left / DAY_MS);
}

/**
 * 過去に所有したクルマ（手放したクルマ）の記録を見られる範囲（開発構想 2章「長期履歴の有料保管」・8章）。
 * 記録は DB に残してあり、消さない（アカウント削除のときだけ消える）。ここで決めるのは「アプリで見られるか」だけ。
 * 【要確認】期間・台数・料金は決まっていないため仮の値（社内資料/要確認一覧.md 141）：
 * 無料プランは、手放してから3年以内の、いちばん新しく手放した1台まで。複数台プランはすべて見られる
 */
export const PAST_VEHICLE_FREE_YEARS = 3;
export const PAST_VEHICLE_FREE_COUNT = 1;

export interface PastVehicleLike {
  id: string;
  releasedOn: string | null;
}

export type PastVehicleAccess = 'open' | 'needs_plus';

/** 手放したクルマごとに、いま見られるか。today は日本時間の日付（YYYY-MM-DD） */
export function pastVehicleAccess(plan: 'free' | 'plus', vehicles: PastVehicleLike[], today: string): Map<string, PastVehicleAccess> {
  const result = new Map<string, PastVehicleAccess>();
  if (plan === 'plus') {
    for (const v of vehicles) result.set(v.id, 'open');
    return result;
  }
  const [y, m, d] = today.split('-').map(Number);
  const limit = `${String(y - PAST_VEHICLE_FREE_YEARS).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const newestFirst = [...vehicles].sort((a, b) => ((a.releasedOn ?? '') < (b.releasedOn ?? '') ? 1 : -1));
  let opened = 0;
  for (const v of newestFirst) {
    const recent = v.releasedOn != null && v.releasedOn >= limit;
    if (recent && opened < PAST_VEHICLE_FREE_COUNT) {
      result.set(v.id, 'open');
      opened++;
    } else {
      result.set(v.id, 'needs_plus');
    }
  }
  return result;
}
