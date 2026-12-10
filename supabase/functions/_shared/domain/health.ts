/**
 * 愛車の健康診断レポート（開発構想 7章）。記録・期限・消耗品・タイヤとブレーキ・燃費から、気をつけたいことをまとめる。
 * クルマを見て確かめたものではないため、診断は断定しない（「記録から見ると」「確かめてください」と書く）。
 * アプリ（@domain/health.ts）からも Edge Functions からも使えるよう、外部のパッケージに依存しない。
 */
import { addDays, addMonths, diffDays, type IsoDate } from './dates.ts';
import type { ConsumableState } from './consumables.ts';
import type { FuelEconomyTrend } from './fuel.ts';
import type { OdoReading } from './odo.ts';
import { dailyPace, estimateOdoOn } from './pace.ts';
import { formatDistance, type DistanceUnit } from './units.ts';
import { DEADLINE_LABELS, SOON_DAYS, type DeadlineKind, type PendingNotification, type ServiceReminderInput } from './reminders.ts';

/** attention：期限切れ・目安超え。soon：30日以内。ok：記録の上では問題ない。unknown：記録が無く分からない */
export type HealthLevel = 'attention' | 'soon' | 'ok' | 'unknown';
export type HealthArea = 'deadline' | 'oil' | 'consumable' | 'wear' | 'fuel';

export const HEALTH_AREA_LABELS: Record<HealthArea, string> = {
  deadline: '車検・点検・保険',
  oil: 'オイル・フィルター',
  consumable: '消耗品',
  wear: 'タイヤ・ブレーキ',
  fuel: '燃費',
};

export const HEALTH_LEVEL_LABELS: Record<HealthLevel, string> = {
  attention: '確かめてください',
  soon: 'もうすぐ',
  ok: '記録の上では問題なし',
  unknown: '記録がありません',
};

export interface HealthItem {
  area: HealthArea;
  label: string;
  level: HealthLevel;
  message: string;
  dueOn?: IsoDate | null;
}

export interface HealthWearCheck {
  kind: 'tire' | 'brake';
  date: IsoDate;
  replaced: boolean;
  remainingMm: number | null;
  /** 点検した日の走行距離（メーター交換を足した実走行距離）。予測に使う。無ければ null */
  odoKm?: number | null;
  /** 記録の ID（通知の鍵に使う） */
  id?: string;
}

/** 走行距離からの予測に使う材料（走行ペース）。無ければ予測を出さない */
export interface WearPaceInput {
  /** normalizeReadings 済みの ODO の記録 */
  readings: OdoReading[];
  annualKmEstimate: number;
  distanceUnit?: DistanceUnit;
}

export interface HealthInput {
  today: IsoDate;
  deadlines: { kind: DeadlineKind; dueOn: IsoDate }[];
  oil: ServiceReminderInput | null;
  filter: ServiceReminderInput | null;
  consumables: ConsumableState[];
  wearChecks: HealthWearCheck[];
  fuelTrend: FuelEconomyTrend | null;
  /** 渡せば、タイヤの溝・ブレーキパッドが目安に届く時期を走行距離から推定して出す */
  wearPace?: WearPaceInput;
}

export interface HealthReport {
  items: HealthItem[];
  counts: Record<HealthLevel, number>;
  /** 一言のまとめ（断定しない） */
  summary: string;
}

/**
 * 【要確認】タイヤの溝・ブレーキパッドの残りの目安（仮の値。社内資料/要確認一覧.md 140）。
 * タイヤは法令の使用限度が 1.6mm（スリップサイン）。それより前の 4mm で交換を考える目安にした。
 * ブレーキパッドは新品が約10mm、3mm 前後で交換を勧められることが多い
 */
export const WEAR_THRESHOLDS_MM: Record<'tire' | 'brake', { attention: number; soon: number }> = {
  tire: { attention: 1.6, soon: 4 },
  brake: { attention: 2, soon: 3 },
};
/** 【要確認】タイヤ・ブレーキの点検の記録がこれより古ければ「点検から時間が経っています」とする（仮の値。140） */
export const WEAR_CHECK_STALE_MONTHS = 12;

/** 必ず登録しておきたい期限。無ければ「未登録」として出す */
const REQUIRED_DEADLINES: DeadlineKind[] = ['shaken', 'compulsory_insurance'];
const DEADLINE_ORDER: DeadlineKind[] = ['shaken', 'compulsory_insurance', 'insurance', 'inspection_legal', 'inspection_voluntary'];

function levelByDays(remainingDays: number): HealthLevel {
  return remainingDays < 0 ? 'attention' : remainingDays <= SOON_DAYS ? 'soon' : 'ok';
}

function deadlineItems(input: HealthInput): HealthItem[] {
  const items: HealthItem[] = [];
  for (const kind of DEADLINE_ORDER) {
    const d = input.deadlines.filter((x) => x.kind === kind).sort((a, b) => (a.dueOn < b.dueOn ? -1 : 1))[0];
    const label = DEADLINE_LABELS[kind];
    if (!d) {
      if (REQUIRED_DEADLINES.includes(kind)) {
        items.push({ area: 'deadline', label, level: 'unknown', message: '期限が登録されていません。車検証・保険証券で確かめて登録すると、前もって知らせます。' });
      }
      continue;
    }
    const days = diffDays(input.today, d.dueOn);
    const level = levelByDays(days);
    const message =
      level === 'attention'
        ? `期限を${-days}日過ぎています。更新済みなら、新しい期限を登録してください。`
        : level === 'soon'
          ? `あと${days}日です。早めに予約・手続きをしてください。`
          : `あと${days}日です。`;
    items.push({ area: 'deadline', label, level, message, dueOn: d.dueOn });
  }
  return items;
}

function serviceItem(label: string, s: ServiceReminderInput | null): HealthItem {
  if (!s) return { area: 'oil', label, level: 'unknown', message: '交換の記録がありません。前回の交換を記録すると、次の目安を出します。' };
  const f = s.forecast;
  const days = f.remainingDays;
  if (days == null) return { area: 'oil', label, level: 'unknown', message: '周期が設定されていないため、目安を出せません。' };
  const level = levelByDays(days);
  const message =
    level === 'attention'
      ? '記録と走行ペースから見ると、交換の目安を過ぎているかもしれません。'
      : level === 'soon'
        ? `目安まであと${days}日ほど（推定）です。`
        : `目安まであと${days}日ほど（推定）です。`;
  return { area: 'oil', label, level, message, dueOn: f.dueDate };
}

/** 記録のある品目は1件ずつ、記録の無い品目は1件にまとめる（品目が多く、並べると読みにくいため） */
function consumableItems(states: ConsumableState[]): HealthItem[] {
  const unrecorded = states.filter((c) => !c.forecast);
  const recorded = states.flatMap((c): HealthItem[] => {
    if (!c.forecast) return [];
    const days = c.forecast.remainingDays;
    if (days == null) return [{ area: 'consumable', label: c.label, level: 'unknown', message: '周期が設定されていません。' }];
    const level = levelByDays(days);
    const message = c.reservedOn
      ? `${c.reservedOn} に予約済みです。`
      : level === 'attention'
        ? '記録から見ると、目安を過ぎているかもしれません。'
        : `目安まであと${days}日ほど（推定）です。`;
    return [{ area: 'consumable' as const, label: c.label, level: c.reservedOn && level !== 'ok' ? ('soon' as const) : level, message, dueOn: c.forecast.dueDate }];
  });
  if (unrecorded.length === 0) return recorded;
  return [
    ...recorded,
    {
      area: 'consumable',
      label: '記録の無い消耗品',
      level: 'unknown',
      message: `${unrecorded.map((c) => c.label).join('・')}は、交換・点検の記録がありません。前回の交換を記録すると、目安を出します。`,
    },
  ];
}

function wearItem(kind: 'tire' | 'brake', checks: HealthWearCheck[], today: IsoDate, pace?: WearPaceInput): HealthItem {
  const label = kind === 'tire' ? 'タイヤの溝' : 'ブレーキパッドの残り';
  const last = checks.filter((c) => c.kind === kind).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (!last) return { area: 'wear', label, level: 'unknown', message: '点検の記録がありません。点検や交換のときに残りの厚さを記録すると、ここに出ます。' };
  const stale = addMonths(last.date, WEAR_CHECK_STALE_MONTHS) < today;
  if (last.remainingMm == null) {
    return {
      area: 'wear',
      label,
      level: stale ? 'soon' : 'ok',
      message: `${last.date} に${last.replaced ? '交換' : '点検'}した記録があります（残りの厚さの記録は無し）。${stale ? '前回から1年以上たっています。点検をおすすめします。' : ''}`,
    };
  }
  const t = WEAR_THRESHOLDS_MM[kind];
  const mm = last.remainingMm;
  const level: HealthLevel = mm <= t.attention ? 'attention' : mm <= t.soon || stale ? 'soon' : 'ok';
  const tail =
    level === 'attention'
      ? kind === 'tire'
        ? '使用限度（1.6mm）に近いか、下回っている可能性があります。早めに整備工場で確かめてください。'
        : '交換の目安を下回っている可能性があります。早めに整備工場で確かめてください。'
      : mm <= t.soon
        ? '交換を考える目安に近づいています。'
        : stale
          ? '前回の点検から1年以上たっています。点検をおすすめします。'
          : '';
  const forecast = level !== 'attention' && pace ? wearForecast(kind, checks, pace, today) : null;
  if (forecast?.dueDate) {
    return {
      area: 'wear',
      label,
      level,
      message: `${last.date} の記録で残り ${mm}mm。${tail}${wearForecastText(forecast, pace?.distanceUnit)}`,
      dueOn: forecast.dueDate,
    };
  }
  return { area: 'wear', label, level, message: `${last.date} の記録で残り ${mm}mm。${tail}` };
}

function fuelItem(trend: FuelEconomyTrend | null): HealthItem {
  const label = '燃費の推移';
  if (!trend) return { area: 'fuel', label, level: 'unknown', message: '満タンの給油を走行距離つきで4回以上記録すると、推移を見られます。' };
  if (trend.trend === 'worse') {
    return {
      area: 'fuel',
      label,
      level: 'soon',
      message: `直近の燃費が、その前の平均より${Math.abs(trend.changePercent)}%悪くなっています。季節や乗り方でも変わるため、空気圧などを確かめてください。`,
    };
  }
  return { area: 'fuel', label, level: 'ok', message: trend.trend === 'better' ? '直近の燃費は、その前の平均よりよくなっています。' : '燃費は、その前の平均とほぼ同じです。' };
}

const LEVEL_RANK: Record<HealthLevel, number> = { attention: 0, soon: 1, unknown: 2, ok: 3 };

/** 健康診断レポート。気をつけたい順（確かめてください → もうすぐ → 記録なし → 問題なし）に並べる */
export function vehicleHealthReport(input: HealthInput): HealthReport {
  const items = [
    ...deadlineItems(input),
    serviceItem('エンジンオイル', input.oil),
    serviceItem('オイルフィルター', input.filter),
    ...consumableItems(input.consumables),
    wearItem('tire', input.wearChecks, input.today, input.wearPace),
    wearItem('brake', input.wearChecks, input.today, input.wearPace),
    fuelItem(input.fuelTrend),
  ];
  const sorted = items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => LEVEL_RANK[a.item.level] - LEVEL_RANK[b.item.level] || a.i - b.i)
    .map((x) => x.item);
  const counts: Record<HealthLevel, number> = { attention: 0, soon: 0, ok: 0, unknown: 0 };
  for (const i of items) counts[i.level]++;
  const summary =
    counts.attention > 0
      ? `記録から見ると、確かめてほしいことが${counts.attention}件あります。`
      : counts.soon > 0
        ? `記録から見ると、もうすぐ時期が来るものが${counts.soon}件あります。`
        : counts.ok > 0
          ? '記録の上では、気をつけたいことは見つかりませんでした。'
          : 'まだ記録が少ないため、状態をまとめられません。';
  return { items: sorted, counts, summary };
}

/** 【要確認】この日数より前の点検の記録では、溝・残りの通知を送らない（仮の値。社内資料/要確認一覧.md 140）。
 * 通知を入れた時点で、古い記録（その後に交換したが記録していないもの）で知らせないため */
export const WEAR_NOTIFY_RECENT_DAYS = 30;

export interface WearNotificationCheck extends HealthWearCheck {
  id: string;
}

/**
 * タイヤの溝・ブレーキパッドの残りが少ない記録が入ったときの通知（開発構想 7章「残りが少ないときの通知」）。
 * 種類ごとにいちばん新しい記録だけを見る。目安（WEAR_THRESHOLDS_MM の soon）以下なら1回だけ知らせ、
 * さらに使用限度の近く（attention）まで減った記録が入ったら、もう1回知らせる。キーは記録ごと。
 * 通知のオン・オフは「消耗品・空気圧」（consumable）に従う。断定はしない
 */
export function wearNotifications(input: {
  vehicleName: string;
  today: IsoDate;
  checks: WearNotificationCheck[];
  sentKeys: ReadonlySet<string>;
  /** 渡せば、走行距離からの予測で目安に届く2週間前にも知らせる */
  pace?: WearPaceInput;
}): PendingNotification[] {
  const result: PendingNotification[] = [];
  for (const kind of ['tire', 'brake'] as const) {
    const last = input.checks.filter((c) => c.kind === kind).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
    const forecastNotice = input.pace ? wearForecastNotification(kind, input) : null;
    if (forecastNotice) result.push(forecastNotice);
    if (!last || last.remainingMm == null || last.replaced) continue;
    if (last.date > input.today || diffDays(last.date, input.today) > WEAR_NOTIFY_RECENT_DAYS) continue;
    const t = WEAR_THRESHOLDS_MM[kind];
    const mm = last.remainingMm;
    if (mm > t.soon) continue;
    const level = mm <= t.attention ? 'attention' : 'soon';
    const key = `wear:${kind}:${last.id}:${level}`;
    if (input.sentKeys.has(key)) continue;
    const label = kind === 'tire' ? 'タイヤの溝' : 'ブレーキパッド';
    const body =
      level === 'attention'
        ? kind === 'tire'
          ? `${last.date} の記録で残り ${mm}mm です。使用限度（1.6mm）に近いか、下回っている可能性があります。早めに整備工場で確かめてください。`
          : `${last.date} の記録で残り ${mm}mm です。交換の目安を下回っている可能性があります。早めに整備工場で確かめてください。`
        : `${last.date} の記録で残り ${mm}mm です。交換を考える目安に近づいています。`;
    result.push({ kind: 'consumable', keys: [key], title: `${input.vehicleName}：${label}が少なくなっています`, body });
  }
  return result;
}

/**
 * 【要確認】新品の厚さの目安（仮の値。社内資料/要確認一覧.md 140）。交換の記録に残りの厚さが無いとき、予測の起点に使う。
 * タイヤは乗用車の夏タイヤで約 8mm、ブレーキパッドは約 10mm。銘柄・サイズで違う
 */
export const NEW_WEAR_MM: Record<'tire' | 'brake', number> = { tire: 8, brake: 10 };
/** この距離より短い間の記録では、減り方を出さない（測り方の誤差のほうが大きいため） */
export const WEAR_FORECAST_MIN_SPAN_KM = 1000;
/** 予測がこれより先（km）になるときは出さない（減り方がほとんど無い記録で、当てにならない値を出さないため） */
export const WEAR_FORECAST_MAX_KM = 150_000;
/** 最後に測った記録がこれより古い（月）ときは予測しない */
export const WEAR_FORECAST_STALE_MONTHS = 24;
/** 予測で目安に届く日の、この日数前に知らせる */
export const WEAR_FORECAST_NOTIFY_DAYS = 14;

export interface WearForecast {
  kind: 'tire' | 'brake';
  /** いちばん新しく測った記録の ID（通知の鍵に使う。無ければ日付） */
  baseKey: string;
  /** 目安（交換を考える残り mm） */
  targetMm: number;
  /** 1,000km あたり減る mm */
  mmPer1000Km: number;
  /** 目安に届く推定の走行距離（実走行距離） */
  dueOdoKm: number;
  /** 今日から目安までの推定の残り km（負なら超えている見込み） */
  remainingKm: number;
  dueDate: IsoDate | null;
  remainingDays: number | null;
  /** measured：測った記録2件以上から。assumed_new：交換した時の新品の厚さ（仮の値）を起点にした */
  basis: 'measured' | 'assumed_new';
}

/**
 * タイヤの溝・ブレーキパッドが目安（WEAR_THRESHOLDS_MM の soon）に届く時期を、走行距離から推定する。
 * いちばん新しい交換から後の記録だけを使い、最初と最後に測った値から 1km あたりの減り方を出す。
 * 交換の記録に残りの厚さが無ければ、新品の厚さ（NEW_WEAR_MM、仮の値）を起点にする。
 * 走行距離の無い記録・減っていない記録・短すぎる区間・古すぎる記録では出さない（推測で断定しない）
 */
export function wearForecast(kind: 'tire' | 'brake', checks: HealthWearCheck[], pace: WearPaceInput, today: IsoDate): WearForecast | null {
  const mine = checks
    .filter((c) => c.kind === kind && c.date <= today)
    .sort((a, b) => (a.date === b.date ? (a.odoKm ?? 0) - (b.odoKm ?? 0) : a.date < b.date ? -1 : 1));
  let start = 0;
  mine.forEach((c, i) => {
    if (c.replaced) start = i;
  });
  let basis: WearForecast['basis'] = 'measured';
  const points: { odoKm: number; mm: number; date: IsoDate; key: string }[] = [];
  for (const c of mine.slice(start)) {
    if (c.odoKm == null) continue;
    let mm = c.remainingMm;
    if (mm == null && c.replaced) {
      mm = NEW_WEAR_MM[kind];
      basis = 'assumed_new';
    }
    if (mm == null) continue;
    points.push({ odoKm: c.odoKm, mm, date: c.date, key: c.id ?? c.date });
  }
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  if (addMonths(last.date, WEAR_FORECAST_STALE_MONTHS) < today) return null;
  const span = last.odoKm - first.odoKm;
  const drop = first.mm - last.mm;
  if (span < WEAR_FORECAST_MIN_SPAN_KM || drop <= 0) return null;
  const targetMm = WEAR_THRESHOLDS_MM[kind].soon;
  if (last.mm <= targetMm) return null;
  const perKm = drop / span;
  const toTarget = (last.mm - targetMm) / perKm;
  if (toTarget > WEAR_FORECAST_MAX_KM) return null;
  const dueOdoKm = Math.round(last.odoKm + toTarget);

  const p = dailyPace(pace.readings, pace.annualKmEstimate);
  const estimatedToday = Math.max(estimateOdoOn(pace.readings, p, today) ?? last.odoKm, last.odoKm);
  const latest = pace.readings.at(-1);
  const from = latest && latest.odoKm >= last.odoKm ? latest : { date: last.date, odoKm: last.odoKm };
  const dueDate = p.kmPerDay > 0 ? addDays(from.date, Math.ceil((dueOdoKm - from.odoKm) / p.kmPerDay)) : null;
  return {
    kind,
    baseKey: last.key,
    targetMm,
    mmPer1000Km: Math.round(perKm * 1000 * 100) / 100,
    dueOdoKm,
    remainingKm: dueOdoKm - estimatedToday,
    dueDate,
    remainingDays: dueDate ? diffDays(today, dueDate) : null,
    basis,
  };
}

/** 画面に出す一文。「推定」と書き、断定しない */
export function wearForecastText(f: WearForecast, unit: DistanceUnit = 'km'): string {
  const km = Math.max(0, Math.round(f.remainingKm / 100) * 100);
  const when = f.dueDate ? `（${Number(f.dueDate.slice(0, 4))}年${Number(f.dueDate.slice(5, 7))}月ごろ）` : '';
  const head = f.remainingKm > 0 ? `走行距離から推定すると、あと約${formatDistance(km, unit)}${when}で` : `走行距離から推定すると、すでに`;
  const tail = f.basis === 'assumed_new' ? '（新品の厚さを仮に置いた計算です）' : '';
  return `${head}交換を考える目安（${f.targetMm}mm）に届く見込みです${tail}。`;
}

function wearForecastNotification(
  kind: 'tire' | 'brake',
  input: { vehicleName: string; today: IsoDate; checks: WearNotificationCheck[]; sentKeys: ReadonlySet<string>; pace?: WearPaceInput },
): PendingNotification | null {
  if (!input.pace) return null;
  const f = wearForecast(kind, input.checks, input.pace, input.today);
  if (!f || f.remainingDays == null || f.remainingDays < 0 || f.remainingDays > WEAR_FORECAST_NOTIFY_DAYS) return null;
  const key = `wear-forecast:${kind}:${f.baseKey}:w2`;
  if (input.sentKeys.has(key)) return null;
  const label = kind === 'tire' ? 'タイヤの溝' : 'ブレーキパッド';
  const date = `${Number(f.dueDate!.slice(5, 7))}月${Number(f.dueDate!.slice(8, 10))}日`;
  return {
    kind: 'consumable',
    keys: [key],
    title: `${input.vehicleName}：${label}が目安に近づいています（推定）`,
    body: `記録と走行ペースから、${date}ごろに残り${f.targetMm}mm（交換を考える目安）に届く見込みです。点検や整備のついでに確かめてください。`,
  };
}
