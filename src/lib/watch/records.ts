/**
 * Apple Watch とのやりとりの中身（React Native に依存しない。試験から読む）。
 * - Apple Watch → iPhone：Apple Watch で入れた記録（WatchRecord）。iPhone が受け取り、ふつうの記録と同じ関数で保存する
 * - iPhone → Apple Watch：クルマの一覧と、メーターの見込み（WatchContext）
 * 形を変えたら、Apple Watch 側（targets/watch/Models.swift）も合わせて直す
 */
import { findPossibleDuplicates } from '@domain/duplicates.ts';
import type { FuelType } from '@domain/fuel.ts';
import { checkOdoEntry } from '@domain/odo.ts';
import { dailyPace } from '@domain/pace.ts';
import { fromKm, KM_PER_MILE, toKm, type DistanceUnit } from '@domain/units.ts';
import { toMeterReplacements } from '@shared/db-mapping.ts';
import { estimateMeterKm } from '../../components/record-form/values';
import type { ExpenseInput, OilChangeInput, VehicleBundle, VehicleRow } from '../data';
import { expensesForMatch } from '../data/rows';

/** Apple Watch で記録できる項目 */
export type WatchRecordKind = 'fuel' | 'odometer' | 'oil_change';

/** Apple Watch で入れた記録。距離はクルマの単位（km / mile）のまま届く */
export interface WatchRecord {
  id: string;
  kind: WatchRecordKind;
  vehicleId: string;
  date: string;
  odo: number | null;
  amountYen: number | null;
  liters: number | null;
  fullTank: boolean;
}

const KINDS: readonly WatchRecordKind[] = ['fuel', 'odometer', 'oil_change'];
const MAX_ODO = 9_999_999;
const MAX_YEN = 9_999_999;

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** 届いた記録を確かめる。足りない・おかしい値があれば null（保存しない） */
export function parseWatchRecord(raw: Record<string, unknown>): WatchRecord | null {
  const { id, kind, vehicleId, date } = raw;
  if (typeof id !== 'string' || id === '' || typeof vehicleId !== 'string' || vehicleId === '') return null;
  if (typeof kind !== 'string' || !KINDS.includes(kind as WatchRecordKind)) return null;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const odo = num(raw.odo);
  const amountYen = num(raw.amountYen);
  const liters = num(raw.liters);
  if (odo != null && (odo < 0 || odo > MAX_ODO || !Number.isInteger(odo))) return null;
  if (amountYen != null && (amountYen <= 0 || amountYen > MAX_YEN || !Number.isInteger(amountYen))) return null;
  if (liters != null && (liters <= 0 || liters >= 1000)) return null;
  const record: WatchRecord = {
    id,
    kind: kind as WatchRecordKind,
    vehicleId,
    date,
    odo,
    amountYen,
    liters: liters != null ? Math.round(liters * 100) / 100 : null,
    fullTank: raw.fullTank !== false,
  };
  // 走行距離だけ・オイル交換は走行距離が、給油は金額が要る
  if ((record.kind === 'odometer' || record.kind === 'oil_change') && record.odo == null) return null;
  if (record.kind === 'fuel' && record.amountYen == null) return null;
  return record;
}

/** 保存する内容。ふつうの記録の画面（RecordForm）と同じ関数に渡す */
export type WatchSave =
  | { type: 'oil'; input: OilChangeInput }
  | { type: 'odometer'; input: { vehicleId: string; date: string; odoKm: number } }
  | { type: 'expense'; input: ExpenseInput };

/** 油種は前回の給油と同じもの（記録の画面の初期値と同じ） */
function lastFuelType(bundle: VehicleBundle): FuelType {
  return bundle.expenses.find((e) => e.category === 'fuel' && e.fuel_type)?.fuel_type ?? 'regular';
}

/**
 * Apple Watch の記録を、保存する内容に直す。
 * 支払いは「その場で払った（税込）」として保存する（かけ払いにする人は、iPhone で直す。要確認一覧）
 */
export function toWatchSave(record: WatchRecord, bundle: VehicleBundle): WatchSave {
  const unit = vehicleDistanceUnit(bundle.vehicle);
  const vehicleId = bundle.vehicle.id;
  const odoKm = record.odo != null ? toKm(record.odo, unit) : null;
  const payment = { onAccount: false, enteredAmountYen: null, exemptYen: null };
  switch (record.kind) {
    case 'odometer':
      return { type: 'odometer', input: { vehicleId, date: record.date, odoKm: odoKm! } };
    case 'oil_change':
      return {
        type: 'oil',
        input: { vehicleId, date: record.date, odoKm: odoKm!, oilChanged: true, filterChanged: false, amountYen: record.amountYen, payment },
      };
    case 'fuel':
      return {
        type: 'expense',
        input: {
          vehicleId,
          category: 'fuel',
          date: record.date,
          amountYen: record.amountYen!,
          odoKm,
          note: null,
          fuel: { liters: record.liters, unitPrice: null, priceBasis: null, fuelType: lastFuelType(bundle), fullTank: record.fullTank },
          payment,
        },
      };
  }
}

/**
 * 保存する前に、記録の画面と同じ確かめ（走行距離が前後の記録と合うか・同じ支出が登録済みでないか）をする。
 * Apple Watch では聞き返せないので、止めずに保存し、あとで iPhone で確かめてもらう
 */
export function watchRecordWarnings(record: WatchRecord, bundle: VehicleBundle): string[] {
  const unit = vehicleDistanceUnit(bundle.vehicle);
  const warnings: string[] = [];
  if (record.odo != null) {
    const others = bundle.points.map((p) => ({ date: p.date, odoKm: p.odo_km }));
    const odo = checkOdoEntry({ date: record.date, odoKm: toKm(record.odo, unit) }, others, toMeterReplacements(bundle.meterReplacements), unit);
    warnings.push(...odo.map((w) => w.message));
  }
  if (record.kind === 'fuel' && record.amountYen != null) {
    const matches = findPossibleDuplicates(
      { date: record.date, category: 'fuel', amountYen: record.amountYen, fuelLiters: record.liters },
      expensesForMatch(bundle.expenses),
    );
    warnings.push(...matches.slice(0, 1).map((m) => `同じ支出が登録済みかもしれません（${m.message}）`));
  }
  return warnings;
}

/** 記録の画面で開くための ID（`/records/[id]`） */
export function watchRecordRef(save: WatchSave, id: string): string {
  return `${save.type}:${id}`;
}

// ---------------------------------------------------------------------------
// iPhone → Apple Watch
// ---------------------------------------------------------------------------

/** Apple Watch に渡すクルマ。メーターの見込みは「その日のメーターの値＋1日あたりの距離」で渡し、Apple Watch で今日の分を出す */
export interface WatchVehicle {
  id: string;
  name: string;
  unit: DistanceUnit;
  /** メーターの見込み（クルマの単位）。記録が無ければ null */
  meter: { value: number; asOf: string; perDay: number } | null;
}

export interface WatchContext {
  /** 形の版。変えたら Apple Watch 側も直す */
  v: 1;
  signedIn: boolean;
  vehicles: WatchVehicle[];
  /** iPhone で選んでいるクルマ */
  selectedId: string | null;
}

function vehicleDistanceUnit(v: Pick<VehicleRow, 'distance_unit'>): DistanceUnit {
  return v.distance_unit === 'mile' ? 'mile' : 'km';
}

/** 読み込んだ1台の記録から、Apple Watch に渡すメーターの見込みを作る */
export function watchMeter(bundle: VehicleBundle): WatchVehicle['meter'] {
  const km = estimateMeterKm(bundle, 'odometer', bundle.today);
  if (km == null) return null;
  const unit = vehicleDistanceUnit(bundle.vehicle);
  const perDayKm = dailyPace(bundle.state.readings, bundle.vehicle.annual_km_estimate).kmPerDay;
  return { value: fromKm(km, unit), asOf: bundle.today, perDay: Math.round((unit === 'mile' ? perDayKm / KM_PER_MILE : perDayKm) * 10) / 10 };
}

/**
 * Apple Watch に渡す内容。メーターの見込みは、読み込んだことのあるクルマの分だけ（ほかは前に覚えたもの）
 */
export function buildWatchContext(
  vehicles: Pick<VehicleRow, 'id' | 'name' | 'distance_unit'>[],
  meters: Record<string, WatchVehicle['meter']>,
  selectedId: string | null,
): WatchContext {
  return {
    v: 1,
    signedIn: true,
    vehicles: vehicles.map((v) => ({ id: v.id, name: v.name, unit: vehicleDistanceUnit(v), meter: meters[v.id] ?? null })),
    selectedId: selectedId && vehicles.some((v) => v.id === selectedId) ? selectedId : (vehicles[0]?.id ?? null),
  };
}

export const SIGNED_OUT_CONTEXT: WatchContext = { v: 1, signedIn: false, vehicles: [], selectedId: null };
