import { addDays, monthKey, monthsInclusive, startOfMonth, startOfYear, addMonths, type IsoDate } from './dates.ts';
import type { OdoReading } from './odo.ts';

export const EXPENSE_CATEGORIES = [
  'oil_change',
  'fuel',
  'maintenance',
  'repair',
  'shaken',
  'insurance',
  'car_tax',
  'parking_toll',
  'loan_lease',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  oil_change: 'オイル交換',
  fuel: '給油',
  maintenance: '整備・点検',
  repair: '修理',
  shaken: '車検',
  insurance: '自動車保険',
  car_tax: '自動車税',
  parking_toll: '駐車場・高速',
  loan_lease: 'ローン・リース',
  other: 'その他',
};

export interface ExpenseLike {
  date: IsoDate;
  amountYen: number;
  category: ExpenseCategory;
}

export type CostPeriod = 'month' | 'year' | 'all';

export interface CostSummary {
  period: CostPeriod;
  from: IsoDate;
  to: IsoDate;
  /** 登録済みの合計（記録漏れがありうるので画面では必ずこの言い方をする） */
  totalYen: number;
  monthlyAverageYen: number;
  /** 期間の合計 ÷ 期間の走行距離。走行距離が分からなければ null */
  perKmYen: number | null;
  distanceKm: number | null;
  byMonth: { month: string; totalYen: number }[];
  byCategory: { category: ExpenseCategory; totalYen: number; ratio: number }[];
}

/** 当月表示でも推移が見えるよう、棒グラフは直近6か月を出す */
const MONTH_VIEW_CHART_MONTHS = 6;

function odoAtOrBefore(readings: OdoReading[], date: IsoDate): OdoReading | undefined {
  return readings.filter((r) => r.date <= date).at(-1);
}

/** 期間の走行距離。期間開始直前の記録（なければ期間内の最初の記録）から、期間内最後の記録まで */
export function distanceInRange(readings: OdoReading[], from: IsoDate, to: IsoDate): number | null {
  const end = odoAtOrBefore(readings, to);
  const start = readings.filter((r) => r.date < from).at(-1) ?? readings.find((r) => r.date >= from);
  if (!start || !end) return null;
  const km = end.odoKm - start.odoKm;
  return km > 0 ? km : null;
}

/**
 * 維持費の集計。readings は normalizeReadings 済みであること。
 * 二重計上はデータ側で防ぐ（オイル交換の金額は expenses に1件だけ持つ）。
 */
export function summarizeCosts(
  expenses: ExpenseLike[],
  readings: OdoReading[],
  period: CostPeriod,
  today: IsoDate,
): CostSummary {
  const firstExpense = expenses.reduce<IsoDate | null>(
    (min, e) => (min == null || e.date < min ? e.date : min),
    null,
  );
  const from =
    period === 'month'
      ? startOfMonth(today)
      : period === 'year'
        ? startOfYear(today)
        : startOfMonth(firstExpense ?? today);
  const to = today;

  const inRange = expenses.filter((e) => e.date >= from && e.date <= to);
  const totalYen = inRange.reduce((sum, e) => sum + e.amountYen, 0);
  const months = monthsInclusive(from, to);
  const distanceKm = distanceInRange(readings, from, to);

  const chartFrom =
    period === 'month' ? addMonths(startOfMonth(today), -(MONTH_VIEW_CHART_MONTHS - 1)) : from;
  const byMonth: CostSummary['byMonth'] = [];
  for (let i = 0; i < monthsInclusive(chartFrom, to); i++) {
    const month = monthKey(addMonths(chartFrom, i));
    byMonth.push({
      month,
      totalYen: expenses
        .filter((e) => monthKey(e.date) === month && e.date <= to)
        .reduce((sum, e) => sum + e.amountYen, 0),
    });
  }

  const categoryTotals = new Map<ExpenseCategory, number>();
  for (const e of inRange) {
    categoryTotals.set(e.category, (categoryTotals.get(e.category) ?? 0) + e.amountYen);
  }
  const byCategory = [...categoryTotals.entries()]
    .map(([category, sum]) => ({ category, totalYen: sum, ratio: totalYen > 0 ? sum / totalYen : 0 }))
    .sort((a, b) => b.totalYen - a.totalYen);

  return {
    period,
    from,
    to,
    totalYen,
    monthlyAverageYen: Math.round(totalYen / months),
    perKmYen: distanceKm ? Math.round((totalYen / distanceKm) * 10) / 10 : null,
    distanceKm,
    byMonth,
    byCategory,
  };
}

/**
 * 年に1回払うことが多い項目。記録が1年分そろっていなくても、直近1年の支払いをそのまま来年も払う見込みにする
 * （月平均に直して伸ばすと、払った月が入っているかどうかで大きくずれるため）
 */
const ANNUAL_CATEGORIES: ReadonlySet<ExpenseCategory> = new Set(['insurance', 'car_tax']);

export interface CostForecast {
  /** 今後12か月の見込み（推計。登録済みの記録から出す） */
  totalYen: number;
  byCategory: { category: ExpenseCategory; totalYen: number }[];
  /** 見込みに使った記録の月数（1〜12）。12未満なら、その月数の平均から12か月分に伸ばした */
  basisMonths: number;
  /**
   * 車検：included = 今後12か月に満了があり、前回の車検の金額を入れた／
   * due_amount_unknown = 満了はあるが前回の金額の記録が無く、入れていない／not_due = 今後12か月に満了が無い
   */
  shaken: 'included' | 'due_amount_unknown' | 'not_due';
}

/**
 * 今後12か月の維持費の見込み（【要確認】計算のしかたは仮）。
 * - 直近12か月（記録が1年に満たなければ最初の記録の月から）の登録済みの支出を、項目ごとに12か月分に直す
 * - 自動車保険・自動車税は、直近1年の支払いをそのまま見込む
 * - 車検は2年ごとなので、今後12か月に満了があるときだけ、前回の車検の金額を見込む
 * 記録が1件も無ければ null
 */
export function forecastNext12Months(expenses: ExpenseLike[], today: IsoDate, shakenDueOn: IsoDate | null): CostForecast | null {
  const past = expenses.filter((e) => e.date <= today);
  if (past.length === 0) return null;
  const windowFrom = addDays(addMonths(today, -12), 1);
  const first = past.reduce((min, e) => (e.date < min ? e.date : min), past[0].date);
  const basisMonths = Math.min(12, Math.max(1, monthsInclusive(first > windowFrom ? first : windowFrom, today)));

  const sums = new Map<ExpenseCategory, number>();
  for (const e of past) {
    if (e.date < windowFrom || e.category === 'shaken') continue;
    sums.set(e.category, (sums.get(e.category) ?? 0) + e.amountYen);
  }
  const byCategory: CostForecast['byCategory'] = [];
  for (const [category, sum] of sums) {
    byCategory.push({ category, totalYen: ANNUAL_CATEGORIES.has(category) ? sum : Math.round((sum * 12) / basisMonths) });
  }

  let shaken: CostForecast['shaken'] = 'not_due';
  if (shakenDueOn && shakenDueOn > today && shakenDueOn <= addMonths(today, 12)) {
    const last = past.filter((e) => e.category === 'shaken').sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (last) {
      byCategory.push({ category: 'shaken', totalYen: last.amountYen });
      shaken = 'included';
    } else {
      shaken = 'due_amount_unknown';
    }
  }
  byCategory.sort((a, b) => b.totalYen - a.totalYen);
  return { totalYen: byCategory.reduce((s, c) => s + c.totalYen, 0), byCategory, basisMonths, shaken };
}

export interface OwnershipCost {
  /** 購入額＋登録済みの維持費（すべての期間）−売却額 */
  totalYen: number;
  purchaseYen: number;
  runningYen: number;
  saleYen: number;
}

/** トータルコスト（所有してからの合計）。購入額が分からなければ null */
export function ownershipCost(purchaseYen: number | null, saleYen: number | null, expenses: ExpenseLike[]): OwnershipCost | null {
  if (purchaseYen == null) return null;
  const runningYen = expenses.reduce((s, e) => s + e.amountYen, 0);
  const sale = saleYen ?? 0;
  return { totalYen: purchaseYen + runningYen - sale, purchaseYen, runningYen, saleYen: sale };
}
