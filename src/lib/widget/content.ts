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

/** 1枚のカード（見出し・説明・大きな数字・押したときに開く画面） */
export interface WidgetCardView {
  headline: string;
  detail: string;
  /** 大きく出す数字と、その説明。sensitive は画面ロック中に隠す */
  focus: { value: string; caption: string; sensitive: boolean };
  url: string;
}

export interface WidgetLook {
  mood: WidgetMood;
  /** SF Symbols の名前 */
  symbol: string;
  /** 背景のグラデーション（2色） */
  colors: [string, string];
}

/** ウィジェットに渡す、1台ぶんの表示（文字はすべてここで作る） */
export interface WidgetVehicleView {
  name: string;
  greeting: string;
  /** 「おまかせ」の中・大サイズ：1時間ごとに替わるカードと、時間帯で変わる表情 */
  auto: WidgetCardView & WidgetLook;
  /** 小サイズ・ロック画面・内容を選んだウィジェット：時間では替わらない表情（夜も同じ色） */
  look: WidgetLook;
  next: WidgetCardView;
  cost: WidgetCardView;
  /** 届いたお知らせ（3日以内）。無ければ null */
  notice: WidgetCardView | null;
  /** ロック画面の丸いメーター（0〜1。1 は余裕がある） */
  gauge: { value: number; label: string; caption: string };
  /** ロック画面の1行 */
  inline: string;
  /** この先の予定（5件まで） */
  upcoming: { label: string; when: string; alert: boolean }[];
  /** ワンタップ入力のボタン */
  actions: { label: string; symbol: string; url: string }[];
}

export interface WidgetProps {
  /** 車両 ID → 表示 */
  v: Record<string, WidgetVehicleView>;
  /** アプリで選んでいるクルマ（無ければ省く。null はウィジェットに渡せないため） */
  d?: string;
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

  let calm: WidgetMood;
  if (elapsed >= WIDGET_TIMELINE_DAYS) calm = 'lonely';
  else if (years != null) calm = 'party';
  else if (top && top.days < 0) calm = 'alarm';
  else if (top && top.days <= SOON_DAYS) calm = 'worried';
  else if ((top && top.days <= NUDGE_DAYS) || (odoDays != null && odoDays >= ODO_WORRY_DAYS)) calm = 'nudge';
  else calm = 'happy';
  const mood: WidgetMood = calm === 'happy' && slot === 'night' ? 'sleepy' : calm;
  const url = (path: string) => withVehicle(path, s.id);
  const topFocus: WidgetCardView['focus'] = top
    ? { value: when(top), caption: top.label, sensitive: false }
    : { value: '予定なし', caption: '90日以内の期限', sensitive: false };

  const alarmDetail = (variant: number) =>
    top?.deadline
      ? pick(['更新したら、新しい日付を登録してください', 'このままでは公道を走れないことがあります', 'まだ更新の登録がありません。待っています'], today, variant)
      : pick(['交換したら記録してください。次の目安を出し直します', 'そろそろ整備工場へ。記録も忘れずに'], today, variant);

  const special = (variant: number): WidgetCardView | null => {
    if (calm === 'lonely') return { headline: 'しばらく会えていません', detail: `アプリを開くと、${s.name}の最新の予定に直します`, focus: topFocus, url: url('') };
    if (calm === 'party') return { headline: `納車${years}周年です`, detail: `${s.name}が来てから${years}年。これからも安全運転で`, focus: topFocus, url: url('') };
    // 過ぎた期限は、どのカードよりも先に出し続ける
    if (calm === 'alarm' && top) return { headline: topPhrase(top), detail: alarmDetail(variant), focus: topFocus, url: url(itemPath(top, s.shared)) };
    return null;
  };

  const next: WidgetCardView = special(0) ?? {
    headline: top ? topPhrase(top) : '今日も安全運転で',
    detail:
      oilKm != null
        ? oilKm > 0
          ? `オイル交換まで推定であと${formatDistance(oilKm, s.unit)}`
          : `オイル交換の目安を推定で${formatDistance(-oilKm, s.unit)}超えています`
        : top?.estimated
          ? '走るペースからの推定です'
          : '期限が近づくと、ここでお知らせします',
    focus: topFocus,
    url: url(top && top.days <= NUDGE_DAYS ? itemPath(top, s.shared) : ''),
  };
  const cost: WidgetCardView = {
    headline: month.count > 0 ? `今月の維持費は${yen(month.totalYen)}` : '今月の支出はまだありません',
    detail: month.count > 0 ? `${month.count}件の記録の合計です` : '給油やレシートを記録すると、ここに合計が出ます',
    focus: { value: yen(month.totalYen), caption: '今月の維持費', sensitive: true },
    url: url('costs'),
  };
  const noticeCard: WidgetCardView | null = notice
    ? {
        headline: notice.title.replace(new RegExp(`^${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}：`), ''),
        detail: notice.body,
        focus: topFocus,
        url: url('notifications'),
      }
    : null;
  const odoCard: WidgetCardView = {
    headline: odoDays == null ? 'メーターの距離を教えてください' : `距離の記録から${odoDays}日たちました`,
    detail: 'いまの数字を入れると、オイル交換の目安が正確になります',
    focus: { value: odoDays == null ? '未記録' : `${odoDays}日`, caption: '前回の距離の記録から', sensitive: false },
    url: url('records/new?kind=odometer'),
  };
  const tomorrow = items.find((i) => i.days === 1);
  const nightCard: WidgetCardView = {
    headline: tomorrow ? `明日は${tomorrow.label}の日です` : top ? `次は${top.label}（${when(top)}）` : 'おやすみなさい',
    detail: tomorrow ? '準備はできていますか？' : '今日もおつかれさまでした',
    focus: topFocus,
    url: url(tomorrow ? itemPath(tomorrow, s.shared) : ''),
  };

  // 1時間ごとに出すカードを替える。時間帯の始まりは、その時間帯の主役のカード
  const odoStale = odoDays == null || odoDays >= ODO_NUDGE_DAYS;
  const byCard: Record<WidgetCard, WidgetCardView | null> = { next, cost, notice: noticeCard, odo: odoStale ? odoCard : null, night: nightCard };
  const cards = SLOT_CARDS[slot].filter((c) => byCard[c] != null);
  const card = cards[(hour - slotStart(hour)) % cards.length];
  const auto = special(hour) ?? byCard[card]!;

  const gauge = top
    ? { value: Math.max(0, Math.min(1, top.days / NUDGE_DAYS)), label: top.days < 0 ? '!' : String(top.days), caption: SHORT_LABELS[top.kind] }
    : { value: 1, label: 'OK', caption: '予定なし' };
  const inline = top ? `${SHORT_LABELS[top.kind]} ${when(top)}` : `${s.name} 予定なし`;

  return {
    name: s.name,
    greeting: GREETINGS[slot],
    auto: { ...auto, mood, ...MOOD_LOOK[mood] },
    look: { mood: calm, ...MOOD_LOOK[calm] },
    next,
    cost,
    notice: noticeCard,
    gauge,
    inline,
    upcoming: items.slice(0, 5).map((i) => ({ label: i.label, when: when(i), alert: i.days <= SOON_DAYS })),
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
    props: withoutNulls({ v: Object.fromEntries(snapshots.map((s) => [s.id, vehicleView(s, date)])), ...(d ? { d } : {}) }),
  }));
}

/**
 * null を取り除く。iPhone のウィジェットの材料は端末の設定の保存領域（UserDefaults）に入れるが、
 * そこには null を入れられず、入れるとアプリが落ちる。
 * （2026-12-09 にビルド 29 が起動直後に落ちたときにこれを疑って足したが、原因は expo-print の版だった。docs/error-codes.md）
 * 配列の中の null も取り除く
 */
export function withoutNulls<T>(value: T): T {
  if (Array.isArray(value)) return value.filter((x) => x != null).map((x) => withoutNulls(x)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, x]) => x != null)
        .map(([k, x]) => [k, withoutNulls(x)]),
    ) as T;
  }
  return value;
}
