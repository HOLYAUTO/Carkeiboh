/**
 * DB の行（snake_case）を domain の VehicleData に詰め替える。アプリとサーバーで共有する。
 */
import {
  isConsumableItem,
  type ConsumableAction,
  type ConsumableItem,
  type ConsumableRecordLike,
  type ConsumableSetting,
  type Drivetrain,
  type IntervalSource,
  type Transmission,
} from './domain/consumables.ts';
import type { MeterReplacement } from './domain/odo.ts';
import type { VehicleData } from './domain/vehicle.ts';
import type { DeadlineKind, ReminderKind } from './domain/reminders.ts';
import { isDistanceUnit, type DistanceUnit } from './domain/units.ts';
import type { Powertrain, VehicleClass, VehicleTaxSpec } from './domain/vehicle-tax.ts';
import type { BusinessClass, VehicleUsage } from './domain/vehicle-certificate.ts';

export interface VehicleRow {
  id: string;
  user_id: string;
  name: string;
  plate_number: string | null;
  annual_km_estimate: number;
  oil_interval_km: number | null;
  oil_interval_months: number | null;
  filter_interval_km: number | null;
  filter_interval_months: number | null;
  notify_oil: boolean;
  notify_filter: boolean;
  notify_shaken: boolean;
  notify_inspection: boolean;
  notify_insurance: boolean;
  notify_car_tax: boolean;
  /** 消耗品の通知（品目ごとのオン・オフは consumable_settings） */
  notify_consumables?: boolean;
  /** 愛車の写真（Storage の vehicle-photos の中のパス）。未設定は null */
  photo_path: string | null;
  photo_updated_at: string | null;
  /** メーターの単位。DB の距離はすべて km で持ち、画面と通知の文だけこの単位にする */
  distance_unit: DistanceUnit;
  /** 仕事で使う割合（%、確定申告のまとめに使う）。未設定は null */
  business_use_percent?: number | null;
  /** 自動車税・重量税の計算に使う車検証の項目（任意） */
  vehicle_class?: VehicleClass | null;
  displacement_cc?: number | null;
  first_registered_on?: string | null;
  powertrain?: Powertrain | null;
  vehicle_weight_kg?: number | null;
  /** 車検証の用途・自家用/事業用・乗車定員・最大積載量・車両総重量（任意） */
  usage?: VehicleUsage | null;
  business_class?: BusinessClass | null;
  seating_capacity?: number | null;
  max_load_kg?: number | null;
  gross_weight_kg?: number | null;
  /** 使用用途・取得/契約形態・減価償却のメモ（任意） */
  use_purpose?: UsePurpose | null;
  acquisition_type?: AcquisitionType | null;
  depreciation_note?: string | null;
  /** 変速機・駆動方式（消耗品の品目の切り替えに使う） */
  transmission?: Transmission | null;
  drivetrain?: Drivetrain | null;
  /** 指定空気圧（kPa） */
  tire_pressure_front_kpa?: number | null;
  tire_pressure_rear_kpa?: number | null;
  /** オイルの規格・粘度・量（利用者が確かめて入れた値。Postgres の numeric は文字列で届く） */
  oil_spec?: string | null;
  oil_viscosity?: string | null;
  oil_capacity_l?: string | number | null;
  /** オイル・フィルターの周期の出どころ（maker = メーカー指定、user = ご自身の設定、null = 未確認） */
  oil_interval_source?: IntervalSource | null;
  filter_interval_source?: IntervalSource | null;
  /** 購入と売却（トータルコスト） */
  purchased_on?: string | null;
  /** 手放したか（active：使っている、transferred：乗り換え・売却、scrapped：廃車）と、手放した日 */
  status?: 'active' | 'transferred' | 'scrapped';
  released_on?: string | null;
  /** 納車日（納車記念日に使う。未入力なら購入日） */
  delivered_on?: string | null;
  purchase_price_yen?: number | null;
  sold_on?: string | null;
  sale_price_yen?: number | null;
}

export const USE_PURPOSES = ['private', 'delivery', 'taxi', 'business', 'other'] as const;
export type UsePurpose = (typeof USE_PURPOSES)[number];
export const USE_PURPOSE_LABELS: Record<UsePurpose, string> = {
  private: '自家用',
  delivery: '個人配送・軽貨物',
  taxi: '個人タクシー',
  business: '業務用・営業用',
  other: 'その他',
};

export const ACQUISITION_TYPES = ['cash', 'loan', 'residual_loan', 'lease', 'residual_lease', 'other'] as const;
export type AcquisitionType = (typeof ACQUISITION_TYPES)[number];
export const ACQUISITION_TYPE_LABELS: Record<AcquisitionType, string> = {
  cash: '現金一括',
  loan: 'ローン',
  residual_loan: '残価設定型ローン',
  lease: 'リース',
  residual_lease: '残価設定型リース',
  other: 'その他・不明',
};

export interface ConsumableRecordRow {
  id: string;
  vehicle_id: string;
  item: ConsumableItem;
  performed_on: string;
  odo_km: number | null;
  action: ConsumableAction;
  measured_front_kpa: number | null;
  measured_rear_kpa: number | null;
  note: string | null;
  created_at: string;
}

export interface ConsumableSettingRow {
  vehicle_id: string;
  item: ConsumableItem;
  interval_km: number | null;
  interval_months: number | null;
  interval_source: IntervalSource;
  notify: boolean;
  reserved_on: string | null;
}

export function toConsumableRecords(rows: ConsumableRecordRow[]): ConsumableRecordLike[] {
  return rows
    .filter((r) => isConsumableItem(r.item))
    .map((r) => ({ id: r.id, item: r.item, date: r.performed_on, odoKm: r.odo_km, action: r.action === 'checked' ? 'checked' : 'replaced' }));
}

export function toConsumableSettings(rows: ConsumableSettingRow[]): ConsumableSetting[] {
  return rows
    .filter((r) => isConsumableItem(r.item))
    .map((r) => ({
      item: r.item,
      interval: { km: r.interval_km, months: r.interval_months },
      source: r.interval_source === 'maker' ? 'maker' : 'user',
      notify: r.notify,
      reservedOn: r.reserved_on,
    }));
}

/** 車両の行を、自動車税・重量税の計算の形にする */
export function vehicleTaxSpec(v: VehicleRow): VehicleTaxSpec {
  return {
    vehicleClass: v.vehicle_class ?? null,
    displacementCc: v.displacement_cc ?? null,
    firstRegisteredOn: v.first_registered_on ?? null,
    powertrain: v.powertrain ?? null,
    vehicleWeightKg: v.vehicle_weight_kg ?? null,
    usage: v.usage ?? null,
    businessClass: v.business_class ?? null,
    seatingCapacity: v.seating_capacity ?? null,
    maxLoadKg: v.max_load_kg ?? null,
    grossWeightKg: v.gross_weight_kg ?? null,
  };
}

export interface OilChangeRow {
  id: string;
  vehicle_id: string;
  performed_on: string;
  odo_km: number;
  oil_changed: boolean;
  filter_changed: boolean;
  source: 'manual' | 'ledra';
  shop_name: string | null;
  ledra_record_id: string | null;
  /** 入れた人（家族での共有）。古い記録・サーバーが入れた記録は null */
  created_by?: string | null;
  created_at: string;
}

export interface OdometerPointRow {
  vehicle_id: string;
  date: string;
  odo_km: number;
  source: 'reading' | 'oil_change' | 'expense' | 'wear_check' | 'consumable';
}

export interface MeterReplacementRow {
  id: string;
  vehicle_id: string;
  replaced_on: string;
  odo_before_km: number;
  odo_after_km: number;
}

export interface DeadlineRow {
  id: string;
  vehicle_id: string;
  kind: DeadlineKind;
  due_on: string;
  status: 'active' | 'superseded';
}

export function reminderSettings(v: VehicleRow): Record<ReminderKind, boolean> {
  return {
    oil: v.notify_oil,
    filter: v.notify_filter,
    consumable: v.notify_consumables ?? true,
    shaken: v.notify_shaken,
    inspection: v.notify_inspection,
    insurance: v.notify_insurance,
    car_tax: v.notify_car_tax,
  };
}

/** メーター交換の行を、走行距離の計算（@domain/odo）の形にする */
export function toMeterReplacements(rows: MeterReplacementRow[]): MeterReplacement[] {
  return rows.map((m) => ({ replacedOn: m.replaced_on, odoBeforeKm: m.odo_before_km, odoAfterKm: m.odo_after_km }));
}

export function toVehicleData(
  v: VehicleRow,
  rows: {
    oilChanges: OilChangeRow[];
    points: OdometerPointRow[];
    meterReplacements: MeterReplacementRow[];
    deadlines: DeadlineRow[];
    consumableRecords?: ConsumableRecordRow[];
    consumableSettings?: ConsumableSettingRow[];
  },
): VehicleData {
  return {
    name: v.name,
    annualKmEstimate: v.annual_km_estimate,
    oilInterval: { km: v.oil_interval_km, months: v.oil_interval_months },
    filterInterval: { km: v.filter_interval_km, months: v.filter_interval_months },
    settings: reminderSettings(v),
    oilChanges: rows.oilChanges.map((o) => ({
      id: o.id,
      date: o.performed_on,
      odoKm: o.odo_km,
      oilChanged: o.oil_changed,
      filterChanged: o.filter_changed,
    })),
    otherReadings: rows.points
      .filter((p) => p.source !== 'oil_change')
      .map((p) => ({ date: p.date, odoKm: p.odo_km })),
    meterReplacements: toMeterReplacements(rows.meterReplacements),
    deadlines: rows.deadlines
      .filter((d) => d.status === 'active')
      .map((d) => ({ id: d.id, kind: d.kind, dueOn: d.due_on })),
    consumableRecords: toConsumableRecords(rows.consumableRecords ?? []),
    consumableSettings: toConsumableSettings(rows.consumableSettings ?? []),
    consumableSpec: { transmission: v.transmission ?? null, drivetrain: v.drivetrain ?? null, powertrain: v.powertrain ?? null },
    distanceUnit: isDistanceUnit(v.distance_unit) ? v.distance_unit : 'km',
  };
}
