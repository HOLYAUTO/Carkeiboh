import { describe, expect, it } from 'vitest';
import { costRanking } from '../../supabase/functions/_shared/domain/costs.ts';
import { vehicleHealthReport, wearForecast, wearForecastText, wearNotifications, type HealthInput } from '../../supabase/functions/_shared/domain/health.ts';
import type { ServiceForecast } from '../../supabase/functions/_shared/domain/service.ts';

const today = '2026-12-08';

function forecast(dueDate: string, remainingDays: number): ServiceForecast {
  return {
    baseline: { date: '2026-06-01', odoKm: 10000 },
    dueOdoKm: 15000,
    estimatedOdoKm: 14000,
    remainingKm: 1000,
    dateByDistance: dueDate,
    dateByTime: dueDate,
    dueDate,
    dueReason: 'time',
    remainingDays,
    progress: 0.8,
    paceBasis: 'actual',
    kmPerDay: 30,
  };
}

const empty: HealthInput = { today, deadlines: [], oil: null, filter: null, consumables: [], wearChecks: [], fuelTrend: null };

describe('愛車の健康診断レポート', () => {
  it('記録が無ければ「記録がありません」だけで、断定しない', () => {
    const r = vehicleHealthReport(empty);
    expect(r.counts.attention).toBe(0);
    expect(r.counts.ok).toBe(0);
    expect(r.summary).toContain('記録が少ない');
    // 車検と自賠責は未登録として出す。任意の期限は出さない
    expect(r.items.filter((i) => i.area === 'deadline').map((i) => i.label)).toEqual(['車検満了', '自賠責保険の満期']);
  });

  it('期限切れ・30日以内・それより先を分け、気をつけたい順に並べる', () => {
    const r = vehicleHealthReport({
      ...empty,
      deadlines: [
        { kind: 'shaken', dueOn: '2027-06-01' },
        { kind: 'compulsory_insurance', dueOn: '2026-12-01' },
        { kind: 'insurance', dueOn: '2026-12-20' },
      ],
      oil: { baselineId: 'o1', forecast: forecast('2027-01-30', 53) },
    });
    expect(r.items[0]).toMatchObject({ label: '自賠責保険の満期', level: 'attention' });
    expect(r.items[1]).toMatchObject({ label: '自動車保険の満期', level: 'soon' });
    expect(r.items.find((i) => i.label === '車検満了')?.level).toBe('ok');
    expect(r.items.find((i) => i.label === 'エンジンオイル')?.level).toBe('ok');
    expect(r.summary).toContain('確かめてほしいことが1件');
  });

  it('タイヤの溝は 1.6mm 以下で確かめて、4mm 以下でもうすぐ。古い点検はもうすぐ', () => {
    const tire = (mm: number | null, date = '2026-11-01') => vehicleHealthReport({ ...empty, wearChecks: [{ kind: 'tire', date, replaced: false, remainingMm: mm }] }).items.find((i) => i.label === 'タイヤの溝')!;
    expect(tire(1.5).level).toBe('attention');
    expect(tire(3.5).level).toBe('soon');
    expect(tire(6).level).toBe('ok');
    expect(tire(6, '2025-10-01').level).toBe('soon');
    expect(tire(null).level).toBe('ok');
  });

  it('燃費の悪化は「もうすぐ」で、確かめることとして出す', () => {
    const r = vehicleHealthReport({
      ...empty,
      fuelTrend: { latestKmPerLiter: 10, previousAverageKmPerLiter: 12, changePercent: -16.7, trend: 'worse', tips: [] },
    });
    const fuel = r.items.find((i) => i.area === 'fuel')!;
    expect(fuel.level).toBe('soon');
    expect(fuel.message).toContain('16.7%');
  });
});

describe('支出ランキング', () => {
  const expenses = [
    { date: '2026-11-01', amountYen: 6000, category: 'fuel' as const },
    { date: '2026-10-01', amountYen: 6000, category: 'fuel' as const },
    { date: '2026-05-10', amountYen: 12000, category: 'insurance' as const },
    { date: '2026-03-01', amountYen: 5000, category: 'oil_change' as const },
    { date: '2025-12-08', amountYen: 99999, category: 'repair' as const }, // 直近12か月の外（前の期間）
    { date: '2025-06-01', amountYen: 10000, category: 'insurance' as const },
  ];

  it('直近12か月の項目を多い順に並べ、同じ額は記録の多い順', () => {
    const r = costRanking(expenses, today);
    expect(r.from).toBe('2025-12-09');
    expect(r.items.map((i) => [i.rank, i.category])).toEqual([
      [1, 'fuel'],
      [2, 'insurance'],
      [3, 'oil_change'],
    ]);
    expect(r.totalYen).toBe(29000);
    expect(r.items[0].count).toBe(2);
  });

  it('前の12か月と比べる。前の期間に記録が無ければ null', () => {
    const r = costRanking(expenses, today);
    expect(r.items.find((i) => i.category === 'insurance')?.previousYen).toBe(10000);
    expect(r.items.find((i) => i.category === 'fuel')?.previousYen).toBe(0);
    expect(costRanking(expenses.slice(0, 4), today).items[0].previousYen).toBeNull();
  });
});

describe('タイヤの溝・ブレーキパッドの残りの通知', () => {
  const base = { vehicleName: 'ノート', today: '2026-12-10', sentKeys: new Set<string>() };
  const check = (id: string, kind: 'tire' | 'brake', date: string, mm: number | null, replaced = false) => ({ id, kind, date, remainingMm: mm, replaced });

  it('目安（タイヤ 4mm）以下で知らせ、使用限度（1.6mm）以下は別のキーでもう1回知らせる', () => {
    const soon = wearNotifications({ ...base, checks: [check('a', 'tire', '2026-12-05', 3.5)] });
    expect(soon).toHaveLength(1);
    expect(soon[0].kind).toBe('consumable');
    expect(soon[0].keys).toEqual(['wear:tire:a:soon']);
    expect(soon[0].title).toBe('ノート：タイヤの溝が少なくなっています');
    const attention = wearNotifications({ ...base, checks: [check('a', 'tire', '2026-12-05', 3.5), check('b', 'tire', '2026-12-09', 1.5)] });
    expect(attention.map((n) => n.keys[0])).toEqual(['wear:tire:b:attention']);
  });

  it('送った記録・目安より多い・交換した・残りの記録が無い・古い（30日より前）記録では知らせない', () => {
    expect(wearNotifications({ ...base, checks: [check('a', 'tire', '2026-12-05', 3.5)], sentKeys: new Set(['wear:tire:a:soon']) })).toEqual([]);
    expect(wearNotifications({ ...base, checks: [check('a', 'tire', '2026-12-05', 5)] })).toEqual([]);
    expect(wearNotifications({ ...base, checks: [check('a', 'tire', '2026-12-05', 3, true)] })).toEqual([]);
    expect(wearNotifications({ ...base, checks: [check('a', 'tire', '2026-12-05', null)] })).toEqual([]);
    expect(wearNotifications({ ...base, checks: [check('a', 'tire', '2026-11-09', 3)] })).toEqual([]);
  });

  it('いちばん新しい記録だけを見る（新しいタイヤに替えた後の記録が多ければ知らせない）', () => {
    expect(wearNotifications({ ...base, checks: [check('a', 'tire', '2026-12-01', 2), check('b', 'tire', '2026-12-08', 7)] })).toEqual([]);
  });

  it('ブレーキパッドは 3mm 以下で知らせる', () => {
    const r = wearNotifications({ ...base, checks: [check('a', 'brake', '2026-12-05', 2.5)] });
    expect(r.map((n) => n.keys[0])).toEqual(['wear:brake:a:soon']);
  });
});

describe('タイヤの溝・ブレーキパッドの、走行距離からの予測', () => {
  const today = '2026-12-10';
  // 1日 30km（年 約11,000km）のペース
  const readings = [
    { date: '2026-06-10', odoKm: 20000 },
    { date: '2026-12-10', odoKm: 25490 },
  ];
  const pace = { readings, annualKmEstimate: 10000 };
  const t = (id: string, date: string, odoKm: number | null, mm: number | null, replaced = false) => ({ id, kind: 'tire' as const, date, odoKm, remainingMm: mm, replaced });

  it('測った記録2件から減り方を出し、目安（4mm）に届く距離と日を推定する', () => {
    // 5,000km で 7mm → 6mm（1,000km あたり 0.2mm）。残り 2mm 分 = 10,000km 先
    const f = wearForecast('tire', [t('a', '2026-06-10', 20000, 7), t('b', '2026-12-10', 25000, 6)], pace, today)!;
    expect(f.basis).toBe('measured');
    expect(f.mmPer1000Km).toBe(0.2);
    expect(f.dueOdoKm).toBe(35000);
    expect(f.remainingKm).toBe(35000 - 25490);
    expect(f.dueDate! > today).toBe(true);
    expect(f.baseKey).toBe('b');
    expect(wearForecastText(f)).toContain('交換を考える目安（4mm）に届く見込み');
  });

  it('交換の記録に厚さが無ければ、新品 8mm を仮に起点にする（その旨を書く）', () => {
    const f = wearForecast('tire', [t('r', '2026-01-10', 15000, null, true), t('b', '2026-12-10', 25000, 6)], pace, today)!;
    expect(f.basis).toBe('assumed_new');
    expect(wearForecastText(f)).toContain('新品の厚さを仮に置いた');
  });

  it('交換より前の記録は使わない。走行距離が無い・短い区間・減っていない・目安以下・古い記録では出さない', () => {
    // 交換前の 3mm は使わず、交換後の1件だけでは出せない
    expect(wearForecast('tire', [t('o', '2025-06-10', 10000, 3), t('r', '2026-01-10', 15000, 8, true), t('b', '2026-12-10', 25000, null)], pace, today)).toBeNull();
    expect(wearForecast('tire', [t('a', '2026-06-10', null, 7), t('b', '2026-12-10', 25000, 6)], pace, today)).toBeNull();
    expect(wearForecast('tire', [t('a', '2026-11-10', 24500, 7), t('b', '2026-12-10', 25000, 6)], pace, today)).toBeNull();
    expect(wearForecast('tire', [t('a', '2026-06-10', 20000, 6), t('b', '2026-12-10', 25000, 6)], pace, today)).toBeNull();
    expect(wearForecast('tire', [t('a', '2026-06-10', 20000, 6), t('b', '2026-12-10', 25000, 3.5)], pace, today)).toBeNull();
    expect(wearForecast('tire', [t('a', '2023-06-10', 5000, 7), t('b', '2024-06-10', 10000, 6)], pace, today)).toBeNull();
  });

  it('健康診断のタイヤの溝に、推定の一文と目安の日を付ける', () => {
    const item = vehicleHealthReport({
      today,
      deadlines: [],
      oil: null,
      filter: null,
      consumables: [],
      wearChecks: [t('a', '2026-06-10', 20000, 7), t('b', '2026-12-10', 25000, 6)],
      fuelTrend: null,
      wearPace: pace,
    }).items.find((i) => i.label === 'タイヤの溝')!;
    expect(item.level).toBe('ok');
    expect(item.message).toContain('走行距離から推定すると');
    expect(item.dueOn).toBeTruthy();
  });

  it('予測で目安に届く14日前から1回だけ知らせる', () => {
    // 5,000km で 6mm → 4.5mm（1,000km あたり 0.3mm）。残り 0.5mm ≒ 1,667km。1日 150km のペースで約12日後
    const fast = { readings: [{ date: '2026-11-10', odoKm: 20500 }, { date: '2026-12-10', odoKm: 25000 }], annualKmEstimate: 10000 };
    const checks = [t('a', '2026-06-10', 20000, 6), t('b', '2026-12-10', 25000, 4.5)];
    const base = { vehicleName: 'ノート', today, checks, sentKeys: new Set<string>(), pace: fast };
    const r = wearNotifications(base);
    expect(r.map((n) => n.keys[0])).toEqual(['wear-forecast:tire:b:w2']);
    expect(r[0].title).toBe('ノート：タイヤの溝が目安に近づいています（推定）');
    expect(wearNotifications({ ...base, sentKeys: new Set(['wear-forecast:tire:b:w2']) })).toEqual([]);
    expect(wearNotifications({ ...base, pace: undefined })).toEqual([]);
  });
});
