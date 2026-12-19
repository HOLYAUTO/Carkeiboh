import { describe, expect, it } from 'vitest';
import {
  applicableConsumables,
  consumableStates,
  DEFAULT_CONSUMABLE_INTERVALS,
  type ConsumableInput,
} from '../../supabase/functions/_shared/domain/consumables.ts';
import { DEFAULT_REMINDER_SETTINGS, pendingNotifications, type ReminderInput } from '../../supabase/functions/_shared/domain/reminders.ts';
import { buildVehicleState, vehicleNotifications, type VehicleData } from '../../supabase/functions/_shared/domain/vehicle.ts';

const readings = [
  { date: '2026-01-01', odoKm: 30000 },
  { date: '2026-07-01', odoKm: 33620 },
];

function input(partial: Partial<ConsumableInput>): ConsumableInput {
  return { items: ['wiper', 'air_filter', 'tire_pressure', 'coolant'], records: [], settings: [], readings, annualKmEstimate: 7300, today: '2026-10-01', ...partial };
}

describe('消耗品の品目', () => {
  it('変速機・駆動方式が分からないあいだは、それに関わる品目を出さない', () => {
    const items = applicableConsumables({ transmission: null, drivetrain: null, powertrain: null });
    expect(items).not.toContain('atf');
    expect(items).not.toContain('mt_oil');
    expect(items).not.toContain('diff_oil');
    expect(items).toContain('wiper');
    expect(items).toContain('fuel_filter');
  });

  it('AT/CVT は ATフルード、MT はミッションオイル、4WD はデフオイルを出す', () => {
    expect(applicableConsumables({ transmission: 'cvt', drivetrain: '2wd', powertrain: 'gasoline' })).toContain('atf');
    const mt = applicableConsumables({ transmission: 'mt', drivetrain: '4wd', powertrain: 'diesel' });
    expect(mt).toContain('mt_oil');
    expect(mt).not.toContain('atf');
    expect(mt).toContain('diff_oil');
  });

  it('電気自動車ではエンジンの消耗品を出さない。記録がある品目は出す', () => {
    const ev = applicableConsumables({ transmission: 'at', drivetrain: '2wd', powertrain: 'electric' });
    expect(ev).not.toContain('air_filter');
    expect(ev).not.toContain('fuel_filter');
    expect(ev).not.toContain('atf');
    expect(applicableConsumables({ transmission: null, drivetrain: null, powertrain: 'electric' }, ['air_filter'])).toContain('air_filter');
  });
});

describe('消耗品の次回の目安', () => {
  it('記録が1件も無い品目は予測を出さない', () => {
    const [wiper] = consumableStates(input({}));
    expect(wiper.forecast).toBeNull();
    expect(wiper.interval).toEqual(DEFAULT_CONSUMABLE_INTERVALS.wiper);
  });

  it('距離と期間の早い方を目安にし、ご自身の周期があればそれを使う', () => {
    const states = consumableStates(
      input({
        records: [{ id: 'a1', item: 'air_filter', date: '2026-01-01', odoKm: 30000, action: 'replaced' }],
        settings: [{ item: 'air_filter', interval: { km: 5000, months: 24 }, source: 'maker', notify: true, reservedOn: null }],
      }),
    );
    const air = states.find((s) => s.item === 'air_filter')!;
    expect(air.source).toBe('maker');
    expect(air.forecast?.dueOdoKm).toBe(35000);
    expect(air.forecast?.dueReason).toBe('distance');
  });

  it('冷却水は補充（点検）では周期をやり直さず、空気圧は点検で周期をやり直す', () => {
    const states = consumableStates(
      input({
        records: [
          { id: 'c1', item: 'coolant', date: '2025-01-01', odoKm: 25000, action: 'replaced' },
          { id: 'c2', item: 'coolant', date: '2026-06-01', odoKm: 33000, action: 'checked' },
          { id: 't1', item: 'tire_pressure', date: '2026-09-20', odoKm: null, action: 'checked' },
        ],
      }),
    );
    const coolant = states.find((s) => s.item === 'coolant')!;
    expect(coolant.baselineId).toBe('c1');
    expect(coolant.lastRecord?.id).toBe('c2');
    expect(coolant.forecast?.dueDate).toBe('2029-01-01');
    const tire = states.find((s) => s.item === 'tire_pressure')!;
    expect(tire.baselineId).toBe('t1');
    expect(tire.forecast?.dueDate).toBe('2026-10-20');
  });

  it('点検だけで交換の記録が無い品目は予測を出さない', () => {
    const states = consumableStates(input({ records: [{ id: 'c2', item: 'coolant', date: '2026-06-01', odoKm: 33000, action: 'checked' }] }));
    const coolant = states.find((s) => s.item === 'coolant')!;
    expect(coolant.lastRecord?.id).toBe('c2');
    expect(coolant.forecast).toBeNull();
  });

  it('過ぎた予約は予約済みとして扱わない', () => {
    const settings = [{ item: 'wiper' as const, interval: { km: null, months: 12 }, source: 'user' as const, notify: true, reservedOn: '2026-09-30' }];
    expect(consumableStates(input({ settings }))[0].reservedOn).toBeNull();
    expect(consumableStates(input({ settings: [{ ...settings[0], reservedOn: '2026-10-05' }] }))[0].reservedOn).toBe('2026-10-05');
  });
});

describe('消耗品と自賠責の通知', () => {
  const base: VehicleData = {
    name: 'N-BOX',
    annualKmEstimate: 7300,
    oilInterval: { km: 5000, months: 6 },
    filterInterval: { km: 10000, months: 12 },
    settings: { ...DEFAULT_REMINDER_SETTINGS },
    oilChanges: [],
    otherReadings: readings,
    meterReplacements: [],
    deadlines: [],
    consumableRecords: [{ id: 'w1', item: 'wiper', date: '2025-10-15', odoKm: null, action: 'replaced' }],
  };

  it('消耗品は目安日の2週間前に知らせ、ホームの期限にも出す', () => {
    const sent = vehicleNotifications(base, '2026-10-01', new Set());
    expect(sent).toHaveLength(1);
    expect(sent[0].kind).toBe('consumable');
    expect(sent[0].keys).toEqual(['consumable:wiper:w1:w2']);
    expect(sent[0].title).toBe('N-BOX：ワイパーゴムの目安が近づいています');
    const state = buildVehicleState(base, '2026-10-01');
    expect(state.upcoming.map((u) => u.label)).toContain('ワイパーゴムの目安');
  });

  it('予約済み・品目の通知オフ・消耗品の通知オフのときは知らせない', () => {
    const reserved = { ...base, consumableSettings: [{ item: 'wiper' as const, interval: { km: null, months: 12 }, source: 'user' as const, notify: true, reservedOn: '2026-10-10' }] };
    expect(vehicleNotifications(reserved, '2026-10-01', new Set())).toHaveLength(0);
    expect(buildVehicleState(reserved, '2026-10-01').upcoming.map((u) => u.label)).toContain('ワイパーゴム（予約済み）');
    const off = { ...base, consumableSettings: [{ ...reserved.consumableSettings[0], reservedOn: null, notify: false }] };
    expect(vehicleNotifications(off, '2026-10-01', new Set())).toHaveLength(0);
    expect(vehicleNotifications({ ...base, settings: { ...base.settings, consumable: false } }, '2026-10-01', new Set())).toHaveLength(0);
  });

  it('周期の短い空気圧の点検は当日だけ知らせる', () => {
    const tire = { ...base, consumableRecords: [{ id: 't1', item: 'tire_pressure' as const, date: '2026-09-01', odoKm: null, action: 'checked' as const }] };
    expect(vehicleNotifications(tire, '2026-09-20', new Set())).toHaveLength(0);
    const due = vehicleNotifications(tire, '2026-10-01', new Set());
    expect(due.map((n) => n.keys).flat()).toEqual(['consumable:tire_pressure:t1:d0']);
  });

  it('自賠責は自動車保険と同じ時期に、保険の通知の設定で知らせる', () => {
    const r: ReminderInput = {
      vehicleName: 'N-BOX',
      today: '2027-02-01',
      settings: { ...DEFAULT_REMINDER_SETTINGS },
      oil: null,
      filter: null,
      deadlines: [{ id: 'j1', kind: 'compulsory_insurance', dueOn: '2027-04-01' }],
      sentKeys: new Set(),
    };
    const sent = pendingNotifications(r);
    expect(sent).toHaveLength(1);
    expect(sent[0].keys).toEqual(['compulsory_insurance:j1:m2']);
    expect(sent[0].kind).toBe('insurance');
    expect(sent[0].title).toBe('N-BOX：自賠責保険の満期まであと59日');
    expect(pendingNotifications({ ...r, settings: { ...r.settings, insurance: false } })).toHaveLength(0);
  });
});
