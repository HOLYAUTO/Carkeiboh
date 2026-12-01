import {
  applicableConsumables,
  consumableStates,
  type ConsumableItem,
  type ConsumableRecordLike,
  type ConsumableSetting,
  type ConsumableState,
  type ConsumableVehicleSpec,
} from './consumables.ts';
import type { IsoDate } from './dates.ts';
import { normalizeReadings, effectiveOdo, type MeterReplacement, type OdoReading } from './odo.ts';
import {
  DEFAULT_REMINDER_SETTINGS,
  pendingNotifications,
  upcomingItems,
  type ConsumableReminderInput,
  type Deadline,
  type PendingNotification,
  type ReminderKind,
  type ServiceReminderInput,
  type UpcomingItem,
} from './reminders.ts';
import { forecastService, latestService, type ServiceInterval } from './service.ts';
import type { DistanceUnit } from './units.ts';

/**
 * アプリとサーバー（通知の定期実行）で同じ計算をするための、車両1台分の入力。
 * DB の行をこの形に詰め替えてから渡す。
 */
export interface VehicleData {
  name: string;
  annualKmEstimate: number;
  oilInterval: ServiceInterval;
  filterInterval: ServiceInterval;
  settings: Record<ReminderKind, boolean>;
  oilChanges: { id: string; date: IsoDate; odoKm: number; oilChanged: boolean; filterChanged: boolean }[];
  /** オイル交換以外の ODO の点（手入力・初回設定・支出に付けた ODO） */
  otherReadings: OdoReading[];
  meterReplacements: MeterReplacement[];
  deadlines: Deadline[];
  /** 消耗品の記録（ODO はメーターの値のまま）・品目ごとの周期・車両の仕様（出す品目を決める） */
  consumableRecords?: ConsumableRecordLike[];
  consumableSettings?: ConsumableSetting[];
  consumableSpec?: ConsumableVehicleSpec;
  /** メーターの単位。計算は km のまま、通知の文だけこの単位で書く（既定は km） */
  distanceUnit?: DistanceUnit;
}

export interface VehicleState {
  readings: OdoReading[];
  oil: ServiceReminderInput | null;
  filter: ServiceReminderInput | null;
  /** 車両に合う品目と、記録のある品目の状態 */
  consumables: ConsumableState[];
  upcoming: UpcomingItem[];
}

/** 予測の出せる消耗品だけを、通知の計算の形にする */
export function consumableReminders(states: ConsumableState[]): ConsumableReminderInput[] {
  return states.flatMap((c) =>
    c.forecast && c.baselineId
      ? [{
          item: c.item,
          label: c.label,
          baselineId: c.baselineId,
          forecast: c.forecast,
          notify: c.notify,
          reservedOn: c.reservedOn,
          intervalMonths: c.interval.km == null ? c.interval.months : null,
        }]
      : [],
  );
}

export function buildVehicleState(data: VehicleData, today: IsoDate): VehicleState {
  const readings = normalizeReadings(
    [...data.otherReadings, ...data.oilChanges.map((o) => ({ date: o.date, odoKm: o.odoKm }))],
    data.meterReplacements,
  );
  const services = data.oilChanges.map((o) => ({
    ...o,
    odoKm: effectiveOdo({ date: o.date, odoKm: o.odoKm }, data.meterReplacements),
  }));

  const serviceInput = (part: 'oil' | 'filter', interval: ServiceInterval): ServiceReminderInput | null => {
    const last = latestService(services, part);
    if (!last) return null;
    return {
      baselineId: last.id,
      forecast: forecastService({
        baseline: { date: last.date, odoKm: last.odoKm },
        interval,
        readings,
        annualKmEstimate: data.annualKmEstimate,
        today,
      }),
    };
  };

  const oil = serviceInput('oil', data.oilInterval);
  const filter = serviceInput('filter', data.filterInterval);
  const records = (data.consumableRecords ?? []).map((r) => ({
    ...r,
    odoKm: r.odoKm == null ? null : effectiveOdo({ date: r.date, odoKm: r.odoKm }, data.meterReplacements),
  }));
  const consumables = consumableStates({
    items: applicableConsumables(
      data.consumableSpec ?? { transmission: null, drivetrain: null, powertrain: null },
      records.map((r) => r.item as ConsumableItem),
    ),
    records,
    settings: data.consumableSettings ?? [],
    readings,
    annualKmEstimate: data.annualKmEstimate,
    today,
  });
  return {
    readings,
    oil,
    filter,
    consumables,
    upcoming: upcomingItems({ today, oil, filter, consumables: consumableReminders(consumables), deadlines: data.deadlines }),
  };
}

export function vehicleNotifications(
  data: VehicleData,
  today: IsoDate,
  sentKeys: ReadonlySet<string>,
): PendingNotification[] {
  const state = buildVehicleState(data, today);
  return pendingNotifications({
    vehicleName: data.name,
    today,
    settings: { ...DEFAULT_REMINDER_SETTINGS, ...data.settings },
    oil: state.oil,
    filter: state.filter,
    consumables: consumableReminders(state.consumables),
    deadlines: data.deadlines,
    sentKeys,
    distanceUnit: data.distanceUnit,
  });
}
