/** 消耗品（ワイパー・エアクリーナー・空気圧の点検など）の記録と、品目ごとの周期・通知・予約の読み書き */
import type { ConsumableAction, ConsumableItem, IntervalSource } from '@domain/consumables.ts';
import type { IsoDate } from '@domain/dates.ts';
import { deleteRow, saveRow, unwrap } from '../db';
import { supabase } from '../supabase';

export interface ConsumableRecordInput {
  vehicleId: string;
  item: ConsumableItem;
  performedOn: IsoDate;
  /** km に直した値。分からなければ null */
  odoKm: number | null;
  action: ConsumableAction;
  measuredFrontKpa: number | null;
  measuredRearKpa: number | null;
  note: string | null;
}

/**
 * 交換・点検を記録する。予約していた品目は、予約の日以降に記録したら予約を消す
 * （予約が残っていると、次の周期の通知が止まったままになるため）
 */
export async function saveConsumableRecord(input: ConsumableRecordInput, id?: string) {
  const saved = await saveRow(
    'consumable_records',
    {
      vehicle_id: input.vehicleId,
      item: input.item,
      performed_on: input.performedOn,
      odo_km: input.odoKm,
      action: input.action,
      measured_front_kpa: input.measuredFrontKpa,
      measured_rear_kpa: input.measuredRearKpa,
      note: input.note,
    },
    id,
  );
  unwrap(
    await supabase
      .from('consumable_settings')
      .update({ reserved_on: null })
      .eq('vehicle_id', input.vehicleId)
      .eq('item', input.item)
      .lte('reserved_on', input.performedOn),
  );
  return saved;
}

export async function deleteConsumableRecord(id: string) {
  await deleteRow('consumable_records', id);
}

export interface ConsumableSettingInput {
  vehicleId: string;
  item: ConsumableItem;
  intervalKm: number | null;
  intervalMonths: number | null;
  source: IntervalSource;
  notify: boolean;
  reservedOn: IsoDate | null;
}

/** 品目ごとの周期・通知・予約を保存する（行が無ければ作る） */
export async function saveConsumableSetting(input: ConsumableSettingInput) {
  unwrap(
    await supabase.from('consumable_settings').upsert(
      {
        vehicle_id: input.vehicleId,
        item: input.item,
        interval_km: input.intervalKm,
        interval_months: input.intervalMonths,
        interval_source: input.source,
        notify: input.notify,
        reserved_on: input.reservedOn,
      },
      { onConflict: 'vehicle_id,item' },
    ),
  );
}
