/** 緊急時の連絡先（保険会社・ロードサービスなど）。開発構想 7章 */
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth';
import { deleteRow, saveRow, unwrap } from '../db';
import { supabase } from '../supabase';

export type EmergencyContactKind = 'insurance' | 'road_service' | 'shop' | 'other';

export const EMERGENCY_KIND_LABELS: Record<EmergencyContactKind, string> = {
  insurance: '保険会社（事故の受付）',
  road_service: 'ロードサービス',
  shop: '整備工場・販売店',
  other: 'その他',
};

export interface EmergencyContactRow {
  id: string;
  vehicle_id: string | null;
  kind: EmergencyContactKind;
  name: string;
  phone: string;
  note: string | null;
}

/** すべての連絡先（クルマ共通のものと、各クルマのもの） */
export function useEmergencyContacts() {
  const { session } = useAuth();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['emergencyContacts', userId],
    enabled: !!userId,
    queryFn: async () =>
      unwrap(await supabase.from('emergency_contacts').select('id, vehicle_id, kind, name, phone, note').order('kind').order('created_at')) as EmergencyContactRow[],
  });
}

export async function saveEmergencyContact(input: Omit<EmergencyContactRow, 'id'>, id?: string) {
  return saveRow('emergency_contacts', { ...input }, id);
}

export const deleteEmergencyContact = (id: string) => deleteRow('emergency_contacts', id);
