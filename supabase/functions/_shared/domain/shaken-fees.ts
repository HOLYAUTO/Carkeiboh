/**
 * 車検の法定費用（重量税・自賠責保険料・印紙代）の目安。記録の「うち法定費用」に最初から入れておくために使う。
 * 外部のパッケージに依存しない。請求書と違えば利用者が直す前提で、画面では「目安」と書く。
 */
import { COMPULSORY_INSURANCE_24M_YEN } from './purchase-compare.ts';
import { inspectionYears, type VehicleTaxSpec, type WeightTaxAmount } from './vehicle-tax.ts';

/**
 * 【要確認】継続検査の印紙代（指定工場＝民間車検場で受けるとき。仮の値。社内資料/要確認一覧.md 65）。
 * 運輸支局に持ち込むときや、軽自動車検査協会で受けるときは額が違う
 */
export const SHAKEN_STAMP_FEE_YEN: Record<'standard' | 'kei', number> = { standard: 1_800, kei: 1_800 };

export interface ShakenLegalFees {
  totalYen: number;
  weightTaxYen: number;
  /** 自家用の乗用車で、車検の期間が2年のときだけ入れる（ほかは額が違うため入れない） */
  compulsoryInsuranceYen: number | null;
  stampYen: number;
}

/** 重量税に、自賠責保険料（24か月）と印紙代を足した目安。重量税が計算できなければ null */
export function shakenLegalFees(spec: VehicleTaxSpec, weightTax: WeightTaxAmount | null): ShakenLegalFees | null {
  if (!weightTax || !spec.vehicleClass) return null;
  const cls = spec.vehicleClass === 'kei' ? 'kei' : 'standard';
  const privatePassenger = (spec.usage ?? 'passenger') === 'passenger' && spec.businessClass !== 'commercial';
  const compulsoryInsuranceYen = privatePassenger && inspectionYears(spec) === 2 ? COMPULSORY_INSURANCE_24M_YEN[cls] : null;
  const stampYen = SHAKEN_STAMP_FEE_YEN[cls];
  return {
    totalYen: weightTax.amountYen + (compulsoryInsuranceYen ?? 0) + stampYen,
    weightTaxYen: weightTax.amountYen,
    compulsoryInsuranceYen,
    stampYen,
  };
}
