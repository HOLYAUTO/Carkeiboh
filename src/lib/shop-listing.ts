/**
 * 掲載店の掲載の状態と、スタッフが掲載店を登録・変更するときの入力の確かめ
 * （画面から切り離して試験できるよう、React Native に依存しない）
 */
import { parseLatLng } from './geo';
import { shopFieldErrors, toHalfWidth } from './shop-application-form';

export type ShopListingKind = 'own' | 'ad';

export interface ShopListingLike {
  is_published: boolean;
  listing_starts_on: string;
  listing_ends_on: string | null;
}

/** 利用者の画面に出す店舗か（公開中で、掲載期間の中。日付は日本時間の YYYY-MM-DD） */
export function isShopLive(s: ShopListingLike, today: string): boolean {
  return s.is_published && s.listing_starts_on <= today && (s.listing_ends_on == null || s.listing_ends_on >= today);
}

export type ShopListingStatus = 'draft' | 'live' | 'scheduled' | 'ended';

export const SHOP_LISTING_STATUS_LABELS: Record<ShopListingStatus, string> = {
  draft: '非公開',
  live: '掲載中',
  scheduled: '掲載前',
  ended: '掲載終了',
};

export function shopListingStatus(s: ShopListingLike, today: string): ShopListingStatus {
  if (!s.is_published) return 'draft';
  if (isShopLive(s, today)) return 'live';
  return s.listing_starts_on > today ? 'scheduled' : 'ended';
}

export const SHOP_LISTING_KIND_LABELS: Record<ShopListingKind, string> = {
  own: 'たにぐち自動車の店舗（広告ではない）',
  ad: '宣伝広告（掲載料あり）',
};

export interface ShopFormValues {
  name: string;
  address: string;
  phone: string;
  locationText: string;
  businessHours: string;
  description: string;
  websiteUrl: string;
  services: string[];
  listingKind: ShopListingKind;
  displayPriority: string;
  isPublished: boolean;
  listingStartsOn: string | null;
  listingEndsOn: string | null;
}

/** shops の列の形 */
export interface ShopInput {
  name: string;
  address: string;
  phone: string | null;
  latitude: number;
  longitude: number;
  business_hours: string | null;
  description: string | null;
  website_url: string | null;
  services: string[];
  listing_kind: ShopListingKind;
  display_priority: number;
  is_published: boolean;
  listing_starts_on: string;
  listing_ends_on: string | null;
}

/** 入力を確かめ、保存する形にする。誤りがあれば errors に利用者向けの文を入れ、input は null */
export function validateShopForm(v: ShopFormValues): { errors: string[]; input: ShopInput | null } {
  const name = v.name.trim();
  const address = v.address.trim();
  const phone = toHalfWidth(v.phone.trim());
  const businessHours = v.businessHours.trim();
  const description = v.description.trim();
  const websiteUrl = v.websiteUrl.trim();
  const errors = shopFieldErrors({ name, address, phone, businessHours, description, websiteUrl, services: v.services }, { requirePhone: false });
  const location = parseLatLng(v.locationText);
  if (!location) errors.push('店舗の位置（緯度, 経度）を入れてください。例：35.681236, 139.767125');
  const priority = /^-?\d{1,4}$/.test(v.displayPriority.trim()) ? Number(v.displayPriority.trim()) : null;
  if (priority == null) errors.push('表示の優先度は -9999〜9999 の整数で入力してください。');
  if (!v.listingStartsOn) errors.push('掲載の開始日を選んでください。');
  if (v.listingStartsOn && v.listingEndsOn && v.listingEndsOn < v.listingStartsOn) errors.push('掲載の終了日は、開始日より後にしてください。');
  if (errors.length > 0 || !location || priority == null || !v.listingStartsOn) return { errors, input: null };
  return {
    errors,
    input: {
      name,
      address,
      phone: phone || null,
      latitude: location.latitude,
      longitude: location.longitude,
      business_hours: businessHours || null,
      description: description || null,
      website_url: websiteUrl || null,
      services: v.services,
      listing_kind: v.listingKind,
      display_priority: priority,
      is_published: v.isPublished,
      listing_starts_on: v.listingStartsOn,
      listing_ends_on: v.listingEndsOn,
    },
  };
}
