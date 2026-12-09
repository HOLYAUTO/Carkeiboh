import { describe, expect, it } from 'vitest';
import { birthdayCelebration, isValidMonthDay, latestMileageMilestone, vehicleCelebrations } from '../../supabase/functions/_shared/domain/celebrations.ts';

const base = { vehicleName: 'ワゴン', deliveredOn: null, readings: [], unit: 'km' as const };

describe('お祝い・記念日', () => {
  it('誕生日はその日だけ。2月29日はうるう年でなければ2月28日', () => {
    expect(birthdayCelebration('12-08', '2026-12-08')?.key).toBe('celebration:birthday:2026');
    expect(birthdayCelebration('12-09', '2026-12-08')).toBeNull();
    expect(birthdayCelebration('02-29', '2027-02-28')).not.toBeNull();
    expect(birthdayCelebration('02-29', '2028-02-28')).toBeNull();
    expect(birthdayCelebration('02-29', '2028-02-29')).not.toBeNull();
    expect(birthdayCelebration(null, '2026-12-08')).toBeNull();
  });

  it('月日の形を確かめる', () => {
    expect(isValidMonthDay('02-29')).toBe(true);
    expect(isValidMonthDay('02-30')).toBe(false);
    expect(isValidMonthDay('13-01')).toBe(false);
    expect(isValidMonthDay('4-1')).toBe(false);
  });

  it('納車記念日は1年目から、その日だけ', () => {
    expect(vehicleCelebrations({ ...base, today: '2026-12-08', deliveredOn: '2023-12-08' })).toEqual([
      expect.objectContaining({ kind: 'delivery_anniversary', key: 'celebration:delivery:2026', title: 'ワゴンの納車3周年です' }),
    ]);
    expect(vehicleCelebrations({ ...base, today: '2026-12-08', deliveredOn: '2026-12-08' })).toEqual([]);
    expect(vehicleCelebrations({ ...base, today: '2026-12-09', deliveredOn: '2023-12-08' })).toEqual([]);
  });

  it('走行距離の節目は、直近7日の記録で越えたときだけ。最初の記録では祝わない', () => {
    const readings = [
      { date: '2026-11-01', odoKm: 29500 },
      { date: '2026-12-05', odoKm: 30100 },
    ];
    expect(latestMileageMilestone(readings, 'km', '2026-12-08')).toEqual({ value: 30000, date: '2026-12-05' });
    expect(latestMileageMilestone(readings, 'km', '2026-12-20')).toBeNull();
    expect(latestMileageMilestone([{ date: '2026-12-05', odoKm: 30100 }], 'km', '2026-12-08')).toBeNull();
    const c = vehicleCelebrations({ ...base, today: '2026-12-08', readings });
    expect(c[0]).toMatchObject({ kind: 'mileage', key: 'celebration:mileage:km:30000', title: 'ワゴンの走行距離が30,000kmに届きました' });
  });

  it('mile の車両は mile の節目で祝う', () => {
    // 10,000mile = 16,093km
    const readings = [
      { date: '2026-12-01', odoKm: 16000 },
      { date: '2026-12-06', odoKm: 16200 },
    ];
    expect(latestMileageMilestone(readings, 'mile', '2026-12-08')?.value).toBe(10000);
  });
});
