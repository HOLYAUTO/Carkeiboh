/** タイヤの保管（預け先・預けた日・本数・溝）。開発構想 7章 */
import { useQuery } from '@tanstack/react-query';
import type { IsoDate } from '@domain/dates.ts';
import { deleteRow, saveRow, unwrap } from '../db';
import { supabase } from '../supabase';

export type TireSeason = 'summer' | 'winter' | 'all_season' | 'other';

export const TIRE_SEASON_LABELS: Record<TireSeason, string> = {
  summer: '夏タイヤ',
  winter: '冬タイヤ（スタッドレス）',
  all_season: 'オールシーズン',
  other: 'その他',
};

export interface TireStorageRow {
  id: string;
  vehicle_id: string;
  season: TireSeason;
  storage_place: string;
  stored_on: IsoDate;
  returned_on: IsoDate | null;
  tire_count: number;
  /** Postgres の numeric は文字列で届く */
  tread_mm: string | number | null;
  tire_size: string | null;
  note: string | null;
  created_at: string;
}

export function useTireStorages(vehicleId: string | undefined) {
  return useQuery({
    queryKey: ['tireStorages', vehicleId],
    enabled: !!vehicleId,
    queryFn: async () =>
      unwrap(await supabase.from('tire_storages').select('*').eq('vehicle_id', vehicleId!).order('stored_on', { ascending: false })) as TireStorageRow[],
  });
}

export type TireStorageInput = Omit<TireStorageRow, 'id' | 'created_at'>;

export async function saveTireStorage(input: TireStorageInput, id?: string) {
  return saveRow('tire_storages', { ...input }, id);
}

export const deleteTireStorage = (id: string) => deleteRow('tire_storages', id);
