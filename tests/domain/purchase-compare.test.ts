import { describe, expect, it } from 'vitest';
import { estimateAnnualCost, type PurchaseCandidate } from '../../supabase/functions/_shared/domain/purchase-compare.ts';

const today = '2026-12-08';
const compact: PurchaseCandidate = {
  name: 'コンパクト',
  spec: { vehicleClass: 'standard', displacementCc: 1500, firstRegisteredOn: '2020-01-01', powertrain: 'gasoline', vehicleWeightKg: 1200 },
  annualKm: 8000,
  kmPerLiter: 16,
  fuelPriceYen: 170,
  insuranceYenPerYear: 60000,
  parkingYenPerMonth: 5000,
};

describe('購入前の維持費の比較', () => {
  it('税金・自賠責・車検・燃料代・保険・駐車場を1年あたりにする', () => {
    const r = estimateAnnualCost(compact, today);
    const by = Object.fromEntries(r.lines.map((l) => [l.key, l.yen]));
    expect(by.automobile_tax).toBe(30500);
    expect(by.weight_tax).toBe(12300); // 4,100円 × 1.5t（3区分）× 2年 ÷ 2
    expect(by.compulsory_insurance).toBe(8825);
    expect(by.shaken_service).toBe(25000);
    expect(by.energy).toBe(85000); // 8,000km ÷ 16km/L × 170円
    expect(by.parking).toBe(60000);
    expect(r.missing).toEqual(['maintenance']);
    expect(r.totalYen).toBe(30500 + 12300 + 8825 + 25000 + 85000 + 60000 + 60000);
    expect(r.heavyTax).toBe(false);
  });

  it('軽自動車は軽自動車税と軽の重量税', () => {
    const r = estimateAnnualCost({ ...compact, spec: { vehicleClass: 'kei', displacementCc: 660, firstRegisteredOn: '2020-01-01', powertrain: 'gasoline', vehicleWeightKg: 900 } }, today);
    const by = Object.fromEntries(r.lines.map((l) => [l.key, l.yen]));
    expect(by.automobile_tax).toBe(10800);
    expect(by.weight_tax).toBe(3300);
  });

  it('13年を超えたクルマは重課の税額で、印を付ける', () => {
    const r = estimateAnnualCost({ ...compact, spec: { ...compact.spec, firstRegisteredOn: '2010-01-01' } }, today);
    expect(r.heavyTax).toBe(true);
  });

  it('車検証の項目が足りなければ税は計算せず、足りない行として返す。燃料代は直接入れられる', () => {
    const r = estimateAnnualCost({ ...compact, spec: { ...compact.spec, displacementCc: null, vehicleWeightKg: null }, kmPerLiter: null, energyYenPerYear: 40000 }, today);
    expect(r.missing).toEqual(['automobile_tax', 'weight_tax', 'maintenance']);
    expect(r.lines.find((l) => l.key === 'energy')?.yen).toBe(40000);
  });
});
