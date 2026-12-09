/**
 * 購入前の維持費の比較（開発構想 7章）。候補のクルマの1年あたりの維持費を、税金（vehicle-tax.ts）と、
 * 利用者が入れた走行距離・燃費・保険・駐車場から見積もる。外部のパッケージに依存しない。
 * 見積もりなので、画面では必ず「目安」と書く。
 */
import type { IsoDate } from './dates.ts';
import { automobileTaxFor, fiscalYearOf, inspectionYears, weightTaxFor, type VehicleTaxSpec } from './vehicle-tax.ts';

/**
 * 【要確認】自賠責保険料（本土・離島以外、24か月）。2023年4月1日以降の契約の額（仮の値。社内資料/要確認一覧.md 148）。
 * 料率は見直されることがあるため、変わったら直す
 */
export const COMPULSORY_INSURANCE_24M_YEN: Record<'standard' | 'kei', number> = { standard: 17_650, kei: 17_540 };

/** 【要確認】車検の法定費用以外（点検・整備・代行の費用）の目安。入力が無いときに使う（仮の値。148） */
export const DEFAULT_SHAKEN_SERVICE_YEN: Record<'standard' | 'kei', number> = { standard: 50_000, kei: 40_000 };

export interface PurchaseCandidate {
  name: string;
  spec: VehicleTaxSpec;
  /** 1年に走る距離（km） */
  annualKm: number;
  /** 燃費（km/L）。電気自動車などで燃料代を計算しないときは null */
  kmPerLiter: number | null;
  /** 燃料の単価（円/L） */
  fuelPriceYen: number;
  /** 燃料代・電気代を直接入れるとき（1年あたり）。入っていれば燃費からは計算しない */
  energyYenPerYear?: number | null;
  /** 任意保険（1年） */
  insuranceYenPerYear?: number | null;
  /** 駐車場（1か月） */
  parkingYenPerMonth?: number | null;
  /** 車検の法定費用以外（点検・整備・代行）。null なら目安の値 */
  shakenServiceYen?: number | null;
  /** オイル交換・タイヤなどの整備（1年）。任意 */
  maintenanceYenPerYear?: number | null;
}

export type CostLineKey = 'automobile_tax' | 'weight_tax' | 'compulsory_insurance' | 'shaken_service' | 'energy' | 'insurance' | 'parking' | 'maintenance';

export const COST_LINE_LABELS: Record<CostLineKey, string> = {
  automobile_tax: '自動車税（軽自動車税）',
  weight_tax: '重量税（車検ごと÷年数）',
  compulsory_insurance: '自賠責保険（車検ごと÷年数）',
  shaken_service: '車検の整備・代行（÷年数）',
  energy: '燃料代・電気代',
  insurance: '任意保険',
  parking: '駐車場',
  maintenance: '整備（オイル・タイヤなど）',
};

export interface CostLine {
  key: CostLineKey;
  /** 計算できなければ null（車検証の項目が足りない・対応していない区分） */
  yen: number | null;
  /** 入力が無く、目安の値を使ったか */
  assumed: boolean;
}

export interface AnnualCostEstimate {
  lines: CostLine[];
  /** 計算できた行の合計 */
  totalYen: number;
  /** 計算できなかった行（合計に入っていない） */
  missing: CostLineKey[];
  /** 経年で重くなった税額が入っているか */
  heavyTax: boolean;
}

function nonNegative(n: number | null | undefined): number | null {
  return n != null && Number.isFinite(n) && n >= 0 ? n : null;
}

/** 1年あたりの維持費の目安。today の年度の自動車税と、today に車検を受けたときの重量税で計算する */
export function estimateAnnualCost(c: PurchaseCandidate, today: IsoDate): AnnualCostEstimate {
  const cls = c.spec.vehicleClass === 'kei' ? 'kei' : 'standard';
  const years = inspectionYears(c.spec);
  const carTax = automobileTaxFor(c.spec, fiscalYearOf(today));
  const weight = weightTaxFor(c.spec, today);
  const shakenService = nonNegative(c.shakenServiceYen);
  const energyDirect = nonNegative(c.energyYenPerYear);
  const energy =
    energyDirect ??
    (c.kmPerLiter != null && c.kmPerLiter > 0 && c.annualKm >= 0 && c.fuelPriceYen >= 0
      ? Math.round((c.annualKm / c.kmPerLiter) * c.fuelPriceYen)
      : null);
  const parking = nonNegative(c.parkingYenPerMonth);
  const lines: CostLine[] = [
    { key: 'automobile_tax', yen: carTax?.amountYen ?? null, assumed: false },
    { key: 'weight_tax', yen: weight ? Math.round(weight.amountYen / weight.years) : null, assumed: false },
    // 自賠責は車検の期間（2年の区分は24か月、1年の区分は12か月）。12か月の額は確かめていないため、24か月の半分で目安にする
    { key: 'compulsory_insurance', yen: Math.round(COMPULSORY_INSURANCE_24M_YEN[cls] / 2), assumed: true },
    { key: 'shaken_service', yen: Math.round((shakenService ?? DEFAULT_SHAKEN_SERVICE_YEN[cls]) / years), assumed: shakenService == null },
    { key: 'energy', yen: energy, assumed: false },
    { key: 'insurance', yen: nonNegative(c.insuranceYenPerYear), assumed: false },
    { key: 'parking', yen: parking != null ? parking * 12 : null, assumed: false },
    { key: 'maintenance', yen: nonNegative(c.maintenanceYenPerYear), assumed: false },
  ];
  // 任意の入力（保険・駐車場・整備）が空なのは「0円」ではなく「入れていない」。計算できなかった税と同じく合計から外して知らせる
  return {
    lines,
    totalYen: lines.reduce((s, l) => s + (l.yen ?? 0), 0),
    missing: lines.filter((l) => l.yen == null).map((l) => l.key),
    heavyTax: (carTax?.heavy ?? false) || (weight?.heavy ?? false),
  };
}
