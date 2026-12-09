/**
 * ホーム画面・ロック画面のウィジェットに出す内容。
 * ウィジェットは自分では計算できない（アプリが渡した文字を並べるだけ）ので、
 * アプリを開いたときに、この先7日ぶんの「時間ごとの表示」をまとめて作って渡す。
 *
 * 時間帯で出す内容を変え、期限の近さで表情（色・アイコン・言い回し）を変える：
 * - 朝（5〜10時）：次にやることと、あと何日
 * - 昼（10〜17時）：今月の維持費
 * - 夕方（17〜21時）：届いたお知らせ。無ければ、走行距離の記録のお願い
 * - 夜（21〜5時）：明日の予定・次にやること
 * 期限を過ぎると赤、7日以内は橙…と、近づくほど言い方も強くなる。
 * 7日以上アプリを開かないと、「しばらく会えていません」に変わる。
 */
import { addDays, diffDays, formatDaysLeft, type IsoDate } from '@domain/dates.ts';
import type { ReminderKind, UpcomingItem } from '@domain/reminders.ts';
import { formatDistance, type DistanceUnit } from '@domain/units.ts';

export type WidgetSlot = 'morning' | 'day' | 'evening' | 'night';
export type WidgetMood = 'alarm' | 'worried' | 'nudge' | 'happy' | 'sleepy' | 'party' | 'lonely';

/** アプリで作って端末に覚えておく、1台ぶんの材料（作った日の時点の値） */
export interface WidgetVehicleSnapshot {
  id: string;
  name: string;
  unit: DistanceUnit;
  /** 作った日（日本時間） */
  asOf: IsoDate;
  /** 家族から共有されたクルマ（期限の登録は持ち主だけ） */
  shared: boolean;
  upcoming: Pick<UpcomingItem, 'kind' | 'label' | 'dueOn' | 'estimated' | 'deadlineKind'>[];
  /** オイル交換までの推定の残り（作った日の時点）と、1日に走る距離 */
  oil: { remainingKm: number | null; kmPerDay: number } | null;
  /** 今月（asOf の月）の維持費の合計と件数 */
  month: { key: string; totalYen: number; count: number };
  /** 届いたお知らせ（新しい順・3件まで） */
  notifications: { title: string; body: string; sentOn: IsoDate }[];
  /** 最後に走行距離を記録した日 */
  lastOdoOn: IsoDate | null;
  /** 納車日（無ければ購入日） */
  deliveredOn: IsoDate | null;
}

/** ウィジェットに渡す、1台ぶんの表示（文字はすべてここで作る） */
export interface WidgetVehicleView {
  name: string;
  mood: WidgetMood;
  /** SF Symbols の名前 */
  symbol: string;
  /** 背景のグラデーション（2色） */
  colors: [string, string];
  greeting: string;
  headline: string;
  detail: string;
  /** 大きく出す数字と、その説明 */
  focus: { value: string; caption: string; sensitive: boolean };
  /** ロック画面の丸いメーター（0〜1。1 は余裕がある） */
  gauge: { value: number; label: string; caption: string };
  /** ロック画面の1行 */
  inline: string;
  /** 中サイズに出す、この先の予定（3件まで） */
  upcoming: { label: string; when: string; alert: boolean }[];
  /** ウィジェットを押したときに開く画面 */
  url: string;
  /** ワンタップ入力のボタン */
  actions: { label: string; symbol: string; url: string }[];
}

export interface WidgetProps {
  /** 車両 ID → 表示 */
  v: Record<string, WidgetVehicleView>;
  /** アプリで選んでいるクルマ */
  d: string | null;
}

export const WIDGET_TIMELINE_DAYS = 7;
/** 1時間ごとに切り替える日数（その先は時間帯ごと。渡すデータを小さくするため） */
export const WIDGET_HOURLY_DAYS = 3;
/** 夕方の枠でお知らせを出す日数 */
export const NOTIFICATION_SHOW_DAYS = 3;
/** 走行距離の記録が、この日数より古いと記録をお願いする */
export const ODO_NUDGE_DAYS = 14;
export const ODO_WORRY_DAYS = 30;
const SOON_DAYS = 7;
const NUDGE_DAYS = 30;

/** 時間帯の始まり（日本時間の時） */
const SLOT_STARTS: { slot: WidgetSlot; hour: number }[] = [
  { slot: 'night', hour: 0 },
  { slot: 'morning', hour: 5 },
  { slot: 'day', hour: 10 },
  { slot: 'evening', hour: 17 },
  { slot: 'night', hour: 21 },
];

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function jstParts(at: Date): { date: IsoDate; hour: number } {
  const shifted = new Date(at.getTime() + JST_OFFSET_MS);
  return { date: shifted.toISOString().slice(0, 10), hour: shifted.getUTCHours() };
}

function jstInstant(date: IsoDate, hour: number): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour) - JST_OFFSET_MS);
}

export function slotAt(at: Date): WidgetSlot {
  const { hour } = jstParts(at);
  let slot: WidgetSlot = 'night';
  for (const s of SLOT_STARTS) if (hour >= s.hour) slot = s.slot;
  return slot;
}

/** now から days 日先までの切り替わりの時刻（now を含む）。最初の3日は1時間ごと、その先は時間帯ごと */
export function slotBoundaries(now: Date, days = WIDGET_TIMELINE_DAYS): Date[] {
  const result = [now];
  const { date } = jstParts(now);
  const end = now.getTime() + days * 86_400_000;
  const hourlyEnd = now.getTime() + WIDGET_HOURLY_DAYS * 86_400_000;
  for (let i = 0; i <= days; i++) {
    const day = addDays(date, i);
    for (let h = 0; h < 24; h++) {
      const t = jstInstant(day, h).getTime();
      if (t <= now.getTime() || t > end) continue;
      // 0時は日付が変わる（残り日数が減る）ので、時間帯の途中でも作り直す
      if (t <= hourlyEnd || SLOT_STARTS.some((s) => s.hour === h)) result.push(new Date(t));
    }
  }
  return result;
}

/** カード：next＝次にやること、cost＝今月の維持費、notice＝届いたお知らせ、odo＝距離の記録のお願い、night＝明日の予定 */
type WidgetCard = 'next' | 'cost' | 'notice' | 'odo' | 'night';

/** 時間帯ごとに、1時間ずつ順に出すカード（出せないカードは飛ばす）。夜は落ち着いた表示のまま替えない */
const SLOT_CARDS: Record<WidgetSlot, WidgetCard[]> = {
  morning: ['next', 'cost', 'odo', 'notice'],
  day: ['cost', 'next', 'notice', 'odo'],
  evening: ['notice', 'odo', 'next', 'cost'],
  night: ['night'],
};

function slotStart(hour: number): number {
  let start = 0;
  for (const s of SLOT_STARTS) if (hour >= s.hour) start = s.hour;
  return start;
}

const SHORT_LABELS: Record<ReminderKind, string> = {
  oil: 'オイル',
  filter: 'フィルター',
  consumable: '消耗品',
  shaken: '車検',
  inspection: '点検',
  insurance: '保険',
  car_tax: '税',
};

const MOOD_LOOK: Record<WidgetMood, { symbol: string; colors: [string, string] }> = {
  alarm: { symbol: 'exclamationmark.triangle.fill', colors: ['#D93A2B', '#A3231A'] },
  worried: { symbol: 'clock.badge.exclamationmark.fill', colors: ['#EE8A2E', '#C9601A'] },
  nudge: { symbol: 'bell.badge.fill', colors: ['#E0A800', '#B88400'] },
  happy: { symbol: 'car.fill', colors: ['#2E9E6A', '#1E7650'] },
  sleepy: { symbol: 'moon.stars.fill', colors: ['#3F4C9C', '#262F6B'] },
  party: { symbol: 'gift.fill', colors: ['#D65A9C', '#A83A76'] },
  lonely: { symbol: 'car.side', colors: ['#6B7280', '#4B5160'] },
};

const GREETINGS: Record<WidgetSlot, string> = {
  morning: 'おはようございます',
  day: 'こんにちは',
  evening: 'おつかれさまです',
  night: 'こんばんは',
};

function yen(n: number): string {
  return `¥${Math.round(n).toLocaleString('ja-JP')}`;
}

function withVehicle(path: string, vehicleId: string): string {
  return `ijilog://${path}${path.includes('?') ? '&' : '?'}vehicle=${encodeURIComponent(vehicleId)}`;
}

/** 日によって言い回しを変える（毎日同じ文だと見なくなるため） */
function pick(lines: string[], date: IsoDate, hour: number): string {
  const n = Number(date.replaceAll('-', '')) + hour;
  return lines[n % lines.length];
}

interface Item {
  kind: ReminderKind;
  label: string;
  days: number;
  estimated: boolean;
  deadline: boolean;
}

function itemPath(item: Item, shared: boolean): string {
  if (item.deadline) return shared ? '' : 'settings/deadlines';
  if (item.kind === 'oil' || item.kind === 'filter') return 'records/new?kind=oil_change';
  if (item.kind === 'consumable') return 'consumables';
  return '';
}

function anniversaryYears(deliveredOn: IsoDate | null, date: IsoDate): number | null {
  if (!deliveredOn) return null;
  const years = Number(date.slice(0, 4)) - Number(deliveredOn.slice(0, 4));
  const md = deliveredOn.slice(5);
  const leapFix = md === '02-29' && new Date(Date.UTC(Number(date.slice(0, 4)), 1, 29)).getUTCMonth() !== 1 ? '02-28' : md;
  return years >= 1 && date.slice(5) === leapFix ? years : null;
}

export function vehicleView(s: WidgetVehicleSnapshot, at: Date): WidgetVehicleView {
  const { date: today, hour } = jstParts(at);
  const slot = slotAt(at);
  const elapsed = Math.max(0, diffDays(s.asOf, today));
  const items: Item[] = s.upcoming
    .map((u) => ({
      kind: u.kind,
      label: u.label.replace(/の目安$/, ''),
      days: diffDays(today, u.dueOn),
      estimated: u.estimated,
      deadline: !!u.deadlineKind,
    }))
    .sort((a, b) => a.days - b.days);
  const top = items[0] ?? null;
  const oilKm = s.oil?.remainingKm != null ? Math.round(s.oil.remainingKm - s.oil.kmPerDay * elapsed) : null;
  const monthKey = today.slice(0, 7);
  const month = s.month.key === monthKey ? s.month : { key: monthKey, totalYen: 0, count: 0 };
  const notice = s.notifications.find((n) => diffDays(n.sentOn, today) <= NOTIFICATION_SHOW_DAYS && diffDays(n.sentOn, today) >= 0) ?? null;
  const odoDays = s.lastOdoOn ? diffDays(s.lastOdoOn, today) : null;
  const years = anniversaryYears(s.deliveredOn, today);

  const when = (i: Item) => (i.days < 0 ? `${-i.days}日超過` : formatDaysLeft(i.days));
  const topPhrase = (i: Item) =>
    i.days < 0
      ? `${i.label}を${-i.days}日過ぎています`
      : i.days === 0
        ? `今日は${i.label}の日です`
        : `${i.label}まで${formatDaysLeft(i.days)}${i.estimated ? '（推定）' : ''}`;

  let mood: WidgetMood;
  if (elapsed >= WIDGET_TIMELINE_DAYS) mood = 'lonely';
  else if (years != null) mood = 'party';
  else if (top && top.days < 0) mood = 'alarm';
  else if (top && top.days <= SOON_DAYS) mood = 'worried';
  else if ((top && top.days <= NUDGE_DAYS) || (odoDays != null && odoDays >= ODO_WORRY_DAYS)) mood = 'nudge';
  else mood = slot === 'night' ? 'sleepy' : 'happy';

  let headline = '';
  let detail = '';
  let path = '';
  let focus: WidgetVehicleView['focus'] = top
    ? { value: when(top), caption: top.label, sensitive: false }
    : { value: '予定なし', caption: '90日以内の期限', sensitive: false };

  // 1時間ごとに出すカードを替える。時間帯の始まりは、その時間帯の主役のカード
  const odoStale = odoDays == null || odoDays >= ODO_NUDGE_DAYS;
  const available: Record<WidgetCard, boolean> = { next: true, cost: true, notice: !!notice, odo: odoStale, night: true };
  const cards = SLOT_CARDS[slot].filter((c) => available[c]);
  const card = cards[(hour - slotStart(hour)) % cards.length];

  if (mood === 'lonely') {
    headline = 'しばらく会えていません';
    detail = `アプリを開くと、${s.name}の最新の予定に直します`;
  } else if (mood === 'party') {
    headline = `納車${years}周年です`;
    detail = `${s.name}が来てから${years}年。これからも安全運転で`;
  } else if (mood === 'alarm' && top) {
    // 過ぎた期限は、どの時間でも先頭に出し続ける（言い回しは1時間ごとに替える）
    headline = topPhrase(top);
    detail = top.deadline
      ? pick(['更新したら、新しい日付を登録してください', 'このままでは公道を走れないことがあります', 'まだ更新の登録がありません。待っています'], today, hour)
      : pick(['交換したら記録してください。次の目安を出し直します', 'そろそろ整備工場へ。記録も忘れずに'], today, hour);
    path = itemPath(top, s.shared);
  } else if (card === 'cost') {
    headline = month.count > 0 ? `今月の維持費は${yen(month.totalYen)}` : '今月の支出はまだありません';
    detail = month.count > 0 ? `${month.count}件の記録の合計です` : '給油やレシートを記録すると、ここに合計が出ます';
    focus = { value: yen(month.totalYen), caption: '今月の維持費', sensitive: true };
    path = 'costs';
  } else if (card === 'notice' && notice) {
    headline = notice.title.replace(new RegExp(`^${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}：`), '');
    detail = notice.body;
    path = 'notifications';
  } else if (card === 'odo') {
    headline = odoDays == null ? 'メーターの距離を教えてください' : `距離の記録から${odoDays}日たちました`;
    detail = 'いまの数字を入れると、オイル交換の目安が正確になります';
    focus = { value: odoDays == null ? '未記録' : `${odoDays}日`, caption: '前回の距離の記録から', sensitive: false };
    path = 'records/new?kind=odometer';
  } else if (card === 'night') {
    const tomorrow = items.find((i) => i.days === 1);
    headline = tomorrow ? `明日は${tomorrow.label}の日です` : top ? `次は${top.label}（${when(top)}）` : 'おやすみなさい';
    detail = tomorrow ? '準備はできていますか？' : '今日もおつかれさまでした';
    if (tomorrow) path = itemPath(tomorrow, s.shared);
  } else {
    headline = top ? topPhrase(top) : '今日も安全運転で';
    detail =
      oilKm != null
        ? oilKm > 0
          ? `オイル交換まで推定であと${formatDistance(oilKm, s.unit)}`
          : `オイル交換の目安を推定で${formatDistance(-oilKm, s.unit)}超えています`
        : top?.estimated
          ? '走るペースからの推定です'
          : '期限が近づくと、ここでお知らせします';
    if (top && top.days <= NUDGE_DAYS) path = itemPath(top, s.shared);
  }

  const gauge = top
    ? { value: Math.max(0, Math.min(1, top.days / NUDGE_DAYS)), label: top.days < 0 ? '!' : String(top.days), caption: SHORT_LABELS[top.kind] }
    : { value: 1, label: 'OK', caption: '予定なし' };
  const inline = top ? `${SHORT_LABELS[top.kind]} ${when(top)}` : `${s.name} 予定なし`;

  return {
    name: s.name,
    mood,
    ...MOOD_LOOK[mood],
    greeting: GREETINGS[slot],
    headline,
    detail,
    focus,
    gauge,
    inline,
    upcoming: items.slice(0, 3).map((i) => ({ label: i.label, when: when(i), alert: i.days <= SOON_DAYS })),
    url: withVehicle(path, s.id),
    actions: [
      { label: '給油', symbol: 'fuelpump.fill', url: withVehicle('records/new?kind=fuel', s.id) },
      { label: '距離', symbol: 'gauge.with.dots.needle.67percent', url: withVehicle('records/new?kind=odometer', s.id) },
      { label: 'レシート', symbol: 'camera.fill', url: withVehicle('records/receipts?camera=1', s.id) },
      { label: '駐車', symbol: 'parkingsign.circle.fill', url: 'ijilog://parking' },
    ],
  };
}

/** この先7日ぶんの、時間ごとの表示 */
export function buildWidgetTimeline(
  snapshots: WidgetVehicleSnapshot[],
  selectedId: string | null,
  now: Date,
): { date: Date; props: WidgetProps }[] {
  const d = selectedId && snapshots.some((s) => s.id === selectedId) ? selectedId : (snapshots[0]?.id ?? null);
  const times = slotBoundaries(now);
  // 最後の切り替わりのあとも開かれなければ「しばらく会えていません」にする
  const last = jstInstant(addDays(jstParts(now).date, WIDGET_TIMELINE_DAYS), 5);
  if (last.getTime() > times[times.length - 1].getTime()) times.push(last);
  return times.map((date) => ({
    date,
    props: { v: Object.fromEntries(snapshots.map((s) => [s.id, vehicleView(s, date)])), d },
  }));
}
