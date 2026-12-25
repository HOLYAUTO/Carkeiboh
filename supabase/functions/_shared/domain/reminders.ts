import { addDays, addMonths, diffDays, formatDaysLeft, formatMonthDay, type IsoDate } from './dates.ts';
import type { ConsumableItem } from './consumables.ts';
import type { ServiceForecast } from './service.ts';
import { formatDistance, type DistanceUnit } from './units.ts';

export type ReminderKind = 'oil' | 'filter' | 'consumable' | 'shaken' | 'inspection' | 'insurance' | 'car_tax';

export const REMINDER_LABELS: Record<ReminderKind, string> = {
  oil: 'オイル交換',
  filter: 'オイルフィルター',
  consumable: '消耗品・空気圧',
  shaken: '車検',
  inspection: '定期点検',
  insurance: '自動車保険・自賠責',
  car_tax: '自動車税',
};

/** 項目ごとの通知オン・オフの既定値。自動車税だけ既定でオフ */
export const DEFAULT_REMINDER_SETTINGS: Record<ReminderKind, boolean> = {
  oil: true,
  filter: true,
  consumable: true,
  shaken: true,
  inspection: true,
  insurance: true,
  car_tax: false,
};

export type DeadlineKind = 'shaken' | 'inspection_legal' | 'inspection_voluntary' | 'insurance' | 'compulsory_insurance';

export const DEADLINE_LABELS: Record<DeadlineKind, string> = {
  shaken: '車検満了',
  inspection_legal: '法定点検',
  inspection_voluntary: '任意点検',
  insurance: '自動車保険の満期',
  compulsory_insurance: '自賠責保険の満期',
};

/**
 * ワンタッチ更新の選択肢（月数）。車検は自家用乗用が2年・事業用や貨物が1年、
 * 法定点検は12か月・24か月、保険は1年契約が多い。任意点検は半年ごとの人もいるので6か月から。
 * 【要確認】自賠責は車検に合わせて24・25か月で入ることが多いため、12・24・25か月を仮に置く
 */
export const DEADLINE_RENEW_MONTHS: Record<DeadlineKind, number[]> = {
  shaken: [12, 24],
  inspection_legal: [12, 24],
  inspection_voluntary: [6, 12],
  insurance: [12, 24],
  compulsory_insurance: [12, 24, 25],
};

/** '1年後'・'6か月後' */
export function renewLabel(months: number): string {
  return months % 12 === 0 ? `${months / 12}年後` : `${months}か月後`;
}

/**
 * ワンタッチ更新の新しい期限。今の期限から months 後にする（満了日の前に車検を受けると、新しい満了日は前の満了日から数えるため）。
 * 期限が未登録、または months 後でもまだ今日より前（長く更新していなかった）なら、今日から数える
 */
export function renewedDueOn(current: IsoDate | null, months: number, today: IsoDate): IsoDate {
  if (current) {
    const next = addMonths(current, months);
    if (next > today) return next;
  }
  return addMonths(today, months);
}

/** 有効な期限だけを渡す（更新を登録した旧契約は superseded として除外される） */
export interface Deadline {
  id: string;
  kind: DeadlineKind;
  dueOn: IsoDate;
}

interface Stage {
  id: string;
  fireOn: IsoDate;
}

type StageRule = { id: string; months?: number; days?: number };

/** 5.4 の通知タイミング（目安日・期限日からさかのぼる） */
const SERVICE_STAGES: StageRule[] = [{ id: 'm1', months: 1 }, { id: 'w2', days: 14 }, { id: 'd0', days: 0 }];
/**
 * 【要確認】消耗品は目安日の2週間前と当日。周期の短い空気圧の点検（1か月）は当日だけにする
 * （1か月前の段階が前回の点検の日と重なるため）
 */
const CONSUMABLE_STAGES: StageRule[] = [{ id: 'w2', days: 14 }, { id: 'd0', days: 0 }];
const SHORT_CYCLE_STAGES: StageRule[] = [{ id: 'd0', days: 0 }];
/** この月数以下の周期は、当日だけ知らせる */
export const SHORT_CYCLE_MONTHS = 3;
/** 【要確認】自賠責の通知の時期は決まっていないため、自動車保険と同じにする */
const INSURANCE_STAGES: StageRule[] = [{ id: 'm2', months: 2 }, { id: 'm1', months: 1 }, { id: 'd14', days: 14 }, { id: 'd7', days: 7 }, { id: 'd1', days: 1 }];
const DEADLINE_STAGES: Record<DeadlineKind, StageRule[]> = {
  shaken: [{ id: 'm3', months: 3 }, { id: 'm2', months: 2 }, { id: 'm1', months: 1 }, { id: 'd7', days: 7 }, { id: 'd0', days: 0 }],
  inspection_legal: [{ id: 'm2', months: 2 }, { id: 'm1', months: 1 }, { id: 'd7', days: 7 }, { id: 'd0', days: 0 }],
  inspection_voluntary: [{ id: 'm2', months: 2 }, { id: 'm1', months: 1 }, { id: 'd7', days: 7 }, { id: 'd0', days: 0 }],
  insurance: INSURANCE_STAGES,
  compulsory_insurance: INSURANCE_STAGES,
};
/**
 * 【要確認】満了日を過ぎても更新が登録されていない期限は、満了日のこの日数後に1回だけ知らせる
 * （車検を受けたのに新しい満了日を入れ忘れると、次の車検の通知が届かなくなるため）
 */
export const DEADLINE_OVERDUE_NOTIFY_DAYS = 7;
/** 【要確認】満了日からこの日数より前の期限は、古い記録として満了後の通知を送らない */
export const DEADLINE_OVERDUE_NOTIFY_MAX_DAYS = 60;

/** 推定の残りがこの距離を切ったら通知 */
export const SERVICE_REMAINING_KM_ALERT = 500;
/** 【要確認】自動車税は「5月の納付時期」。通知日は仮に5月1日とする */
export const CAR_TAX_NOTIFY_MONTH_DAY = '05-01';

function buildStages(due: IsoDate, rules: StageRule[]): Stage[] {
  return rules.map((r) => ({
    id: r.id,
    fireOn: r.months ? addMonths(due, -r.months) : addDays(due, -(r.days ?? 0)),
  }));
}

/**
 * 今日送るべき段階。過ぎた段階のうち最も新しいものだけを返す
 * （期限を後から登録した場合などに、古い段階の通知をまとめて送らないため）。
 */
function currentStage(stages: Stage[], due: IsoDate, today: IsoDate, allowOverdue: boolean): Stage | null {
  if (today > due && !allowOverdue) return null;
  const passed = stages.filter((s) => s.fireOn <= today);
  return passed.at(-1) ?? null;
}

export interface PendingNotification {
  kind: ReminderKind;
  /** 送信済みの記録に使うキー。1件の通知が複数の段階をまとめることがある */
  keys: string[];
  title: string;
  body: string;
}

export interface ServiceReminderInput {
  /** 前回交換の記録ID。交換し直すとキーが変わり、通知が新しい周期でやり直しになる */
  baselineId: string;
  forecast: ServiceForecast;
}

export interface ConsumableReminderInput {
  item: ConsumableItem;
  label: string;
  baselineId: string;
  forecast: ServiceForecast;
  /** 品目ごとの通知のオン・オフ */
  notify: boolean;
  /** 整備工場に予約した日（今日以降）。予約済みのあいだは知らせない */
  reservedOn: IsoDate | null;
  /** 周期の月数（短い周期は当日だけ知らせる） */
  intervalMonths: number | null;
}

export interface ReminderInput {
  vehicleName: string;
  today: IsoDate;
  settings: Record<ReminderKind, boolean>;
  oil: ServiceReminderInput | null;
  filter: ServiceReminderInput | null;
  /** 消耗品（記録があり、予測の出せる品目だけ） */
  consumables?: ConsumableReminderInput[];
  deadlines: Deadline[];
  sentKeys: ReadonlySet<string>;
  /** 通知の文の距離の単位（既定は km） */
  distanceUnit?: DistanceUnit;
}

function serviceNotification(
  kind: 'oil' | 'filter' | 'consumable',
  /** 送信済みの記録のキーの頭（オイルは 'oil'、消耗品は 'consumable:wiper' など） */
  keyPrefix: string,
  label: string,
  input: ServiceReminderInput,
  today: IsoDate,
  sentKeys: ReadonlySet<string>,
  unit: DistanceUnit,
  stages: StageRule[] = SERVICE_STAGES,
): PendingNotification | null {
  const { forecast, baselineId } = input;
  const keys: string[] = [];

  if (forecast.remainingKm != null && forecast.remainingKm <= SERVICE_REMAINING_KM_ALERT) {
    const key = `${keyPrefix}:${baselineId}:km${SERVICE_REMAINING_KM_ALERT}`;
    if (!sentKeys.has(key)) keys.push(key);
  }
  if (forecast.dueDate) {
    // 予測日は日々動くので、目安日を過ぎてしまった場合も当日分は1回送る
    const stage = currentStage(buildStages(forecast.dueDate, stages), forecast.dueDate, today, true);
    if (stage) {
      const key = `${keyPrefix}:${baselineId}:${stage.id}`;
      if (!sentKeys.has(key)) keys.push(key);
    }
  }
  if (keys.length === 0) return null;

  const parts: string[] = [];
  if (forecast.remainingKm != null) {
    parts.push(
      forecast.remainingKm > 0
        ? `推定であと${formatDistance(forecast.remainingKm, unit)}`
        : `推定で${formatDistance(-forecast.remainingKm, unit)}超過`,
    );
  }
  if (forecast.dueDate && forecast.remainingDays != null) {
    parts.push(`目安日 ${formatMonthDay(forecast.dueDate)}（${formatDaysLeft(forecast.remainingDays)}）`);
  }
  const overdue =
    (forecast.remainingKm != null && forecast.remainingKm <= 0) ||
    (forecast.remainingDays != null && forecast.remainingDays < 0);
  return {
    kind,
    keys,
    title: overdue ? `${label}の目安を過ぎています` : `${label}の目安が近づいています`,
    body: parts.join('・'),
  };
}

function deadlineKind(kind: DeadlineKind): ReminderKind {
  return kind === 'shaken' ? 'shaken' : kind === 'insurance' || kind === 'compulsory_insurance' ? 'insurance' : 'inspection';
}

function deadlineNotification(
  deadline: Deadline,
  today: IsoDate,
  sentKeys: ReadonlySet<string>,
): PendingNotification | null {
  // 新しいアプリで足した種類の期限が、古いサーバーやアプリに届いても止まらないよう、知らない種類は飛ばす
  const rules = DEADLINE_STAGES[deadline.kind];
  if (!rules) return null;
  const label = DEADLINE_LABELS[deadline.kind];
  const days = diffDays(today, deadline.dueOn);
  if (days < 0) {
    // 満了後：更新を登録するよう1回だけ知らせる（登録すると期限が superseded になり、ここには来ない）
    const late = -days;
    if (late < DEADLINE_OVERDUE_NOTIFY_DAYS || late > DEADLINE_OVERDUE_NOTIFY_MAX_DAYS) return null;
    const key = `${deadline.kind}:${deadline.id}:a${DEADLINE_OVERDUE_NOTIFY_DAYS}`;
    if (sentKeys.has(key)) return null;
    return {
      kind: deadlineKind(deadline.kind),
      keys: [key],
      title: `${label}日を過ぎています`,
      body: `${label}日（${formatMonthDay(deadline.dueOn)}）から${late}日たちました。更新したら、新しい日付を登録してください。`,
    };
  }
  const stage = currentStage(buildStages(deadline.dueOn, rules), deadline.dueOn, today, false);
  if (!stage) return null;
  const key = `${deadline.kind}:${deadline.id}:${stage.id}`;
  if (sentKeys.has(key)) return null;
  return {
    kind: deadlineKind(deadline.kind),
    keys: [key],
    title: days === 0 ? `今日は${label}日です` : `${label}まで${formatDaysLeft(days)}`,
    body: `${label}日は ${formatMonthDay(deadline.dueOn)} です。`,
  };
}

/** 今日送る通知の一覧（日本時間9:00の定期実行から呼ぶ） */
export function pendingNotifications(input: ReminderInput): PendingNotification[] {
  const { today, settings, sentKeys } = input;
  const result: PendingNotification[] = [];

  if (settings.oil && input.oil) {
    const n = serviceNotification('oil', 'oil', REMINDER_LABELS.oil, input.oil, today, sentKeys, input.distanceUnit ?? 'km');
    if (n) result.push(n);
  }
  if (settings.filter && input.filter) {
    const n = serviceNotification('filter', 'filter', REMINDER_LABELS.filter, input.filter, today, sentKeys, input.distanceUnit ?? 'km');
    if (n) result.push(n);
  }
  if (settings.consumable) {
    for (const c of input.consumables ?? []) {
      if (!c.notify || (c.reservedOn && c.reservedOn >= today)) continue;
      const stages = c.intervalMonths != null && c.intervalMonths <= SHORT_CYCLE_MONTHS ? SHORT_CYCLE_STAGES : CONSUMABLE_STAGES;
      const n = serviceNotification('consumable', `consumable:${c.item}`, c.label, c, today, sentKeys, input.distanceUnit ?? 'km', stages);
      if (n) result.push(n);
    }
  }
  for (const d of input.deadlines) {
    if (!settings[deadlineKind(d.kind)]) continue;
    const n = deadlineNotification(d, today, sentKeys);
    if (n) result.push(n);
  }
  if (settings.car_tax && today.slice(5) === CAR_TAX_NOTIFY_MONTH_DAY) {
    const key = `car_tax:${today.slice(0, 4)}`;
    if (!sentKeys.has(key)) {
      result.push({
        kind: 'car_tax',
        keys: [key],
        title: '自動車税の納付時期です',
        body: '5月は自動車税の納付時期です。納付書をご確認ください。',
      });
    }
  }
  return result.map((n) => ({ ...n, title: `${input.vehicleName}：${n.title}` }));
}

export type AlertLevel = 'overdue' | 'soon' | 'normal';

export interface UpcomingItem {
  kind: ReminderKind;
  label: string;
  dueOn: IsoDate;
  remainingDays: number;
  level: AlertLevel;
  /** 予測に基づく日付なら true（「推定」と表示する） */
  estimated: boolean;
  /** 期限の種類（期限のときだけ。自動車保険と自賠責は kind が同じ insurance なので、これで分ける） */
  deadlineKind?: DeadlineKind;
}

/** これ以内なら「もうすぐ」扱い */
export const SOON_DAYS = 30;

/**
 * ホームの「もうすぐの期限」。通知が届かなくても困らないよう、通知のオン・オフに関係なく出す。
 * 満了を過ぎた車検などは、更新を登録する（期限が superseded になる）まで overdue として残り続ける。
 */
export function upcomingItems(
  input: Pick<ReminderInput, 'today' | 'oil' | 'filter' | 'consumables' | 'deadlines'>,
  horizonDays = 90,
): UpcomingItem[] {
  const { today } = input;
  const items: UpcomingItem[] = [];
  const push = (kind: ReminderKind, label: string, dueOn: IsoDate, estimated: boolean, deadlineKind?: DeadlineKind) => {
    const remainingDays = diffDays(today, dueOn);
    if (remainingDays > horizonDays) return;
    const level: AlertLevel = remainingDays < 0 ? 'overdue' : remainingDays <= SOON_DAYS ? 'soon' : 'normal';
    items.push({ kind, label, dueOn, remainingDays, level, estimated, ...(deadlineKind ? { deadlineKind } : {}) });
  };
  if (input.oil?.forecast.dueDate) push('oil', 'オイル交換の目安', input.oil.forecast.dueDate, true);
  if (input.filter?.forecast.dueDate) push('filter', 'オイルフィルター交換の目安', input.filter.forecast.dueDate, true);
  for (const c of input.consumables ?? []) {
    if (c.forecast.dueDate) push('consumable', c.reservedOn ? `${c.label}（予約済み）` : `${c.label}の目安`, c.forecast.dueDate, true);
  }
  for (const d of input.deadlines) {
    if (!(d.kind in DEADLINE_LABELS)) continue;
    push(deadlineKind(d.kind), DEADLINE_LABELS[d.kind], d.dueOn, false, d.kind);
  }
  return items.sort((a, b) => a.remainingDays - b.remainingDays);
}
