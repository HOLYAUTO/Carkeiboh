/**
 * 整備工場の掲載の申し込み（整備工場の方がアプリから申し込む）と、運営スタッフの審査。
 * 状態・審査の記録は DB の関数だけが書く（マイグレーション 20261205000001_shop_applications.sql）。入力の確かめ方は shop-application-form.ts
 */
import { useQuery } from '@tanstack/react-query';
import { useAuth } from './auth';
import { unwrap } from './db';
import { AppError, isAppError } from './error-codes';
import type { ShopApplicationInput } from './shop-application-form';
import { supabase } from './supabase';

export type ShopApplicationStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';

export const SHOP_APPLICATION_STATUS_LABELS: Record<ShopApplicationStatus, string> = {
  pending: '審査中',
  approved: '掲載が決まりました',
  rejected: '今回は見送り',
  withdrawn: '取り下げ',
};

export interface ShopApplicationRow {
  id: string;
  name: string;
  address: string;
  phone: string;
  latitude: number | null;
  longitude: number | null;
  business_hours: string | null;
  description: string | null;
  website_url: string | null;
  services: string[];
  contact_name: string;
  contact_email: string | null;
  message: string | null;
  status: ShopApplicationStatus;
  review_note: string | null;
  reviewed_at: string | null;
  shop_id: string | null;
  created_at: string;
}

const COLUMNS =
  'id, name, address, phone, latitude, longitude, business_hours, description, website_url, services, contact_name, contact_email, message, status, review_note, reviewed_at, shop_id, created_at';

/** 審査中のものが無くなった（ほかのスタッフが審査した・本人が取り下げた）ときの DB のエラーを、専用のコードにする */
function rethrowNotPending(e: unknown): never {
  if (isAppError(e) && e.message.includes('application_not_pending')) {
    throw new AppError('IJ-SHOP-002', 'この申し込みは、すでに審査が済んでいるか取り下げられています。画面を開き直してください。', e.detail);
  }
  throw e;
}

/** 自分の申し込み（新しい順） */
export function useMyShopApplications() {
  const { session } = useAuth();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['myShopApplications', userId],
    enabled: !!userId,
    queryFn: async () =>
      unwrap(
        await supabase.from('shop_applications').select(COLUMNS).eq('user_id', userId!).order('created_at', { ascending: false }).limit(20),
      ) as ShopApplicationRow[],
  });
}

/** 申し込む。審査中のものがすでにあれば IJ-SHOP-001 */
export async function submitShopApplication(input: ShopApplicationInput) {
  try {
    unwrap(await supabase.from('shop_applications').insert(input));
  } catch (e) {
    if (isAppError(e) && e.code === 'IJ-DB-002') {
      throw new AppError('IJ-SHOP-001', '審査中の申し込みがすでにあります。内容を直すときは、取り下げてから申し込み直してください。', e.detail);
    }
    throw e;
  }
}

/** 審査中の自分の申し込みを取り下げる */
export async function withdrawShopApplication(id: string) {
  try {
    unwrap(await supabase.rpc('withdraw_shop_application', { p_id: id }));
  } catch (e) {
    rethrowNotPending(e);
  }
}

// ---------------------------------------------------------------------------
// 運営スタッフ向け（権限は DB の RLS と関数で守る）
// ---------------------------------------------------------------------------

/** すべての申し込み（審査中を先に、新しい順） */
export function useManagedShopApplications(enabled = true) {
  const { session } = useAuth();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['managedShopApplications', userId],
    enabled: !!userId && enabled,
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('shop_applications').select(COLUMNS).order('created_at', { ascending: false }).limit(200),
      ) as ShopApplicationRow[];
      return [...rows.filter((r) => r.status === 'pending'), ...rows.filter((r) => r.status !== 'pending')];
    },
  });
}

/** 承認して掲載店（shops）に登録する。作った店舗の id を返す */
export async function approveShopApplication(args: {
  id: string;
  latitude: number;
  longitude: number;
  publish: boolean;
  listingStartsOn: string;
  listingEndsOn: string | null;
  reviewNote: string | null;
}): Promise<string> {
  try {
    return unwrap(
      await supabase.rpc('approve_shop_application', {
        p_id: args.id,
        p_latitude: args.latitude,
        p_longitude: args.longitude,
        p_publish: args.publish,
        p_listing_starts_on: args.listingStartsOn,
        p_listing_ends_on: args.listingEndsOn,
        p_review_note: args.reviewNote,
      }),
    ) as string;
  } catch (e) {
    rethrowNotPending(e);
  }
}

/** 見送る。理由は申し込んだ方に見える */
export async function rejectShopApplication(id: string, reviewNote: string | null) {
  try {
    unwrap(await supabase.rpc('reject_shop_application', { p_id: id, p_review_note: reviewNote }));
  } catch (e) {
    rethrowNotPending(e);
  }
}
