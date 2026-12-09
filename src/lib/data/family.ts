/**
 * 家族での共有（docs/family-sharing-design.md、supabase/migrations/20261208000143_family_sharing.sql）。
 * オーナーが招待コードを作り、家族がアプリで入れるとメンバーになる。権限そのものは DB の RLS と関数で守る
 */
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth';
import { unwrap } from '../db';
import { AppError, isAppError } from '../error-codes';
import { normalizeInviteCode } from '../staff-invite';
import { supabase } from '../supabase';
import type { VehicleRow } from './rows';

export type MemberRole = 'viewer' | 'editor';
export type VehicleRole = 'owner' | MemberRole;

export const MEMBER_ROLE_LABELS: Record<MemberRole, string> = {
  viewer: '見るだけ',
  editor: '記録もできる',
};

/** 【要確認】1台に招けるメンバーの数（DB の vehicle_member_limit と同じ。社内資料/要確認一覧.md 147） */
export const VEHICLE_MEMBER_LIMIT = 4;

export interface VehicleMemberRow {
  vehicle_id: string;
  user_id: string;
  role: MemberRole;
  label: string | null;
  notify: boolean;
  created_at: string;
}

export interface VehicleInviteRow {
  id: string;
  vehicle_id: string;
  role: MemberRole;
  label: string | null;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
}

/** 自分が家族として参加しているクルマ（vehicle_id → 権限・通知） */
export function useMyMemberships() {
  const { session } = useAuth();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['myMemberships', userId],
    enabled: !!userId,
    queryFn: async () => unwrap(await supabase.from('vehicle_members').select('*').eq('user_id', userId!)) as VehicleMemberRow[],
  });
}

/** そのクルマでの自分の立場。メンバーの行が読めないあいだは null */
export function vehicleRole(vehicle: Pick<VehicleRow, 'id' | 'user_id'>, userId: string | undefined, memberships: VehicleMemberRow[] | undefined): VehicleRole | null {
  if (!userId) return null;
  if (vehicle.user_id === userId) return 'owner';
  return memberships?.find((m) => m.vehicle_id === vehicle.id)?.role ?? null;
}

/** いま表示しているクルマでの自分の立場（読み込み中は 'owner' として扱わず null） */
export function useVehicleRole(vehicle: Pick<VehicleRow, 'id' | 'user_id'> | null | undefined): VehicleRole | null {
  const { session } = useAuth();
  const memberships = useMyMemberships();
  if (!vehicle) return null;
  if (vehicle.user_id === session?.user.id) return 'owner';
  return vehicleRole(vehicle, session?.user.id, memberships.data);
}

/** クルマのメンバー（オーナーには全員、メンバーには自分だけが見える） */
export function useVehicleMembers(vehicleId: string | undefined) {
  return useQuery({
    queryKey: ['vehicleMembers', vehicleId],
    enabled: !!vehicleId,
    queryFn: async () =>
      unwrap(await supabase.from('vehicle_members').select('*').eq('vehicle_id', vehicleId!).order('created_at')) as VehicleMemberRow[],
  });
}

/** オーナーが作った招待コード（直近7日。コードそのものは DB に無いので出せない） */
export function useVehicleInvites(vehicleId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['vehicleInvites', vehicleId],
    enabled: !!vehicleId && enabled,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('vehicle_invites')
          .select('id, vehicle_id, role, label, created_at, expires_at, used_at, revoked_at')
          .eq('vehicle_id', vehicleId!)
          .gte('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString())
          .order('created_at', { ascending: false }),
      ) as VehicleInviteRow[],
  });
}

/** DB の関数が返した理由（raise exception の文）を、専用のコードにする */
function rethrowFamilyError(e: unknown): never {
  if (isAppError(e)) {
    if (e.message.includes('invite_invalid')) {
      throw new AppError('IJ-FAM-001', '招待コードが違うか、期限（24時間）が切れたか、すでに使われています。コードを確かめて入れ直すか、新しいコードをもらってください。', e.detail);
    }
    if (e.message.includes('member_limit')) {
      throw new AppError('IJ-FAM-002', `このクルマを共有できるのは${VEHICLE_MEMBER_LIMIT}人までです。`, e.detail);
    }
    if (e.message.includes('own_vehicle') || e.message.includes('already_member')) {
      throw new AppError('IJ-FAM-003', 'このクルマは、すでにあなたのクルマか、共有されているクルマです。', e.detail);
    }
    if (e.message.includes('not_owner') || e.message.includes('vehicle_released')) {
      throw new AppError('IJ-FAM-004', 'この操作は、クルマの持ち主だけができます（手放したクルマは共有できません）。', e.detail);
    }
  }
  throw e;
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  try {
    return unwrap(await supabase.rpc(fn, args)) as T;
  } catch (e) {
    rethrowFamilyError(e);
  }
}

/** 招待コードを作る（オーナー）。コードはこのときだけ受け取れる */
export async function createVehicleInvite(vehicleId: string, role: MemberRole, label: string | null) {
  const rows = await call<{ id: string; code: string; expires_at: string }[]>('create_vehicle_invite', {
    p_vehicle_id: vehicleId,
    p_role: role,
    p_label: label?.trim() || null,
  });
  return rows[0];
}

export const revokeVehicleInvite = (id: string) => call<void>('revoke_vehicle_invite', { p_id: id });

/** 招待コードを入れて家族として参加する。クルマの ID を返す */
export const acceptVehicleInvite = (code: string) => call<string>('accept_vehicle_invite', { p_code: normalizeInviteCode(code) });

export const updateVehicleMember = (vehicleId: string, userId: string, role: MemberRole, label: string | null) =>
  call<void>('update_vehicle_member', { p_vehicle_id: vehicleId, p_user_id: userId, p_role: role, p_label: label?.trim() || null });

/** メンバーを外す（オーナー）・共有をやめる（本人） */
export const removeVehicleMember = (vehicleId: string, userId: string) =>
  call<void>('remove_vehicle_member', { p_vehicle_id: vehicleId, p_user_id: userId });

export const setVehicleMemberNotify = (vehicleId: string, notify: boolean) =>
  call<void>('set_vehicle_member_notify', { p_vehicle_id: vehicleId, p_notify: notify });
