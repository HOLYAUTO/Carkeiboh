import { describe, expect, it } from 'vitest';
import { COMPULSORY_INSURANCE_24M_YEN } from '../../supabase/functions/_shared/domain/purchase-compare';
import { SHAKEN_STAMP_FEE_YEN, shakenLegalFees } from '../../supabase/functions/_shared/domain/shaken-fees';
import { weightTaxFor, type VehicleTaxSpec } from '../../supabase/functions/_shared/domain/vehicle-tax';

const car: VehicleTaxSpec = { vehicleClass: 'standard', displacementCc: 1500, firstRegisteredOn: '2020-04-01', powertrain: 'gasoline', vehicleWeightKg: 1200 };
const kei: VehicleTaxSpec = { vehicleClass: 'kei', displacementCc: 660, firstRegisteredOn: '2020-04-01', powertrain: 'gasoline', vehicleWeightKg: null };

describe('車検の法定費用の目安', () => {
  it('自家用の乗用車は、重量税・自賠責保険料（24か月）・印紙代を足す', () => {
    const w = weightTaxFor(car, '2026-06-10')!;
    const f = shakenLegalFees(car, w)!;
    expect(f.compulsoryInsuranceYen).toBe(COMPULSORY_INSURANCE_24M_YEN.standard);
    expect(f.totalYen).toBe(w.amountYen + COMPULSORY_INSURANCE_24M_YEN.standard + SHAKEN_STAMP_FEE_YEN.standard);
  });

  it('軽自動車は軽の額を使う', () => {
    const w = weightTaxFor(kei, '2026-06-10')!;
    expect(shakenLegalFees(kei, w)!.compulsoryInsuranceYen).toBe(COMPULSORY_INSURANCE_24M_YEN.kei);
  });

  it('事業用・貨物は自賠責保険料の額が違うので入れない', () => {
    const commercial = { ...car, businessClass: 'commercial' as const };
    const w = weightTaxFor(commercial, '2026-06-10');
    if (w) expect(shakenLegalFees(commercial, w)!.compulsoryInsuranceYen).toBeNull();
    const cargo = { ...car, usage: 'cargo' as const, grossWeightKg: 2000, seatingCapacity: 2 };
    const wc = weightTaxFor(cargo, '2026-06-10');
    if (wc) expect(shakenLegalFees(cargo, wc)!.compulsoryInsuranceYen).toBeNull();
  });

  it('重量税が計算できなければ出さない', () => {
    expect(shakenLegalFees(car, null)).toBeNull();
  });
});
