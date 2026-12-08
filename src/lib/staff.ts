/**
 * 運営スタッフ（HOLY・たにぐち自動車）。スタッフには設定に「運営メニュー」を出す。権限そのものは DB の RLS と関数で守る。
 * 登録は、運営メニューで作った招待コードを、相手がアプリの設定で入れて行う（supabase/migrations/20261208000002_staff_invites.sql）。
 * 追加・解除できるのは、HOLY のスタッフは両社、たにぐち自動車のスタッフはたにぐち自動車だけ。SQL での登録（docs/setup.md 7章）も使える
 */
import { useQuery } from '@tanstack/react-query';
import { useAuth } from './auth';
import { unwrap } from './db';
import { AppError, isAppError } from './error-codes';
import { normalizeInviteCode } from './staff-invite';
import { supabase } from './supabase';

export type StaffOrg = 'holy' | 'taniguchi';

export const STAFF_ORG_LABELS: Record<StaffOrg, string> = {
  holy: '株式会社HOLY',
  taniguchi: '株式会社たにぐち自動車',
};

/** その会社のスタッフを追加・解除できるか（画面の出し分け用。DB の staff_can_manage と同じ決まり） */
export function canManageStaff(me: StaffOrg, target: StaffOrg): boolean {
  return me === 'holy' || me === target;
}

/** スタッフなら所属、そうでなければ null */
export function useStaff() {
  const { session } = useAuth();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['staff', userId],
    enabled: !!userId,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const row = unwrap(await supabase.from('staff_members').select('org').eq('user_id', userId!).maybeSingle()) as { org: StaffOrg } | null;
      return row ? { org: row.org } : null;
    },
  });
}

export interface StaffMemberRow {
  user_id: string;
  org: StaffOrg;
  display_name: string | null;
  created_at: string;
  is_me: boolean;
}

export interface StaffInviteRow {
  id: string;
  code: string;
  org: StaffOrg;
  display_name: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
}

/** 追加・解除できる会社のスタッフ */
export function useStaffMembers() {
  return useQuery({
    queryKey: ['staffMembers'],
    queryFn: async () => unwrap(await supabase.rpc('list_staff_members')) as StaffMemberRow[],
  });
}

/** 追加・解除できる会社の招待コード（新しい順・直近30日） */
export function useStaffInvites() {
  return useQuery({
    queryKey: ['staffInvites'],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('staff_invites')
          .select('id, code, org, display_name, created_at, expires_at, used_at, revoked_at')
          .gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
          .order('created_at', { ascending: false })
          .limit(50),
      ) as StaffInviteRow[],
  });
}

/** DB の関数が返した理由（raise exception の文）を、専用のコードにする */
function rethrowStaffError(e: unknown): never {
  if (isAppError(e)) {
    if (e.message.includes('invite_invalid')) {
      throw new AppError('IJ-STAFF-001', '招待コードが違うか、期限が切れたか、すでに使われています。コードを確かめて入れ直すか、新しいコードをもらってください。', e.detail);
    }
    if (e.message.includes('already_staff')) {
      throw new AppError('IJ-STAFF-002', 'このアカウントは、すでに運営スタッフです。設定の「運営メニュー」を使ってください。', e.detail);
    }
    if (e.message.includes('cannot_remove_self')) {
      throw new AppError('IJ-STAFF-003', '自分を運営スタッフから外すことはできません。ほかのスタッフに外してもらってください。', e.detail);
    }
    if (e.message.includes('invite_not_active')) {
      throw new AppError('IJ-STAFF-004', 'この招待コードは、すでに使われたか、取り消されたか、期限が切れています。画面を開き直してください。', e.detail);
    }
  }
  throw e;
}

/** 招待コードを作る */
export async function createStaffInvite(org: StaffOrg, displayName: string): Promise<StaffInviteRow> {
  try {
    return unwrap(await supabase.rpc('create_staff_invite', { p_org: org, p_display_name: displayName.trim() })) as StaffInviteRow;
  } catch (e) {
    rethrowStaffError(e);
  }
}

export async function revokeStaffInvite(id: string) {
  try {
    unwrap(await supabase.rpc('revoke_staff_invite', { p_id: id }));
  } catch (e) {
    rethrowStaffError(e);
  }
}

/** 招待コードを入れて運営スタッフになる。所属を返す */
export async function redeemStaffInvite(code: string): Promise<StaffOrg> {
  try {
    return unwrap(await supabase.rpc('redeem_staff_invite', { p_code: normalizeInviteCode(code) })) as StaffOrg;
  } catch (e) {
    rethrowStaffError(e);
  }
}

/** スタッフから外す（アカウントは消さない） */
export async function removeStaffMember(userId: string) {
  try {
    unwrap(await supabase.rpc('remove_staff_member', { p_user_id: userId }));
  } catch (e) {
    rethrowStaffError(e);
  }
}
