/** リコール情報の読み書き（docs/recall-design.md の段階 2）。届け出は recall-import が取り込み、照らし合わせは @domain/recalls.ts */
import { useQuery } from '@tanstack/react-query';
import { matchRecalls, recallLookupKeys, type RecallLike, type RecallMatch, type VehicleIdentity, type VinRange } from '@domain/recalls.ts';
import { unwrap } from '../db';
import { supabase } from '../supabase';

export type RecallStatus = 'done' | 'not_applicable';

export const RECALL_STATUS_LABELS: Record<RecallStatus, string> = {
  done: '修理を受けた',
  not_applicable: '対象ではなかった',
};

export interface RecallRow extends RecallLike {
  title: string | null;
  maker: string | null;
  part: string | null;
  defect: string | null;
  remedy: string | null;
  noticeNumber: string | null;
  sourceUrl: string;
}

export interface VehicleRecall {
  recall: RecallRow;
  match: RecallMatch;
  status: RecallStatus | null;
}

function toRecall(r: Record<string, unknown>): RecallRow {
  return {
    id: r.id as string,
    kind: r.kind === 'improvement' ? 'improvement' : 'recall',
    notifiedOn: (r.notified_on as string | null) ?? null,
    modelCodes: (r.model_codes as string[]) ?? [],
    vinRanges: (r.vin_ranges as VinRange[]) ?? [],
    title: (r.title as string | null) ?? null,
    maker: (r.maker as string | null) ?? null,
    part: (r.part as string | null) ?? null,
    defect: (r.defect as string | null) ?? null,
    remedy: (r.remedy as string | null) ?? null,
    noticeNumber: (r.notice_number as string | null) ?? null,
    sourceUrl: r.source_url as string,
  };
}

/**
 * このクルマに当てはまりそうな届け出（新しい順）。車検証の型式・車台番号が無ければ空。
 * 車台番号は端末の中で照らし合わせるだけで、送るのは型式と車台の記号（例：MK53S）だけ
 */
export function useVehicleRecalls(vehicleId: string | undefined, identity: VehicleIdentity | null) {
  const keys = identity ? recallLookupKeys(identity) : { modelCode: null, frame: null };
  return useQuery({
    queryKey: ['vehicle-recalls', vehicleId, keys.modelCode, keys.frame],
    enabled: !!vehicleId && !!identity && (!!keys.modelCode || !!keys.frame),
    queryFn: async (): Promise<VehicleRecall[]> => {
      const rows = new Map<string, Record<string, unknown>>();
      const columns = 'id, kind, notified_on, model_codes, vin_ranges, title, maker, part, defect, remedy, notice_number, source_url';
      if (keys.modelCode) {
        for (const r of unwrap(await supabase.from('recalls').select(columns).eq('status', 'parsed').contains('model_codes', [keys.modelCode])) as Record<string, unknown>[]) rows.set(r.id as string, r);
      }
      if (keys.frame) {
        for (const r of unwrap(await supabase.from('recalls').select(columns).eq('status', 'parsed').contains('frames', [keys.frame])) as Record<string, unknown>[]) rows.set(r.id as string, r);
      }
      const statuses = unwrap(await supabase.from('vehicle_recall_statuses').select('recall_id, status').eq('vehicle_id', vehicleId!)) as { recall_id: string; status: RecallStatus }[];
      const statusBy = new Map(statuses.map((s) => [s.recall_id, s.status]));
      return matchRecalls(identity!, [...rows.values()].map(toRecall)).map(({ recall, match }) => ({ recall, match, status: statusBy.get(recall.id) ?? null }));
    },
  });
}

/** 「確かめた」の記録を付ける（null で外す） */
export async function setRecallStatus(vehicleId: string, recallId: string, status: RecallStatus | null): Promise<void> {
  if (status == null) {
    unwrap(await supabase.from('vehicle_recall_statuses').delete().eq('vehicle_id', vehicleId).eq('recall_id', recallId));
    return;
  }
  unwrap(await supabase.from('vehicle_recall_statuses').upsert({ vehicle_id: vehicleId, recall_id: recallId, status }, { onConflict: 'vehicle_id,recall_id' }));
}
