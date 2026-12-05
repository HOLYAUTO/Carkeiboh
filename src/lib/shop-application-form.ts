/**
 * 整備工場の掲載の申し込みの入力を確かめる（画面から切り離して試験できるよう、React Native に依存しない）。
 * 長さ・形の決まりは DB（マイグレーション 20261205000001_shop_applications.sql）の制約と同じにする
 */
import type { LatLng } from './geo';

/** 対応できる作業の選択肢（一覧のラベルに出す）。仮の並び（社内資料/要確認一覧.md 105） */
export const SHOP_SERVICE_OPTIONS = [
  'オイル交換',
  '車検',
  '一般整備・点検',
  'タイヤ交換',
  '修理',
  '板金・塗装',
  'バッテリー交換',
  'エアコン修理',
  '洗車・コーティング',
  '中古車販売',
] as const;

export interface ShopApplicationValues {
  name: string;
  address: string;
  phone: string;
  businessHours: string;
  description: string;
  websiteUrl: string;
  services: string[];
  location: LatLng | null;
  contactName: string;
  contactEmail: string;
  message: string;
}

/** DB の列の形（空の任意項目は null） */
export interface ShopApplicationInput {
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
}

const len = (s: string) => [...s].length;

/** 全角の数字・括弧・ハイフンを半角にする（電話番号の入力用） */
export const toHalfWidth = (s: string) => s.replace(/[０-９（）－＋]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[ー―‐]/g, '-');

/**
 * 掲載店の項目の確かめ（申し込みと、スタッフの掲載店の登録・変更で共通。shops の制約と同じ）。値は前後の空白を取ったもの。
 * 電話番号は、申し込みでは必須、掲載店では任意（requirePhone）
 */
export function shopFieldErrors(
  f: { name: string; address: string; phone: string; businessHours: string; description: string; websiteUrl: string; services: readonly string[] },
  { requirePhone = true }: { requirePhone?: boolean } = {},
): string[] {
  const errors: string[] = [];
  if (len(f.name) < 1 || len(f.name) > 100) errors.push('店舗の名前は1〜100文字で入力してください。');
  if (len(f.address) < 1 || len(f.address) > 200) errors.push('住所は1〜200文字で入力してください。');
  if ((requirePhone || f.phone) && !/^[0-9+\-() ]{6,20}$/.test(f.phone)) errors.push('電話番号は数字とハイフンで入力してください（例：0000-00-0000）。');
  if (len(f.businessHours) > 200) errors.push('営業時間は200文字までです。');
  if (len(f.description) > 500) errors.push('お店の紹介は500文字までです。');
  if (f.websiteUrl && !/^https:\/\/\S+$/.test(f.websiteUrl)) errors.push('Webサイトは https:// から始まる URL を入力してください。');
  if (f.services.length > 20) errors.push('対応できる作業は20個までです。');
  if (f.services.some((s) => len(s) < 1 || len(s) > 30)) errors.push('対応できる作業は1つ30文字までです。');
  return errors;
}

/** 入力を確かめ、保存する形にする。誤りがあれば errors に利用者向けの文を入れる */
export function validateShopApplication(v: ShopApplicationValues): { errors: string[]; input: ShopApplicationInput } {
  const name = v.name.trim();
  const address = v.address.trim();
  const phone = toHalfWidth(v.phone.trim());
  const businessHours = v.businessHours.trim();
  const description = v.description.trim();
  const websiteUrl = v.websiteUrl.trim();
  const contactName = v.contactName.trim();
  const contactEmail = v.contactEmail.trim();
  const message = v.message.trim();

  const errors = shopFieldErrors({ name, address, phone, businessHours, description, websiteUrl, services: v.services });
  if (len(contactName) < 1 || len(contactName) > 50) errors.push('ご担当者の名前は1〜50文字で入力してください。');
  if (contactEmail && (contactEmail.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(contactEmail))) errors.push('メールアドレスの形を確かめてください。');
  if (len(message) > 1000) errors.push('ご要望・ご質問は1000文字までです。');

  return {
    errors,
    input: {
      name,
      address,
      phone,
      latitude: v.location?.latitude ?? null,
      longitude: v.location?.longitude ?? null,
      business_hours: businessHours || null,
      description: description || null,
      website_url: websiteUrl || null,
      services: v.services,
      contact_name: contactName,
      contact_email: contactEmail || null,
      message: message || null,
    },
  };
}
