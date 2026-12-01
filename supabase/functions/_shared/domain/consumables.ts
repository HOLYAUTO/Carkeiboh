/**
 * 消耗品（ワイパー・エアクリーナー・空気圧点検など）の周期と次回の目安。
 * オイル交換と同じ計算（距離と期間の早い方、走行ペースで予測日を出す）を品目ごとに使う。
 */
import type { IsoDate } from './dates.ts';
import type { OdoReading } from './odo.ts';
import { dailyPace, estimateOdoOn } from './pace.ts';
import { forecastService, type ServiceForecast, type ServiceInterval } from './service.ts';

export const CONSUMABLE_ITEMS = [
  'tire_pressure',
  'wiper',
  'air_filter',
  'ac_filter',
  'fuel_filter',
  'battery',
  'coolant',
  'brake_fluid',
  'atf',
  'mt_oil',
  'diff_oil',
] as const;
export type ConsumableItem = (typeof CONSUMABLE_ITEMS)[number];

export function isConsumableItem(value: unknown): value is ConsumableItem {
  return typeof value === 'string' && (CONSUMABLE_ITEMS as readonly string[]).includes(value);
}

export const CONSUMABLE_LABELS: Record<ConsumableItem, string> = {
  tire_pressure: '空気圧の点検',
  wiper: 'ワイパーゴム',
  air_filter: 'エアクリーナー（エアフィルター）',
  ac_filter: 'エアコンフィルター',
  fuel_filter: '燃料フィルター',
  battery: 'バッテリー',
  coolant: '冷却水（LLC）',
  brake_fluid: 'ブレーキフルード',
  atf: 'AT・CVTフルード',
  mt_oil: 'ミッションオイル',
  diff_oil: 'デフ・トランスファーオイル',
};

/**
 * 【要確認】既定の周期。品目の一般的な目安として仮に置いた値で、車種ごとのメーカー指定ではない。
 * 利用者が「メーカー指定」または「ご自身の設定」で直せる（consumable_settings）。
 * 2026-11-29 に自動車メディアの一般的な目安と照らし、エアコンフィルターを 1年または1万km に直した（社内資料/要確認一覧.md 92）。
 */
export const DEFAULT_CONSUMABLE_INTERVALS: Record<ConsumableItem, ServiceInterval> = {
  tire_pressure: { km: null, months: 1 },
  wiper: { km: null, months: 12 },
  air_filter: { km: 30000, months: 24 },
  ac_filter: { km: 10000, months: 12 },
  fuel_filter: { km: 40000, months: null },
  battery: { km: null, months: 36 },
  coolant: { km: null, months: 48 },
  brake_fluid: { km: null, months: 24 },
  atf: { km: 40000, months: null },
  mt_oil: { km: 40000, months: null },
  diff_oil: { km: 40000, months: null },
};

/** 品目ごとの注意書き（周期の画面に出す） */
export const CONSUMABLE_NOTES: Partial<Record<ConsumableItem, string>> = {
  tire_pressure: '空気圧は少しずつ自然に下がります。タイヤが冷えているときに、指定空気圧と比べてください。',
  fuel_filter: '多くのガソリン車は燃料フィルターの定期交換が要りません（燃料タンクの中にあるため）。交換が要るかは取扱説明書・メンテナンスノートで確かめてください。ディーゼル車は定期交換が要ることが多いです。',
  coolant: '長寿命の冷却水（スーパーLLC など）を使う車種は、交換の周期がもっと長いことがあります。メーカー指定の周期を入れてください。',
  battery: '使い方（短い距離が多い、アイドリングストップ車など）で寿命が変わります。',
  atf: '車種によっては交換を勧めていないものもあります。交換するかは整備工場に相談してください。',
};

/**
 * 「点検・補充」の記録でも周期をやり直す品目。それ以外は「交換」の記録だけで周期を数える
 * （冷却水を補充しただけでは、交換の時期は変わらないため）
 */
const RESET_BY_CHECK: ReadonlySet<ConsumableItem> = new Set(['tire_pressure']);

export type Transmission = 'at' | 'mt' | 'cvt' | 'other';
export type Drivetrain = '2wd' | '4wd';

export interface ConsumableVehicleSpec {
  transmission: Transmission | null;
  drivetrain: Drivetrain | null;
  powertrain: 'gasoline' | 'diesel' | 'hybrid' | 'electric' | null;
}

/**
 * 車両の仕様に応じて出す品目。変速機・駆動方式が分からないあいだは、それに関わる品目を出さない（推測しない）。
 * すでに記録がある品目は、仕様に関係なく出す（記録を隠さないため）
 */
export function applicableConsumables(spec: ConsumableVehicleSpec, recorded: Iterable<ConsumableItem> = []): ConsumableItem[] {
  const has = new Set(recorded);
  const engine = spec.powertrain !== 'electric';
  return CONSUMABLE_ITEMS.filter((item) => {
    if (has.has(item)) return true;
    switch (item) {
      case 'air_filter':
      case 'fuel_filter':
        return engine;
      case 'atf':
        return engine && (spec.transmission === 'at' || spec.transmission === 'cvt');
      case 'mt_oil':
        return engine && spec.transmission === 'mt';
      case 'diff_oil':
        return spec.drivetrain === '4wd';
      default:
        return true;
    }
  });
}

export type ConsumableAction = 'replaced' | 'checked';

export interface ConsumableRecordLike {
  id: string;
  item: ConsumableItem;
  date: IsoDate;
  /** 実走行距離に揃えた値。記録に無ければ null */
  odoKm: number | null;
  action: ConsumableAction;
}

export type IntervalSource = 'maker' | 'user';

export interface ConsumableSetting {
  item: ConsumableItem;
  interval: ServiceInterval;
  source: IntervalSource;
  notify: boolean;
  reservedOn: IsoDate | null;
}

export interface ConsumableState {
  item: ConsumableItem;
  label: string;
  interval: ServiceInterval;
  /** 周期の出どころ。null は既定（仮）の周期 */
  source: IntervalSource | null;
  notify: boolean;
  /** 予約した日（今日以降のものだけ。過ぎたら null） */
  reservedOn: IsoDate | null;
  /** 最後の記録（交換・点検どちらでも） */
  lastRecord: ConsumableRecordLike | null;
  /** 周期の起点になった記録の ID と、次回の目安。起点が無ければ null（予測を出さない） */
  baselineId: string | null;
  forecast: ServiceForecast | null;
}

export interface ConsumableInput {
  items: ConsumableItem[];
  records: ConsumableRecordLike[];
  settings: ConsumableSetting[];
  /** normalizeReadings 済みの ODO 記録 */
  readings: OdoReading[];
  annualKmEstimate: number;
  today: IsoDate;
}

function latest(records: ConsumableRecordLike[]): ConsumableRecordLike | null {
  return records.reduce<ConsumableRecordLike | null>(
    (a, b) => (!a || b.date > a.date || (b.date === a.date && (b.odoKm ?? 0) > (a.odoKm ?? 0)) ? b : a),
    null,
  );
}

/**
 * 品目ごとの次回の目安。記録が1件も無い品目は予測を出さない（いつ交換したか分からないため）。
 * 起点の記録に走行距離が無ければ、その日の推定ODOを起点にする
 */
export function consumableStates(input: ConsumableInput): ConsumableState[] {
  const { readings, annualKmEstimate, today } = input;
  const pace = dailyPace(readings, annualKmEstimate);
  return input.items.map((item) => {
    const setting = input.settings.find((s) => s.item === item) ?? null;
    const interval = setting?.interval ?? DEFAULT_CONSUMABLE_INTERVALS[item];
    const mine = input.records.filter((r) => r.item === item);
    const lastRecord = latest(mine);
    const baseline = latest(RESET_BY_CHECK.has(item) ? mine : mine.filter((r) => r.action === 'replaced'));
    let forecast: ServiceForecast | null = null;
    if (baseline) {
      const before = readings.filter((r) => r.date <= baseline.date);
      const estimated = baseline.odoKm == null;
      const odoKm = baseline.odoKm ?? estimateOdoOn(before.length > 0 ? before : readings, pace, baseline.date) ?? 0;
      forecast = forecastService({
        baseline: { date: baseline.date, odoKm },
        // 走行距離の分からない起点で、その日より前の記録も無いときは、距離の周期は数えない（起点の距離が当てにならないため）
        interval: estimated && before.length === 0 ? { km: null, months: interval.months ?? null } : interval,
        readings,
        annualKmEstimate,
        today,
        baselineEstimated: estimated,
      });
      if (forecast.dueDate == null && forecast.dueOdoKm == null) forecast = null;
    }
    const reservedOn = setting?.reservedOn && setting.reservedOn >= today ? setting.reservedOn : null;
    return {
      item,
      label: CONSUMABLE_LABELS[item],
      interval,
      source: setting?.source ?? null,
      notify: setting?.notify ?? true,
      reservedOn,
      lastRecord,
      baselineId: baseline?.id ?? null,
      forecast,
    };
  });
}
