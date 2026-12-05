/**
 * 掲載店の管理（運営スタッフ）。登録・変更・公開の切り替え・掲載の終了と、送客の集計。
 * 権限は DB の RLS と関数で守る（マイグレーション 20261205000003_shop_management.sql）。入力の確かめ方は shop-listing.ts
 */
import { useQuery } from '@tanstack/react-query';
import { useAuth } from './auth';
import { saveRow, unwrap } from './db';
import type { ShopRow } from './data';
import type { ShopInput } from './shop-listing';
import { supabase } from './supabase';

export type ManagedShopRow = ShopRow & { created_at: string; updated_at: string };

const COLUMNS =
  'id, name, address, phone, latitude, longitude, business_hours, description, website_url, services, display_priority, listing_kind, is_published, listing_starts_on, listing_ends_on, created_at, updated_at';

/** 非公開・掲載前・掲載終了を含むすべての掲載店 */
export function useManagedShops() {
  const { session } = useAuth();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['managedShops', userId],
    enabled: !!userId,
    queryFn: async () =>
      unwrap(
        await supabase.from('shops').select(COLUMNS).order('display_priority', { ascending: false }).order('name').limit(500),
      ) as ManagedShopRow[],
  });
}

export interface ShopReferralStats {
  views: number;
  routes: number;
  calls: number;
  websites: number;
  users: number;
}

/** 期間（日本時間の日付、両端を含む）の送客の数（掲載店への報告と、掲載料の根拠に使う） */
export function useShopReferralStats(from: string, to: string) {
  const { session } = useAuth();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['shopReferralStats', userId, from, to],
    enabled: !!userId,
    queryFn: async () => {
      const rows = unwrap(await supabase.rpc('shop_referral_stats', { p_from: from, p_to: to })) as ({ shop_id: string } & Record<
        keyof ShopReferralStats,
        number | string
      >)[];
      return new Map<string, ShopReferralStats>(
        rows.map((r) => [
          r.shop_id,
          { views: Number(r.views), routes: Number(r.routes), calls: Number(r.calls), websites: Number(r.websites), users: Number(r.users) },
        ]),
      );
    },
  });
}

/** 掲載店を登録する（id なし）・変更する */
export async function saveShop(input: ShopInput, id?: string) {
  return saveRow('shops', { ...input }, id);
}
