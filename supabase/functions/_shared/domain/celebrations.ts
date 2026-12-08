/**
 * お祝い・記念日（開発構想 2章・7章）。誕生日・納車記念日・走行距離の節目を見つける。
 * アプリ（ホームの花束のカード）と通知の定期実行（notify-dispatch）の両方で使う。外部のパッケージに依存しない。
 */
import { addDays, type IsoDate } from './dates.ts';
import type { OdoReading } from './odo.ts';
import { distanceUnitLabel, fromKm, type DistanceUnit } from './units.ts';

export type CelebrationKind = 'birthday' | 'delivery_anniversary' | 'mileage';

export interface Celebration {
  kind: CelebrationKind;
  /** 通知を二重に送らないための鍵（notification_log.key） */
  key: string;
  title: string;
  body: string;
}

/**
 * 【要確認】走行距離の節目（仮の値。社内資料/要確認一覧.md 144）。メーターの単位（km・mile）で 10,000 ごと。
 * 節目を越えた記録から、この日数のあいだホームに出す
 */
export const MILEAGE_STEP = 10_000;
export const MILEAGE_SHOW_DAYS = 7;

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** その年の記念日。2月29日は、うるう年でなければ2月28日に祝う */
function anniversaryIn(year: number, monthDay: string): IsoDate {
  const md = monthDay === '02-29' && !isLeap(year) ? '02-28' : monthDay;
  return `${year}-${md}`;
}

export function isValidMonthDay(md: string): boolean {
  const m = /^(\d{2})-(\d{2})$/.exec(md);
  if (!m) return false;
  const month = Number(m[1]);
  const day = Number(m[2]);
  const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}

/** 誕生日（利用者ごと。年は持たない） */
export function birthdayCelebration(birthdayMd: string | null, today: IsoDate): Celebration | null {
  if (!birthdayMd || !isValidMonthDay(birthdayMd)) return null;
  const year = Number(today.slice(0, 4));
  if (anniversaryIn(year, birthdayMd) !== today) return null;
  return {
    kind: 'birthday',
    key: `celebration:birthday:${year}`,
    title: 'お誕生日おめでとうございます',
    body: '素敵な1年になりますように。今年も安全運転で、愛車との時間を楽しんでください。',
  };
}

export interface VehicleCelebrationInput {
  vehicleName: string;
  today: IsoDate;
  /** 納車日（無ければ購入日） */
  deliveredOn: IsoDate | null;
  /** normalizeReadings 済みの ODO の記録（実走行距離） */
  readings: OdoReading[];
  unit: DistanceUnit;
}

/** 納車記念日（1年目から）と、走行距離の節目 */
export function vehicleCelebrations(input: VehicleCelebrationInput): Celebration[] {
  const { today, vehicleName } = input;
  const result: Celebration[] = [];
  if (input.deliveredOn) {
    const year = Number(today.slice(0, 4));
    const years = year - Number(input.deliveredOn.slice(0, 4));
    if (years >= 1 && anniversaryIn(year, input.deliveredOn.slice(5)) === today) {
      result.push({
        kind: 'delivery_anniversary',
        key: `celebration:delivery:${year}`,
        title: `${vehicleName}の納車${years}周年です`,
        body: `${vehicleName}が来てから${years}年になりました。いつもの点検で、これからも元気に走れるようにしてあげてください。`,
      });
    }
  }
  const milestone = latestMileageMilestone(input.readings, input.unit, today);
  if (milestone) {
    const distance = `${milestone.value.toLocaleString('ja-JP')}${distanceUnitLabel(input.unit)}`;
    result.push({
      kind: 'mileage',
      key: `celebration:mileage:${input.unit}:${milestone.value}`,
      title: `${vehicleName}の走行距離が${distance}に届きました`,
      body: `${distance}おめでとうございます。ここまでの安全運転、おつかれさまでした。`,
    });
  }
  return result;
}

/**
 * 直近 MILEAGE_SHOW_DAYS 日の記録で越えた、いちばん大きい節目。
 * 前の記録が無い（最初の記録）ときは、登録の前から走っていた距離なので祝わない
 */
export function latestMileageMilestone(
  readings: OdoReading[],
  unit: DistanceUnit,
  today: IsoDate,
): { value: number; date: IsoDate } | null {
  const sorted = [...readings].filter((r) => r.date <= today).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.odoKm - b.odoKm));
  const since = addDays(today, -(MILEAGE_SHOW_DAYS - 1));
  for (let i = sorted.length - 1; i >= 1; i--) {
    const cur = sorted[i];
    if (cur.date < since) break;
    const prev = sorted[i - 1];
    const a = Math.floor(fromKm(prev.odoKm, unit) / MILEAGE_STEP);
    const b = Math.floor(fromKm(cur.odoKm, unit) / MILEAGE_STEP);
    if (b > a && b >= 1) {
      return { value: b * MILEAGE_STEP, date: cur.date };
    }
  }
  return null;
}

/** ホームに出すお祝い（今日のもの）。通知を切っていても、ホームには出す */
export function todaysCelebrations(birthdayMd: string | null, vehicle: VehicleCelebrationInput): Celebration[] {
  const birthday = birthdayCelebration(birthdayMd, vehicle.today);
  return [...(birthday ? [birthday] : []), ...vehicleCelebrations(vehicle)];
}

