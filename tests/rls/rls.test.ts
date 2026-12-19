/**
 * 行単位のアクセス制御（RLS）の試験。「他人のデータが読めない」ことを確かめる。
 * scripts/test-rls.sh から RLS_DATABASE_URL を渡して実行する。
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.RLS_DATABASE_URL;
const pool = url ? new pg.Pool({ connectionString: url }) : null;

/** 指定の利用者としてトランザクション内で実行し、最後に必ずロールバックする */
async function asUser<T>(userId: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool!.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${userId ? 'authenticated' : 'anon'}`);
    await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? '']);
    return await fn(c);
  } finally {
    await c.query('rollback');
    c.release();
  }
}

/** 管理者（service_role 相当）として確定させる */
async function asAdmin(sql: string, params: unknown[] = []) {
  const c = await pool!.connect();
  try {
    return await c.query(sql, params);
  } finally {
    c.release();
  }
}

/** 失敗するはずのクエリ。セーブポイントで包み、同じトランザクションで後続のクエリを続けられるようにする */
async function expectFail(c: pg.PoolClient, run: () => Promise<unknown>, pattern: RegExp) {
  await c.query('savepoint expect_fail');
  await expect(run()).rejects.toThrow(pattern);
  await c.query('rollback to savepoint expect_fail');
}

const alice = randomUUID();
const bob = randomUUID();
let aliceVehicle = '';
let bobVehicle = '';
let aliceLedraOil = '';
let bobManualOil = '';

describe.skipIf(!pool)('RLS', () => {
  beforeAll(async () => {
    await asAdmin(`insert into auth.users (id, email) values ($1, 'alice@example.com'), ($2, 'bob@example.com')`, [alice, bob]);
    const v = await asAdmin(
      `insert into public.vehicles (user_id, name, annual_km_estimate, oil_interval_km, oil_interval_months)
       values ($1, 'アリスの車', 8000, 5000, 6), ($2, 'ボブの車', 10000, 5000, 6)
       returning id, user_id`,
      [alice, bob],
    );
    aliceVehicle = v.rows.find((r) => r.user_id === alice).id;
    bobVehicle = v.rows.find((r) => r.user_id === bob).id;

    const link = await asAdmin(
      `insert into public.ledra_links (vehicle_id, user_id, ledra_link_id, consent, consented_at)
       values ($1, $2, 'lnk_alice', '{}'::jsonb, now()) returning id`,
      [aliceVehicle, alice],
    );
    const ledra = await asAdmin(
      `insert into public.oil_changes (vehicle_id, user_id, performed_on, odo_km, source, ledra_link_id, ledra_record_id, shop_name)
       values ($1, $2, '2026-10-01', 41000, 'ledra', $3, 'rec_1', 'たにぐち自動車') returning id`,
      [aliceVehicle, alice, link.rows[0].id],
    );
    aliceLedraOil = ledra.rows[0].id;
    const manual = await asAdmin(
      `insert into public.oil_changes (vehicle_id, user_id, performed_on, odo_km) values ($1, $2, '2026-09-01', 30000) returning id`,
      [bobVehicle, bob],
    );
    bobManualOil = manual.rows[0].id;
    await asAdmin(
      `insert into public.expenses (vehicle_id, user_id, spent_on, category, amount_yen) values ($1, $2, '2026-10-01', 'fuel', 5000)`,
      [bobVehicle, bob],
    );
    await asAdmin(
      `insert into public.notification_log (vehicle_id, user_id, key, title, body) values ($1, $2, 'oil:x:m1', 't', 'b')`,
      [bobVehicle, bob],
    );
  });

  afterAll(async () => {
    await asAdmin(`delete from auth.users where id = any($1)`, [[alice, bob]]);
    await pool?.end();
  });

  it('新規登録でプロフィールが作られる', async () => {
    const r = await asAdmin(`select plan from public.profiles where id = $1`, [alice]);
    expect(r.rows).toEqual([{ plan: 'free' }]);
  });

  it('他人の車両・記録・支出・通知・連携は1件も見えない', async () => {
    await asUser(alice, async (c) => {
      for (const t of ['vehicles', 'oil_changes', 'expenses', 'notification_log', 'ledra_links', 'odometer_points', 'profiles']) {
        const col = t === 'profiles' ? 'id' : 'user_id';
        const r = await c.query(`select ${col}::text as owner from public.${t}`);
        expect(r.rows.every((row) => row.owner === alice), t).toBe(true);
      }
      const v = await c.query(`select id from public.vehicles`);
      expect(v.rows.map((r) => r.id)).toEqual([aliceVehicle]);
    });
  });

  it('未ログインでは何も読めない', async () => {
    await asUser(null, async (c) => {
      await expectFail(c, () => c.query(`select * from public.vehicles`), /permission denied/);
    });
  });

  it('他人の行は更新・削除できない（0件になる）', async () => {
    await asUser(alice, async (c) => {
      const u = await c.query(`update public.vehicles set name = '乗っ取り' where id = $1`, [bobVehicle]);
      expect(u.rowCount).toBe(0);
      const d = await c.query(`delete from public.oil_changes where id = $1`, [bobManualOil]);
      expect(d.rowCount).toBe(0);
    });
    const r = await asAdmin(`select name from public.vehicles where id = $1`, [bobVehicle]);
    expect(r.rows[0].name).toBe('ボブの車');
  });

  it('他人の車両に記録を付けられない', async () => {
    await asUser(alice, async (c) => {
      await expectFail(c, () => 
        c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-10-01', 'fuel', 100)`, [bobVehicle]),
        /violates foreign key constraint|row-level security/,
      );
    });
    await asUser(alice, async (c) => {
      await expectFail(c, () => 
        c.query(`insert into public.expenses (vehicle_id, user_id, spent_on, category, amount_yen) values ($1, $2, '2026-10-01', 'fuel', 100)`, [bobVehicle, bob]),
        /row-level security/,
      );
    });
  });

  it('給油の詳細は本人の給油の記録にだけ付けられ、値の範囲を DB でも確かめる', async () => {
    await asUser(alice, async (c) => {
      const ok = await c.query(
        `insert into public.expenses (vehicle_id, spent_on, category, amount_yen, odo_km, fuel_liters, fuel_unit_price, fuel_type, fuel_price_basis, fuel_full_tank)
         values ($1, '2026-11-01', 'fuel', 5529, 41200, 32.15, 172.0, 'regular', 'tax_included', true) returning fuel_liters`,
        [aliceVehicle],
      );
      expect(Number(ok.rows[0].fuel_liters)).toBe(32.15);
      // 給油以外の項目には付けられない
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, fuel_liters) values ($1, '2026-11-01', 'maintenance', 100, 10)`, [aliceVehicle]),
        /expenses_fuel_details_only_for_fuel/,
      );
      // 単価には税込か税抜かが要る
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, fuel_unit_price) values ($1, '2026-11-01', 'fuel', 100, 172)`, [aliceVehicle]),
        /expenses_fuel_price_basis_required/,
      );
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, fuel_type) values ($1, '2026-11-01', 'fuel', 100, 'gasoline')`, [aliceVehicle]),
        /check constraint/,
      );
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, fuel_liters) values ($1, '2026-11-01', 'fuel', 100, 0)`, [aliceVehicle]),
        /check constraint/,
      );
    });
  });

  it('ローンの利息は、ローン・リースの支出のローンにだけ、金額の範囲で付けられる', async () => {
    await asUser(alice, async (c) => {
      const ok = await c.query(
        `insert into public.expenses (vehicle_id, spent_on, category, amount_yen, loan_kind, interest_yen) values ($1, '2026-11-27', 'loan_lease', 30000, 'loan', 1200) returning interest_yen`,
        [aliceVehicle],
      );
      expect(ok.rows[0].interest_yen).toBe(1200);
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, loan_kind) values ($1, '2026-11-27', 'fuel', 100, 'loan')`, [aliceVehicle]),
        /expenses_loan_only_for_loan_lease/,
      );
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, loan_kind, interest_yen) values ($1, '2026-11-27', 'loan_lease', 100, 'lease', 10)`, [aliceVehicle]),
        /expenses_interest_only_for_loan/,
      );
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, loan_kind, interest_yen) values ($1, '2026-11-27', 'loan_lease', 100, 'loan', 101)`, [aliceVehicle]),
        /expenses_interest_within_amount/,
      );
    });
  });

  it('かけ（後払い）の税抜の金額と、消費税のかからない分を DB でも確かめる', async () => {
    await asUser(alice, async (c) => {
      const ok = await c.query(
        `insert into public.expenses (vehicle_id, spent_on, category, amount_yen, on_account, entered_amount_yen, exempt_yen)
         values ($1, '2026-11-01', 'shaken', 85000, true, 80000, 30000) returning on_account`,
        [aliceVehicle],
      );
      expect(ok.rows[0].on_account).toBe(true);
      const def = await c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-11-01', 'other', 100) returning on_account`, [aliceVehicle]);
      expect(def.rows[0].on_account).toBe(false);
      // 税抜の金額は、かけのときだけ・税込より大きくできない・給油には使わない
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, entered_amount_yen) values ($1, '2026-11-01', 'other', 1100, 1000)`, [aliceVehicle]),
        /expenses_entered_amount_on_account/,
      );
      await expectFail(
        c,
        () =>
          c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, on_account, entered_amount_yen) values ($1, '2026-11-01', 'other', 1000, true, 1100)`, [
            aliceVehicle,
          ]),
        /expenses_entered_amount_on_account/,
      );
      await expectFail(
        c,
        () =>
          c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, on_account, entered_amount_yen) values ($1, '2026-11-01', 'fuel', 1100, true, 1000)`, [
            aliceVehicle,
          ]),
        /expenses_entered_amount_on_account/,
      );
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, exempt_yen) values ($1, '2026-11-01', 'shaken', 1000, 1001)`, [aliceVehicle]),
        /expenses_exempt_within_amount/,
      );
      // 仕事で使う割合は 0〜100%
      const u = await c.query(`update public.vehicles set business_use_percent = 60 where id = $1`, [aliceVehicle]);
      expect(u.rowCount).toBe(1);
      await expectFail(c, () => c.query(`update public.vehicles set business_use_percent = 101 where id = $1`, [aliceVehicle]), /check constraint/);
      await c.query(`update public.vehicles set business_use_percent = null where id = $1`, [aliceVehicle]);
    });
    // 他人の車両の割合は変えられない
    await asUser(alice, async (c) => {
      const u = await c.query(`update public.vehicles set business_use_percent = 10 where id = $1`, [bobVehicle]);
      expect(u.rowCount).toBe(0);
    });
  });

  it('車検証の項目（種別・排気量・初度登録・燃料・車両重量）は本人だけが入れられ、値を DB でも確かめる', async () => {
    await asUser(alice, async (c) => {
      const ok = await c.query(
        `update public.vehicles set vehicle_class = 'standard', displacement_cc = 1496, first_registered_on = '2020-06-01', powertrain = 'hybrid', vehicle_weight_kg = 1180 where id = $1`,
        [aliceVehicle],
      );
      expect(ok.rowCount).toBe(1);
      await expectFail(c, () => c.query(`update public.vehicles set vehicle_class = 'truck' where id = $1`, [aliceVehicle]), /check constraint/);
      await expectFail(c, () => c.query(`update public.vehicles set powertrain = 'steam' where id = $1`, [aliceVehicle]), /check constraint/);
      await expectFail(c, () => c.query(`update public.vehicles set first_registered_on = '2020-06-15' where id = $1`, [aliceVehicle]), /check constraint/);
      await expectFail(c, () => c.query(`update public.vehicles set displacement_cc = 0 where id = $1`, [aliceVehicle]), /check constraint/);
      const other = await c.query(`update public.vehicles set displacement_cc = 660 where id = $1`, [bobVehicle]);
      expect(other.rowCount).toBe(0);
      await c.query(
        `update public.vehicles set vehicle_class = null, displacement_cc = null, first_registered_on = null, powertrain = null, vehicle_weight_kg = null where id = $1`,
        [aliceVehicle],
      );
    });
  });

  it('車検証の記載内容（所有者・使用者を含む）は本人だけが読み書きでき、他人のものは見えない', async () => {
    // 本人は作れる。値の範囲を DB でも確かめる（このブロックの変更は最後に戻る）
    await asUser(alice, async (c) => {
      const ins = await c.query(
        `insert into public.vehicle_certificates (vehicle_id, registration_number, owner_name, expires_on) values ($1, '品川 300 あ 12-34', '山田太郎', '2027-06-30') returning user_id`,
        [aliceVehicle],
      );
      expect(ins.rows[0].user_id).toBe(alice);
      const u = await c.query(`update public.vehicles set usage = 'passenger', business_class = 'private', seating_capacity = 5, gross_weight_kg = 1455 where id = $1`, [aliceVehicle]);
      expect(u.rowCount).toBe(1);
      await expectFail(c, () => c.query(`update public.vehicles set usage = 'truck' where id = $1`, [aliceVehicle]), /check constraint/);
      await expectFail(c, () => c.query(`update public.vehicles set business_class = 'rental' where id = $1`, [aliceVehicle]), /check constraint/);
      // 他人の車両には作れない
      await expectFail(c, () => c.query(`insert into public.vehicle_certificates (vehicle_id, owner_name) values ($1, 'x')`, [bobVehicle]), /violates|policy|foreign key/);
    });
    // 本人の車検証を他人は読めず、変えられない
    await asAdmin(
      `insert into public.vehicle_certificates (vehicle_id, user_id, owner_name, owner_address) values ($1, $2, '山田太郎', '東京都千代田区1-1')`,
      [aliceVehicle, alice],
    );
    try {
      await asUser(bob, async (c) => {
        expect((await c.query(`select * from public.vehicle_certificates`)).rows).toHaveLength(0);
        expect((await c.query(`update public.vehicle_certificates set owner_name = 'x' where vehicle_id = $1`, [aliceVehicle])).rowCount).toBe(0);
        expect((await c.query(`delete from public.vehicle_certificates where vehicle_id = $1`, [aliceVehicle])).rowCount).toBe(0);
      });
      await asUser(alice, async (c) => {
        const r = await c.query(`select owner_name from public.vehicle_certificates where vehicle_id = $1`, [aliceVehicle]);
        expect(r.rows[0].owner_name).toBe('山田太郎');
      });
    } finally {
      await asAdmin(`delete from public.vehicle_certificates where vehicle_id = $1`, [aliceVehicle]);
    }
  });

  it('利用記録は2年を過ぎたら消せる。利用者は消す処理を呼べない', async () => {
    const insert = (finished: string) =>
      asAdmin(
        `insert into public.input_sessions (user_id, kind, mode, method, outcome, opened_at, finished_at)
         values ($1, 'fuel', 'new', 'manual', 'abandoned', $2::timestamptz, $2::timestamptz) returning id`,
        [alice, finished],
      );
    const old = (await insert(new Date(Date.now() - 3 * 365 * 86_400_000).toISOString())).rows[0].id;
    const recent = (await insert(new Date().toISOString())).rows[0].id;
    try {
      for (const who of [alice, null]) {
        await asUser(who, async (c) => {
          await expectFail(c, () => c.query(`select public.purge_old_usage_logs()`), /permission denied/);
        });
      }
      const res = await asAdmin(`select public.purge_old_usage_logs() as r`);
      expect(res.rows[0].r.input_sessions).toBeGreaterThanOrEqual(1);
      const left = await asAdmin(`select id from public.input_sessions where id = any($1)`, [[old, recent]]);
      expect(left.rows.map((r) => r.id)).toEqual([recent]);
    } finally {
      await asAdmin(`delete from public.input_sessions where id = any($1)`, [[old, recent]]);
    }
  });

  it('ガソリンスタンドの場所の控えは、利用者からは読み書きできない（サーバーだけが使う）', async () => {
    await asAdmin(`insert into public.fuel_station_tiles (tile, stations) values ('694_2709', '[]') on conflict do nothing`);
    try {
      for (const who of [alice, null]) {
        await asUser(who, async (c) => {
          await expectFail(c, () => c.query(`select * from public.fuel_station_tiles`), /permission denied/);
          await expectFail(c, () => c.query(`insert into public.fuel_station_tiles (tile) values ('1_1')`), /permission denied/);
        });
      }
      await expect(asAdmin(`insert into public.fuel_station_tiles (tile) values ('bad tile')`)).rejects.toThrow(/check constraint/);
    } finally {
      await asAdmin(`delete from public.fuel_station_tiles where tile = '694_2709'`);
    }
  });

  it('決まった支出：本人だけが登録・記録でき、同じ回は二度記録できない', async () => {
    await asUser(alice, async (c) => {
      const r = await c.query(
        `insert into public.recurring_expenses (vehicle_id, category, amount_yen, frequency, day_of_month, starts_on) values ($1, 'parking_toll', 15000, 'monthly', 27, '2026-08-01') returning id`,
        [aliceVehicle],
      );
      const id = r.rows[0].id;
      const rec = await c.query(`select public.handle_recurring_expense($1, '2026-10-27', true) as expense_id`, [id]);
      const expense = await c.query(`select amount_yen, category, spent_on::text from public.expenses where id = $1`, [rec.rows[0].expense_id]);
      expect(expense.rows[0]).toEqual({ amount_yen: 15000, category: 'parking_toll', spent_on: '2026-10-27' });
      // 同じ回はもう記録できない（支出も作られない）
      await expectFail(c, () => c.query(`select public.handle_recurring_expense($1, '2026-10-27', true)`, [id]), /duplicate key/);
      const skip = await c.query(`select public.handle_recurring_expense($1, '2026-09-27', false) as expense_id`, [id]);
      expect(skip.rows[0].expense_id).toBeNull();
      const occ = await c.query(`select due_on::text, status from public.recurring_expense_occurrences where recurring_id = $1 order by due_on`, [id]);
      expect(occ.rows).toEqual([
        { due_on: '2026-09-27', status: 'skipped' },
        { due_on: '2026-10-27', status: 'recorded' },
      ]);
      // 金額なしは自動車税だけ。毎年なら月が要る
      await expectFail(
        c,
        () => c.query(`insert into public.recurring_expenses (vehicle_id, category, frequency, day_of_month) values ($1, 'insurance', 'monthly', 1)`, [aliceVehicle]),
        /check constraint/,
      );
      await expectFail(
        c,
        () => c.query(`insert into public.recurring_expenses (vehicle_id, category, amount_yen, frequency, day_of_month) values ($1, 'insurance', 1, 'yearly', 1)`, [aliceVehicle]),
        /check constraint/,
      );
      const tax = await c.query(
        `insert into public.recurring_expenses (vehicle_id, category, frequency, month_of_year, day_of_month) values ($1, 'car_tax', 'yearly', 5, 31) returning amount_yen`,
        [aliceVehicle],
      );
      expect(tax.rows[0].amount_yen).toBeNull();
      // 他人の車両には作れない
      await expectFail(
        c,
        () => c.query(`insert into public.recurring_expenses (vehicle_id, category, amount_yen, frequency, day_of_month) values ($1, 'other', 1, 'monthly', 1)`, [bobVehicle]),
        /violates|policy|foreign key/,
      );
    });
    // 他人の登録は見えず、記録もできない
    const rule = await asAdmin(
      `insert into public.recurring_expenses (vehicle_id, user_id, category, amount_yen, frequency, day_of_month) values ($1, $2, 'other', 1000, 'monthly', 1) returning id`,
      [aliceVehicle, alice],
    );
    try {
      await asUser(bob, async (c) => {
        expect((await c.query(`select * from public.recurring_expenses`)).rows).toHaveLength(0);
        await expectFail(c, () => c.query(`select public.handle_recurring_expense($1, '2026-10-01', true)`, [rule.rows[0].id]), /recurring_not_found/);
      });
    } finally {
      await asAdmin(`delete from public.recurring_expenses where id = $1`, [rule.rows[0].id]);
    }
  });

  it('整備工場（Ledra）から来た支出は、本人も作れず・変えられず・消せない（読むだけ）', async () => {
    const ins = await asAdmin(
      `insert into public.expenses (vehicle_id, user_id, spent_on, category, amount_yen, exempt_yen, source, ledra_record_id) values ($1, $2, '2026-11-20', 'shaken', 98450, 32650, 'ledra', 's1') returning id`,
      [aliceVehicle, alice],
    );
    const id = ins.rows[0].id;
    try {
      await asUser(alice, async (c) => {
        const r = await c.query(`select amount_yen, source from public.expenses where id = $1`, [id]);
        expect(r.rows[0]).toEqual({ amount_yen: 98450, source: 'ledra' });
        expect((await c.query(`update public.expenses set amount_yen = 1 where id = $1`, [id])).rowCount).toBe(0);
        expect((await c.query(`delete from public.expenses where id = $1`, [id])).rowCount).toBe(0);
        await expectFail(
          c,
          () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, source, ledra_record_id) values ($1, '2026-11-20', 'shaken', 1, 'ledra', 'x')`, [aliceVehicle]),
          /row-level security/,
        );
        // 自分の支出を Ledra のものに書き換えることもできない
        const own = await c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-11-20', 'other', 100) returning id`, [aliceVehicle]);
        await expectFail(c, () => c.query(`update public.expenses set source = 'ledra', ledra_record_id = 'y' where id = $1`, [own.rows[0].id]), /row-level security/);
      });
      // 同じ車両で同じ記録は1件だけ
      await expect(
        asAdmin(
          `insert into public.expenses (vehicle_id, user_id, spent_on, category, amount_yen, source, ledra_record_id) values ($1, $2, '2026-11-20', 'shaken', 1, 'ledra', 's1')`,
          [aliceVehicle, alice],
        ),
      ).rejects.toThrow(/expenses_ledra_record_unique/);
    } finally {
      await asAdmin(`delete from public.expenses where id = $1`, [id]);
    }
  });

  it('消耗品の記録と周期：本人だけが読み書きでき、他人の車両には付けられない', async () => {
    await asUser(alice, async (c) => {
      await c.query(
        `insert into public.consumable_records (vehicle_id, item, performed_on, odo_km, action, measured_front_kpa, measured_rear_kpa)
         values ($1, 'tire_pressure', '2026-11-01', 42000, 'checked', 230, 220)`,
        [aliceVehicle],
      );
      await c.query(`insert into public.consumable_settings (vehicle_id, item, interval_months, interval_source) values ($1, 'wiper', 12, 'maker')`, [aliceVehicle]);
      const own = await c.query(`select count(*)::int as n from public.consumable_records where vehicle_id = $1`, [aliceVehicle]);
      expect(own.rows[0].n).toBe(1);
      // 消耗品の記録の走行距離もペースの計算に使う
      const points = await c.query(`select count(*)::int as n from public.odometer_points where vehicle_id = $1 and source = 'consumable'`, [aliceVehicle]);
      expect(points.rows[0].n).toBe(1);
      await expectFail(c, () => c.query(`insert into public.consumable_records (vehicle_id, item, performed_on) values ($1, 'wiper', '2026-11-01')`, [bobVehicle]), /row-level security|foreign key/);
      await expectFail(c, () => c.query(`insert into public.consumable_records (vehicle_id, item, performed_on) values ($1, 'spark_plug', '2026-11-01')`, [aliceVehicle]), /check constraint/);
      // 周期は距離か期間のどちらかが要る
      await expectFail(c, () => c.query(`insert into public.consumable_settings (vehicle_id, item) values ($1, 'battery')`, [aliceVehicle]), /check constraint/);
    });
    await asUser(bob, async (c) => {
      const r = await c.query(`select count(*)::int as n from public.consumable_records`);
      const s = await c.query(`select count(*)::int as n from public.consumable_settings`);
      expect(r.rows[0].n + s.rows[0].n).toBe(0);
    });
  });

  it('タイヤの保管：本人だけが読み書きでき、他人の車両には付けられず、値を DB でも確かめる', async () => {
    await asUser(alice, async (c) => {
      await c.query(
        `insert into public.tire_storages (vehicle_id, season, storage_place, stored_on, tire_count, tread_mm)
         values ($1, 'summer', 'たにぐち自動車', '2026-12-01', 4, 5.5)`,
        [aliceVehicle],
      );
      const own = await c.query(`select count(*)::int as n from public.tire_storages where vehicle_id = $1`, [aliceVehicle]);
      expect(own.rows[0].n).toBe(1);
      await expectFail(c, () => c.query(`insert into public.tire_storages (vehicle_id, storage_place, stored_on) values ($1, '店', '2026-12-01')`, [bobVehicle]), /row-level security|foreign key/);
      await expectFail(c, () => c.query(`insert into public.tire_storages (vehicle_id, storage_place, stored_on, tire_count) values ($1, '店', '2026-12-01', 9)`, [aliceVehicle]), /check constraint/);
      await expectFail(c, () => c.query(`insert into public.tire_storages (vehicle_id, storage_place, stored_on) values ($1, '  ', '2026-12-01')`, [aliceVehicle]), /check constraint/);
      await expectFail(
        c,
        () => c.query(`insert into public.tire_storages (vehicle_id, storage_place, stored_on, returned_on) values ($1, '店', '2026-12-01', '2026-11-01')`, [aliceVehicle]),
        /check constraint/,
      );
    });
    await asUser(bob, async (c) => {
      await c.query(`insert into public.tire_storages (vehicle_id, storage_place, stored_on) values ($1, 'ボブの家', '2026-12-01')`, [bobVehicle]);
      const r = await c.query(`select storage_place from public.tire_storages`);
      expect(r.rows.map((x) => x.storage_place)).toEqual(['ボブの家']);
    });
  });

  it('リコール：届け出はだれでも読めるが書けない。確かめた記録は本人のクルマだけに付けられる', async () => {
    await asAdmin(
      `insert into public.recalls (id, kind, status, notified_on, model_codes, frames, vin_ranges, source_url)
       values ('jidosha08_hh_000001', 'recall', 'parsed', '2026-12-01', '{DAA-MK53S}', '{MK53S}', '[{"frame":"MK53S","from":1,"to":9}]', 'https://www.mlit.go.jp/x.html')`,
    );
    await asUser(null, async (c) => {
      await expectFail(c, () => c.query(`select count(*) from public.recalls`), /permission denied/);
    });
    await asUser(alice, async (c) => {
      const r = await c.query(`select count(*)::int as n from public.recalls where model_codes @> '{DAA-MK53S}'`);
      expect(r.rows[0].n).toBe(1);
      await expectFail(c, () => c.query(`insert into public.recalls (id, source_url) values ('jidosha08_hh_000002', 'x')`), /permission denied/);
      await expectFail(c, () => c.query(`update public.recalls set part = 'x'`), /permission denied/);
      await c.query(`insert into public.vehicle_recall_statuses (vehicle_id, recall_id, status) values ($1, 'jidosha08_hh_000001', 'done')`, [aliceVehicle]);
      await c.query(`update public.vehicle_recall_statuses set status = 'not_applicable' where vehicle_id = $1`, [aliceVehicle]);
      await expectFail(
        c,
        () => c.query(`insert into public.vehicle_recall_statuses (vehicle_id, recall_id, status) values ($1, 'jidosha08_hh_000001', 'done')`, [bobVehicle]),
        /row-level security/,
      );
      await expectFail(
        c,
        () => c.query(`insert into public.vehicle_recall_statuses (vehicle_id, recall_id, status) values ($1, 'jidosha08_hh_000001', 'fixed')`, [aliceVehicle]),
        /check constraint|duplicate key/,
      );
    });
    await asUser(bob, async (c) => {
      const r = await c.query(`select count(*)::int as n from public.vehicle_recall_statuses`);
      expect(r.rows[0].n).toBe(0);
      const d = await c.query(`delete from public.vehicle_recall_statuses`);
      expect(d.rowCount).toBe(0);
    });
  });

  it('ガソリンスタンドの取り込み：Overpass の返事を区画ごとに入れ、時間切れの返事は0件としてためない。利用者は呼べない', async () => {
    const body = {
      elements: [
        { type: 'node', id: 1, lat: 35.7012, lon: 139.7512, tags: { name: 'ENEOS テスト' } },
        { type: 'way', id: 2, center: { lat: 35.7013, lon: 139.7514 }, tags: { brand: '出光' } },
        { type: 'node', id: 3, lat: 35.9, lon: 139.1 },
        // 大区画の外（隣の大区画の分）は入れない
        { type: 'node', id: 4, lat: 36.0, lon: 139.5, tags: { name: '境の上' } },
      ],
    };
    const n = await asAdmin(`select public.fuel_station_store_cell('35_139', $1::jsonb) as n`, [JSON.stringify(body)]);
    expect(n.rows[0].n).toBe(3);
    const t = await asAdmin(`select stations from public.fuel_station_tiles where tile = '714_2795'`);
    expect(t.rows[0].stations.map((s: { name: string }) => s.name)).toEqual(['ENEOS テスト', '出光']);
    const cell = await asAdmin(`select station_count, imported_at is not null as done from public.fuel_station_import_cells where cell = '35_139'`);
    expect(cell.rows[0]).toEqual({ station_count: 3, done: true });
    await expect(
      asAdmin(`select public.fuel_station_store_cell('35_139', $1::jsonb)`, [JSON.stringify({ elements: [], remark: 'runtime error: Query timed out' })]),
    ).rejects.toThrow(/timed out/);
    // 失敗しても、前に入れた区画は残る
    const kept = await asAdmin(`select count(*)::int as n from public.fuel_station_tiles where tile = '714_2795'`);
    expect(kept.rows[0].n).toBe(1);
    await asUser(alice, async (c) => {
      await expectFail(c, () => c.query(`select public.fuel_station_store_cell('35_139', '{"elements":[]}'::jsonb)`), /permission denied/);
      await expectFail(c, () => c.query(`select * from public.fuel_station_import_cells`), /permission denied/);
    });
  });

  it('お祝いの設定（誕生日の月日・通知）は本人だけが読み書きでき、月日の形を DB でも確かめる', async () => {
    await asUser(alice, async (c) => {
      await c.query(`insert into public.celebration_settings (birthday_md, notify) values ('12-08', false)`);
      const own = await c.query(`select birthday_md, notify from public.celebration_settings`);
      expect(own.rows).toEqual([{ birthday_md: '12-08', notify: false }]);
      await expectFail(c, () => c.query(`update public.celebration_settings set birthday_md = '13-01'`), /check constraint/);
      await expectFail(c, () => c.query(`insert into public.celebration_settings (user_id, birthday_md) values ($1, '01-01')`, [bob]), /row-level security/);
      await c.query(`update public.vehicles set delivered_on = '2023-12-08' where id = $1`, [aliceVehicle]);
    });
    await asUser(bob, async (c) => {
      const r = await c.query(`select count(*)::int as n from public.celebration_settings`);
      expect(r.rows[0].n).toBe(0);
    });
    await asUser(null, async (c) => {
      await expectFail(c, () => c.query(`select * from public.celebration_settings`), /permission denied/);
    });
  });

  it('緊急時の連絡先：本人だけが読み書きでき、他人の車両には付けられず、電話番号の形を DB でも確かめる', async () => {
    await asUser(alice, async (c) => {
      await c.query(`insert into public.emergency_contacts (kind, name, phone) values ('road_service', 'JAF', '#8139')`);
      await c.query(`insert into public.emergency_contacts (vehicle_id, kind, name, phone, note) values ($1, 'insurance', '保険会社', '0120-000-000', '証券番号 123')`, [aliceVehicle]);
      const own = await c.query(`select count(*)::int as n from public.emergency_contacts`);
      expect(own.rows[0].n).toBe(2);
      await expectFail(c, () => c.query(`insert into public.emergency_contacts (vehicle_id, kind, name, phone) values ($1, 'insurance', '保険', '0120')`, [bobVehicle]), /row-level security|foreign key/);
      await expectFail(c, () => c.query(`insert into public.emergency_contacts (kind, name, phone) values ('road_service', 'x', 'abc')`), /check constraint/);
      await expectFail(c, () => c.query(`insert into public.emergency_contacts (kind, name, phone) values ('medical', 'x', '119')`), /check constraint/);
      await expectFail(c, () => c.query(`insert into public.emergency_contacts (user_id, kind, name, phone) values ($1, 'other', 'x', '119')`, [bob]), /row-level security/);
    });
    await asUser(bob, async (c) => {
      const r = await c.query(`select count(*)::int as n from public.emergency_contacts`);
      expect(r.rows[0].n).toBe(0);
    });
  });

  it('家族での共有：招待コードで参加し、viewer は見るだけ、editor は記録でき、共有しない情報は見えない', async () => {
    const dave = randomUUID(); // viewer
    const eve = randomUUID(); // editor
    await asAdmin(`insert into auth.users (id, email) values ($1, 'dave@example.com'), ($2, 'eve@example.com')`, [dave, eve]);
    await asAdmin(`insert into public.vehicle_certificates (vehicle_id, user_id, registration_number) values ($1, $2, '品川 300 あ 12-34') on conflict do nothing`, [aliceVehicle, alice]);
    const c = await pool!.connect();
    const as = async (userId: string) => {
      await c.query('reset role');
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    };
    try {
      await c.query('begin');
      // オーナーが招待コードを作る。コードは戻り値だけで、表にはハッシュしか無い
      await as(alice);
      const viewerInvite = (await c.query(`select * from public.create_vehicle_invite($1, 'viewer', '長男')`, [aliceVehicle])).rows[0];
      const editorInvite = (await c.query(`select * from public.create_vehicle_invite($1, 'editor', null)`, [aliceVehicle])).rows[0];
      expect(viewerInvite.code).toMatch(/^[2-9A-HJ-NP-Z]{8}$/);
      const stored = await c.query(`select code_hash from public.vehicle_invites where id = $1`, [viewerInvite.id]);
      expect(stored.rows[0].code_hash).not.toContain(viewerInvite.code);

      // 他人は招待を作れない・見えない
      await as(bob);
      await expectFail(c, () => c.query(`select * from public.create_vehicle_invite($1, 'viewer', null)`, [aliceVehicle]), /not_owner/);
      expect((await c.query(`select count(*)::int as n from public.vehicle_invites`)).rows[0].n).toBe(0);

      // オーナー自身は参加できない。参加はハイフン・小文字でもよい。2回目は使えない
      await as(alice);
      await expectFail(c, () => c.query(`select public.accept_vehicle_invite($1)`, [viewerInvite.code]), /own_vehicle/);
      await as(dave);
      const code = viewerInvite.code.toLowerCase();
      const joined = await c.query(`select public.accept_vehicle_invite($1) as id`, [`${code.slice(0, 4)}-${code.slice(4)}`]);
      expect(joined.rows[0].id).toBe(aliceVehicle);
      await as(eve);
      await expectFail(c, () => c.query(`select public.accept_vehicle_invite($1)`, [viewerInvite.code]), /invite_invalid/);
      await c.query(`select public.accept_vehicle_invite($1)`, [editorInvite.code]);

      // viewer：クルマと記録は見えるが、足せない・直せない。車検証・Ledra の連携・通知の記録は見えない
      await as(dave);
      expect((await c.query(`select name from public.vehicles`)).rows.map((r) => r.name)).toEqual(['アリスの車']);
      expect((await c.query(`select count(*)::int as n from public.oil_changes where vehicle_id = $1`, [aliceVehicle])).rows[0].n).toBeGreaterThan(0);
      for (const t of ['vehicle_certificates', 'ledra_links', 'recurring_expenses', 'notification_log', 'vehicle_invites']) {
        expect((await c.query(`select count(*)::int as n from public.${t}`)).rows[0].n, t).toBe(0);
      }
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-12-01', 'fuel', 3000)`, [aliceVehicle]),
        /row-level security/,
      );
      const vUpd = await c.query(`update public.vehicles set name = '乗っ取り' where id = $1`, [aliceVehicle]);
      expect(vUpd.rowCount).toBe(0);
      await expectFail(c, () => c.query(`insert into public.deadlines (vehicle_id, kind, due_on) values ($1, 'shaken', '2027-01-01')`, [aliceVehicle]), /row-level security|foreign key/);

      // editor：記録を足せる。持ち主はオーナー、入れた人は editor。自分の記録は直せるが、オーナーの記録は直せない
      await as(eve);
      const added = await c.query(
        `insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-12-01', 'fuel', 3000) returning id, user_id, created_by`,
        [aliceVehicle],
      );
      expect(added.rows[0]).toMatchObject({ user_id: alice, created_by: eve });
      await c.query(`insert into public.odometer_readings (vehicle_id, read_on, odo_km) values ($1, '2026-12-01', 42000)`, [aliceVehicle]);
      expect((await c.query(`update public.expenses set amount_yen = 3200 where id = $1`, [added.rows[0].id])).rowCount).toBe(1);
      await as(alice);
      const own = await c.query(
        `insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-12-02', 'parking_toll', 500) returning id, created_by`,
        [aliceVehicle],
      );
      expect(own.rows[0].created_by).toBe(alice);
      await as(eve);
      expect((await c.query(`update public.expenses set amount_yen = 1 where id = $1`, [own.rows[0].id])).rowCount).toBe(0);
      expect((await c.query(`delete from public.expenses where id = $1`, [own.rows[0].id])).rowCount).toBe(0);
      // Ledra の記録は editor も直せない
      expect((await c.query(`update public.oil_changes set odo_km = 1 where id = $1`, [aliceLedraOil])).rowCount).toBe(0);
      // 権限の変更・ほかのメンバーを外すのはオーナーだけ
      await expectFail(c, () => c.query(`select public.update_vehicle_member($1, $2, 'editor', null)`, [aliceVehicle, dave]), /not_owner/);
      await expectFail(c, () => c.query(`select public.remove_vehicle_member($1, $2)`, [aliceVehicle, dave]), /not_owner/);
      // メンバーは自分の行だけ見える
      expect((await c.query(`select user_id from public.vehicle_members`)).rows.map((r) => r.user_id)).toEqual([eve]);

      // ほかの人（ボブ）からは何も見えない
      await as(bob);
      expect((await c.query(`select count(*)::int as n from public.expenses where vehicle_id = $1`, [aliceVehicle])).rows[0].n).toBe(0);
      expect((await c.query(`select count(*)::int as n from public.vehicle_members`)).rows[0].n).toBe(0);

      // オーナーはメンバーの一覧を見て、権限を変え、外せる。外されたら見えない
      await as(alice);
      expect((await c.query(`select count(*)::int as n from public.vehicle_members where vehicle_id = $1`, [aliceVehicle])).rows[0].n).toBe(2);
      await c.query(`select public.update_vehicle_member($1, $2, 'editor', '長男')`, [aliceVehicle, dave]);
      await c.query(`select public.remove_vehicle_member($1, $2)`, [aliceVehicle, dave]);
      await as(dave);
      expect((await c.query(`select count(*)::int as n from public.vehicles`)).rows[0].n).toBe(0);
      expect((await c.query(`select count(*)::int as n from public.expenses`)).rows[0].n).toBe(0);

      // 人数の上限（4人）
      await as(alice);
      await c.query('reset role');
      for (let i = 0; i < 3; i++) {
        const u = randomUUID();
        await c.query(`insert into auth.users (id, email) values ($1, $2)`, [u, `m${i}@example.com`]);
        await c.query(`insert into public.vehicle_members (vehicle_id, user_id, role) values ($1, $2, 'viewer')`, [aliceVehicle, u]);
      }
      await as(alice);
      await expectFail(c, () => c.query(`select * from public.create_vehicle_invite($1, 'viewer', null)`, [aliceVehicle]), /member_limit/);

      // 手放したクルマは、メンバーから見えない（オーナーは見える）
      await c.query('reset role');
      await c.query(`update public.vehicles set status = 'scrapped', released_on = '2026-12-05', released_at = now() where id = $1`, [aliceVehicle]);
      await as(eve);
      expect((await c.query(`select count(*)::int as n from public.vehicles`)).rows[0].n).toBe(0);
      await expectFail(
        c,
        () => c.query(`insert into public.odometer_readings (vehicle_id, read_on, odo_km) values ($1, '2026-12-06', 42100)`, [aliceVehicle]),
        /row-level security|vehicle_released/,
      );
      await as(alice);
      expect((await c.query(`select count(*)::int as n from public.vehicles where id = $1`, [aliceVehicle])).rows[0].n).toBe(1);
    } finally {
      await c.query('rollback');
      c.release();
      await asAdmin(`delete from auth.users where id = any($1)`, [[dave, eve]]);
    }
  });

  it('家族での共有：期限切れ・取り消し・ちがうコードは使えない', async () => {
    const frank = randomUUID();
    await asAdmin(`insert into auth.users (id, email) values ($1, 'frank@example.com')`, [frank]);
    const c = await pool!.connect();
    try {
      await c.query('begin');
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [alice]);
      const a = (await c.query(`select * from public.create_vehicle_invite($1, 'viewer', null)`, [aliceVehicle])).rows[0];
      const b = (await c.query(`select * from public.create_vehicle_invite($1, 'viewer', null)`, [aliceVehicle])).rows[0];
      await c.query(`select public.revoke_vehicle_invite($1)`, [b.id]);
      await c.query('reset role');
      await c.query(`update public.vehicle_invites set expires_at = now() - interval '1 minute' where id = $1`, [a.id]);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [frank]);
      for (const code of [a.code, b.code, 'ZZZZZZZZ']) {
        await expectFail(c, () => c.query(`select public.accept_vehicle_invite($1)`, [code]), /invite_invalid/);
      }
    } finally {
      await c.query('rollback');
      c.release();
      await asAdmin(`delete from auth.users where id = $1`, [frank]);
    }
  });

  it('車両のプロフィール・自賠責・修理は決まった値だけを受け付ける', async () => {
    await asUser(alice, async (c) => {
      const u = await c.query(
        `update public.vehicles set use_purpose = 'taxi', acquisition_type = 'residual_lease', transmission = 'cvt', drivetrain = '4wd',
           tire_pressure_front_kpa = 240, tire_pressure_rear_kpa = 230, oil_spec = 'API SP / ILSAC GF-6A', oil_viscosity = '0W-20',
           oil_capacity_l = 3.5, oil_interval_source = 'maker', purchase_price_yen = 2500000, purchased_on = '2024-04-01'
         where id = $1`,
        [aliceVehicle],
      );
      expect(u.rowCount).toBe(1);
      await expectFail(c, () => c.query(`update public.vehicles set use_purpose = 'rental' where id = $1`, [aliceVehicle]), /check constraint/);
      await expectFail(c, () => c.query(`update public.vehicles set transmission = 'dct' where id = $1`, [aliceVehicle]), /check constraint/);
      await c.query(`select public.register_deadline($1, 'compulsory_insurance', '2028-04-01')`, [aliceVehicle]);
      await expectFail(c, () => c.query(`select public.register_deadline($1, 'warranty', '2028-04-01')`, [aliceVehicle]), /check constraint/);
      await c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-11-02', 'repair', 33000)`, [aliceVehicle]);
      await c.query(
        `insert into public.expenses (vehicle_id, spent_on, category, amount_yen, work_kind, parts) values ($1, '2026-11-03', 'maintenance', 4400, 'replacement', 'ワイパーゴム')`,
        [aliceVehicle],
      );
      // 点検か交換か・交換した部品は、整備・修理の記録にだけ付けられる
      await expectFail(
        c,
        () => c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen, work_kind) values ($1, '2026-11-03', 'fuel', 4400, 'inspection')`, [aliceVehicle]),
        /expenses_work_details_category/,
      );
    });
  });

  it('メーターの単位は km か mile だけで、既定は km', async () => {
    const r = await asAdmin(`select distance_unit from public.vehicles where id = $1`, [aliceVehicle]);
    expect(r.rows[0].distance_unit).toBe('km');
    await asUser(alice, async (c) => {
      const u = await c.query(`update public.vehicles set distance_unit = 'mile' where id = $1`, [aliceVehicle]);
      expect(u.rowCount).toBe(1);
      await expectFail(c, () => c.query(`update public.vehicles set distance_unit = 'nmi' where id = $1`, [aliceVehicle]), /check constraint/);
    });
  });

  it('他人のオイル交換に金額を付けられない', async () => {
    await asUser(alice, async (c) => {
      await expectFail(c, () => 
        c.query(
          `insert into public.expenses (vehicle_id, spent_on, category, amount_yen, oil_change_id) values ($1, '2026-09-01', 'oil_change', 5000, $2)`,
          [aliceVehicle, bobManualOil],
        ),
        /violates foreign key constraint|row-level security/,
      );
    });
  });

  it('Ledra から来た記録は編集・削除できないが、金額は1件だけ追記できる', async () => {
    await asUser(alice, async (c) => {
      const u = await c.query(`update public.oil_changes set odo_km = 1 where id = $1`, [aliceLedraOil]);
      expect(u.rowCount).toBe(0);
      const d = await c.query(`delete from public.oil_changes where id = $1`, [aliceLedraOil]);
      expect(d.rowCount).toBe(0);
      await expectFail(c, () => 
        c.query(
          `insert into public.oil_changes (vehicle_id, performed_on, odo_km, source, ledra_record_id) values ($1, '2026-10-02', 41000, 'ledra', 'fake')`,
          [aliceVehicle],
        ),
        /row-level security/,
      );
      await c.query(
        `insert into public.expenses (vehicle_id, spent_on, category, amount_yen, oil_change_id) values ($1, '2026-10-01', 'oil_change', 5500, $2)`,
        [aliceVehicle, aliceLedraOil],
      );
      await expectFail(c, () => 
        c.query(
          `insert into public.expenses (vehicle_id, spent_on, category, amount_yen, oil_change_id) values ($1, '2026-10-01', 'oil_change', 5500, $2)`,
          [aliceVehicle, aliceLedraOil],
        ),
        /duplicate key/,
      );
      // オイル交換の支出は「整備」など別の項目として紐づけられない
      await expectFail(c, () => 
        c.query(
          `insert into public.expenses (vehicle_id, spent_on, category, amount_yen, oil_change_id) values ($1, '2026-10-01', 'maintenance', 5500, $2)`,
          [aliceVehicle, aliceLedraOil],
        ),
        /check constraint/,
      );
    });
  });

  it('Ledra 連携と送信済み通知は利用者から書き込めない', async () => {
    await asUser(alice, async (c) => {
      await expectFail(c, () => 
        c.query(`update public.ledra_links set status = 'active' where user_id = $1`, [alice]),
        /permission denied/,
      );
    });
  });

  it('無料プランは2台まで。複数台プランは上限なし', async () => {
    await asUser(alice, async (c) => {
      await c.query(`insert into public.vehicles (name, annual_km_estimate, oil_interval_km) values ('2台目', 5000, 5000)`);
      await expectFail(c, () =>
        c.query(`insert into public.vehicles (name, annual_km_estimate, oil_interval_km) values ('3台目', 5000, 5000)`),
        /vehicle_limit_reached/,
      );
    });
    await asAdmin(`update public.profiles set plan = 'plus' where id = $1`, [alice]);
    try {
      await asUser(alice, async (c) => {
        for (let i = 2; i <= 8; i++) {
          await c.query(`insert into public.vehicles (name, annual_km_estimate, oil_interval_km) values ($1, 5000, 5000)`, [`${i}台目`]);
        }
        const n = await c.query(`select count(*)::int as n from public.vehicles where user_id = $1 and status = 'active'`, [alice]);
        expect(n.rows[0].n).toBe(8);
      });
    } finally {
      await asAdmin(`update public.profiles set plan = 'free' where id = $1`, [alice]);
    }
  });

  it('利用者は自分のプランを変えられない', async () => {
    await asUser(alice, async (c) => {
      const u = await c.query(`update public.profiles set plan = 'plus' where id = $1`, [alice]);
      expect(u.rowCount).toBe(0);
    });
    const r = await asAdmin(`select plan from public.profiles where id = $1`, [alice]);
    expect(r.rows[0].plan).toBe('free');
  });

  it('整備工場は掲載中の店舗だけ見え、利用者は書き換えられない', async () => {
    const shops = await asAdmin(
      `insert into public.shops (name, address, latitude, longitude, is_published, listing_starts_on, listing_ends_on) values
         ('掲載中', '住所', 35.0, 135.0, true, current_date - 10, null),
         ('非公開', '住所', 35.0, 135.0, false, current_date - 10, null),
         ('掲載終了', '住所', 35.0, 135.0, true, current_date - 10, current_date - 1),
         ('掲載前', '住所', 35.0, 135.0, true, current_date + 5, null)
       returning id, name`,
    );
    const id = (name: string) => shops.rows.find((r) => r.name === name).id;
    try {
      await asUser(alice, async (c) => {
        const r = await c.query(`select name from public.shops`);
        expect(r.rows.map((x) => x.name)).toEqual(['掲載中']);
        // 書き込みの列はスタッフ用に許しているが、行の権限（スタッフだけ）で止まる
        const u = await c.query(`update public.shops set name = 'x'`);
        expect(u.rowCount).toBe(0);
        await expectFail(c, () => c.query(`insert into public.shops (name, address, latitude, longitude) values ('x', 'y', 0, 0)`), /row-level security/);
        await expectFail(c, () => c.query(`delete from public.shops`), /permission denied/);
      });
      await asUser(null, async (c) => {
        await expectFail(c, () => c.query(`select * from public.shops`), /permission denied/);
      });

      await asUser(alice, async (c) => {
        await c.query(`insert into public.shop_referrals (shop_id, action) values ($1, 'route')`, [id('掲載中')]);
        // 掲載していない店舗・他人になりすました記録は書けない
        await expectFail(c, () => c.query(`insert into public.shop_referrals (shop_id, action) values ($1, 'route')`, [id('非公開')]), /row-level security/);
        await expectFail(c, () =>
          c.query(`insert into public.shop_referrals (shop_id, user_id, action) values ($1, $2, 'call')`, [id('掲載中'), bob]),
          /row-level security/,
        );
        // 送客の記録は利用者からは読めない
        await expectFail(c, () => c.query(`select * from public.shop_referrals`), /permission denied/);
      });
    } finally {
      await asAdmin(`delete from public.shops where id = any($1)`, [shops.rows.map((r) => r.id)]);
    }
  });

  it('愛車の写真は本人のフォルダだけ読み書きできる', async () => {
    await asUser(alice, async (c) => {
      await c.query(`insert into storage.objects (bucket_id, name) values ('vehicle-photos', $1)`, [`${alice}/${aliceVehicle}-1.jpg`]);
      await expectFail(c, () =>
        c.query(`insert into storage.objects (bucket_id, name) values ('vehicle-photos', $1)`, [`${bob}/${bobVehicle}-1.jpg`]),
        /row-level security/,
      );
      const own = await c.query(`select name from storage.objects where bucket_id = 'vehicle-photos'`);
      expect(own.rows.map((r) => r.name)).toEqual([`${alice}/${aliceVehicle}-1.jpg`]);
    });
    await asAdmin(`insert into storage.objects (bucket_id, name, owner) values ('vehicle-photos', $1, $2)`, [`${bob}/${bobVehicle}-1.jpg`, bob]);
    try {
      await asUser(alice, async (c) => {
        const r = await c.query(`select name from storage.objects where name like $1`, [`${bob}/%`]);
        expect(r.rows).toEqual([]);
        const d = await c.query(`delete from storage.objects where name like $1`, [`${bob}/%`]);
        expect(d.rowCount).toBe(0);
      });
    } finally {
      await asAdmin(`delete from storage.objects where name like $1`, [`${bob}/%`]);
    }
  });

  it('期限の更新を登録すると旧い期限は superseded になる', async () => {
    await asUser(alice, async (c) => {
      await c.query(`select public.register_deadline($1, 'shaken', '2026-12-01')`, [aliceVehicle]);
      await c.query(`select public.register_deadline($1, 'shaken', '2028-12-01')`, [aliceVehicle]);
      const r = await c.query(`select due_on::text, status from public.deadlines where kind = 'shaken' order by due_on`);
      expect(r.rows).toEqual([
        { due_on: '2026-12-01', status: 'superseded' },
        { due_on: '2028-12-01', status: 'active' },
      ]);
      await expectFail(c, () => c.query(`select public.register_deadline($1, 'shaken', '2027-01-01')`, [bobVehicle]), /foreign key|row-level security/);
    });
  });

  it('同じ端末のプッシュトークンは今のアカウントに付け替わる', async () => {
    await asAdmin(`insert into public.push_tokens (token, user_id, platform) values ('ExponentPushToken[same]', $1, 'ios')`, [bob]);
    await asUser(alice, async (c) => {
      await c.query(`select public.register_push_token('ExponentPushToken[same]', 'ios')`);
      const r = await c.query(`select token from public.push_tokens`);
      expect(r.rows).toEqual([{ token: 'ExponentPushToken[same]' }]);
    });
  });

  describe('お知らせ・スポンサー広告', () => {
    const holy = randomUUID();
    const taniguchi = randomUUID();

    beforeAll(async () => {
      await asAdmin(`insert into auth.users (id) values ($1), ($2)`, [holy, taniguchi]);
      await asAdmin(`insert into public.staff_members (user_id, org) values ($1, 'holy'), ($2, 'taniguchi')`, [holy, taniguchi]);
    });

    afterAll(async () => {
      await asAdmin(`delete from public.announcements`);
      await asAdmin(`delete from public.sponsor_ads`);
      await asAdmin(`delete from auth.users where id = any($1)`, [[holy, taniguchi]]);
    });

    it('利用者は公開中のお知らせだけ見え、書き込めない', async () => {
      await asAdmin(
        `insert into public.announcements (category, title, body, is_published, published_at, expires_at, org) values
           ('app_update', '公開中', '本文', true, now() - interval '1 hour', null, 'holy'),
           ('shop_news', '下書き', '本文', false, now() - interval '1 hour', null, 'taniguchi'),
           ('shop_news', '予約', '本文', true, now() + interval '1 day', null, 'taniguchi'),
           ('app_update', '掲載終了', '本文', true, now() - interval '2 day', now() - interval '1 day', 'holy')`,
      );
      await asUser(alice, async (c) => {
        const r = await c.query(`select title from public.announcements`);
        expect(r.rows.map((x) => x.title)).toEqual(['公開中']);
        await expectFail(c, () => c.query(`insert into public.announcements (category, title, body) values ('app_update', 'x', 'y')`), /row-level security/);
        const u = await c.query(`update public.announcements set title = '乗っ取り'`);
        expect(u.rowCount).toBe(0);
      });
      await asUser(null, async (c) => {
        await expectFail(c, () => c.query(`select * from public.announcements`), /permission denied/);
      });
    });

    it('HOLY は両方、たにぐち自動車は最新情報だけを出せる。下書きはスタッフに見える', async () => {
      await asUser(taniguchi, async (c) => {
        const r = await c.query(`select count(*)::int as n from public.announcements`);
        expect(r.rows[0].n).toBe(4);
        const ins = await c.query(
          `insert into public.announcements (category, title, body, is_published) values ('shop_news', '新しいオイル入荷', '本文', true) returning org, created_by`,
        );
        expect(ins.rows[0]).toEqual({ org: 'taniguchi', created_by: taniguchi });
        await expectFail(c, () => c.query(`insert into public.announcements (category, title, body) values ('app_update', 'x', 'y')`), /row-level security/);
        const u = await c.query(`update public.announcements set title = 'x' where category = 'app_update'`);
        expect(u.rowCount).toBe(0);
      });
      await asUser(holy, async (c) => {
        await c.query(`insert into public.announcements (category, title, body) values ('app_update', 'v1.1', '修正しました')`);
        await c.query(`insert into public.announcements (category, title, body) values ('shop_news', '代わりに投稿', '本文')`);
      });
    });

    it('送った記録（pushed_at）と書いた会社はスタッフも書き換えられない', async () => {
      await asUser(holy, async (c) => {
        await expectFail(c, () => c.query(`update public.announcements set pushed_at = null`), /permission denied/);
        await expectFail(c, () => c.query(`update public.announcements set org = 'taniguchi'`), /permission denied/);
      });
    });

    it('最新情報の受け取りは本人だけが変えられ、プランは変わらない', async () => {
      await asUser(alice, async (c) => {
        await c.query(`select public.set_shop_news_opt_in(true)`);
        await c.query(`select public.mark_announcements_seen()`);
        const r = await c.query(`select plan, shop_news_opt_in, shop_news_opt_in_at is not null as at, announcements_seen_at is not null as seen from public.profiles`);
        expect(r.rows).toEqual([{ plan: 'free', shop_news_opt_in: true, at: true, seen: true }]);
        await expectFail(c, () => c.query(`select * from public.announcement_push_tokens('app_update', null, 10)`), /permission denied/);
      });
      const bobProfile = await asAdmin(`select shop_news_opt_in from public.profiles where id = $1`, [bob]);
      expect(bobProfile.rows[0].shop_news_opt_in).toBeNull();
    });

    it('最新情報のプッシュは受け取ると選んだ利用者だけに送る', async () => {
      await asAdmin(`insert into public.push_tokens (token, user_id, platform) values ('tok-alice', $1, 'ios'), ('tok-bob', $2, 'android')`, [alice, bob]);
      await asAdmin(`update public.profiles set shop_news_opt_in = (id = $1) where id = any($2)`, [alice, [alice, bob]]);
      try {
        const c = await pool!.connect();
        try {
          await c.query('begin');
          await c.query('set local role service_role');
          const app = await c.query(`select token from public.announcement_push_tokens('app_update', null, 100) where token like 'tok-%'`);
          expect(app.rows.map((r) => r.token)).toEqual(['tok-alice', 'tok-bob']);
          const shop = await c.query(`select token from public.announcement_push_tokens('shop_news', null, 100) where token like 'tok-%'`);
          expect(shop.rows.map((r) => r.token)).toEqual(['tok-alice']);
          const page = await c.query(`select token from public.announcement_push_tokens('app_update', 'tok-alice', 100) where token like 'tok-%'`);
          expect(page.rows.map((r) => r.token)).toEqual(['tok-bob']);
        } finally {
          await c.query('rollback');
          c.release();
        }
      } finally {
        await asAdmin(`delete from public.push_tokens where token like 'tok-%'`);
      }
    });

    it('広告は掲載中のものだけ見え、各社は自社の広告だけ編集できる（HOLY はすべて）', async () => {
      const ads = await asAdmin(
        `insert into public.sponsor_ads (org, sponsor_name, title, placements, is_published, starts_on, ends_on) values
           ('taniguchi', 'たにぐち自動車', '掲載中', '{home,costs}', true, current_date - 1, null),
           ('holy', 'HOLY', '下書き', '{home}', false, current_date - 1, null),
           ('taniguchi', 'X社', '掲載終了', '{home}', true, current_date - 10, current_date - 1)
         returning id, title`,
      );
      const id = (title: string) => ads.rows.find((r) => r.title === title).id;
      await asUser(alice, async (c) => {
        const r = await c.query(`select title from public.sponsor_ads`);
        expect(r.rows.map((x) => x.title)).toEqual(['掲載中']);
        await expectFail(c, () => c.query(`insert into public.sponsor_ads (org, sponsor_name, title) values ('holy', 'x', 'y')`), /row-level security/);
        // 表示・タップは掲載中の広告の、出している場所にだけ記録できる。記録は読めない
        await c.query(`insert into public.sponsor_ad_events (ad_id, action, placement) values ($1, 'impression', 'home'), ($1, 'click', 'costs')`, [id('掲載中')]);
        await expectFail(c, () => c.query(`insert into public.sponsor_ad_events (ad_id, action, placement) values ($1, 'impression', 'shops')`, [id('掲載中')]), /row-level security/);
        await expectFail(c, () => c.query(`insert into public.sponsor_ad_events (ad_id, action, placement) values ($1, 'impression', 'home')`, [id('下書き')]), /row-level security/);
        await expectFail(c, () =>
          c.query(`insert into public.sponsor_ad_events (ad_id, user_id, action, placement) values ($1, $2, 'click', 'home')`, [id('掲載中'), bob]),
          /row-level security/,
        );
        await expectFail(c, () => c.query(`select * from public.sponsor_ad_events`), /permission denied/);
        await expectFail(c, () => c.query(`select * from public.sponsor_ad_stats(current_date, current_date)`), /not_staff/);
      });
      await asUser(taniguchi, async (c) => {
        const all = await c.query(`select count(*)::int as n from public.sponsor_ads`);
        expect(all.rows[0].n).toBe(3);
        const own = await c.query(`update public.sponsor_ads set weight = 5 where id = $1`, [id('掲載中')]);
        expect(own.rowCount).toBe(1);
        const other = await c.query(`update public.sponsor_ads set weight = 5 where id = $1`, [id('下書き')]);
        expect(other.rowCount).toBe(0);
        await expectFail(c, () => c.query(`update public.sponsor_ads set org = 'holy' where id = $1`, [id('掲載中')]), /row-level security/);
        await expectFail(c, () => c.query(`insert into public.sponsor_ads (org, sponsor_name, title) values ('holy', 'x', 'y')`), /row-level security/);
        const ins = await c.query(`insert into public.sponsor_ads (sponsor_name, title) values ('Y社', '新しい広告') returning org`);
        expect(ins.rows[0].org).toBe('taniguchi');
      });
      await asUser(holy, async (c) => {
        const u = await c.query(`update public.sponsor_ads set weight = 3 where id = any($1)`, [ads.rows.map((r) => r.id)]);
        expect(u.rowCount).toBe(3);
      });
    });

    it('表示・タップの集計はスタッフが自社の広告（HOLY はすべて）の分だけ読める', async () => {
      const ad = await asAdmin(
        `insert into public.sponsor_ads (org, sponsor_name, title, is_published, starts_on) values ('holy', 'HOLY', '集計用', true, current_date - 1) returning id`,
      );
      const adId = ad.rows[0].id;
      await asAdmin(
        `insert into public.sponsor_ad_events (ad_id, user_id, action, placement) values ($1, $2, 'impression', 'home'), ($1, $2, 'impression', 'home'), ($1, $3, 'click', 'home')`,
        [adId, alice, bob],
      );
      const today = `(now() at time zone 'Asia/Tokyo')::date`;
      await asUser(holy, async (c) => {
        const r = await c.query(`select impressions::int, clicks::int, users::int from public.sponsor_ad_stats(${today}, ${today}) where ad_id = $1`, [adId]);
        expect(r.rows).toEqual([{ impressions: 2, clicks: 1, users: 2 }]);
      });
      await asUser(taniguchi, async (c) => {
        const r = await c.query(`select * from public.sponsor_ad_stats(${today}, ${today}) where ad_id = $1`, [adId]);
        expect(r.rows).toEqual([]);
      });
    });

    it('広告の画像はスタッフだけが置ける', async () => {
      await asUser(alice, async (c) => {
        await expectFail(c, () => c.query(`insert into storage.objects (bucket_id, name) values ('sponsor-images', 'x.jpg')`), /row-level security/);
      });
      await asUser(taniguchi, async (c) => {
        await c.query(`insert into storage.objects (bucket_id, name) values ('sponsor-images', 'ad-1.jpg')`);
      });
    });

    describe('掲載店の管理', () => {
      afterAll(async () => {
        await asAdmin(`delete from public.shops where name like '管理%'`);
      });

      it('スタッフは下書きも見て登録・変更でき、利用者はできない。削除は誰もできない', async () => {
        const draft = await asAdmin(`insert into public.shops (name, address, latitude, longitude, is_published) values ('管理の下書き', '住所', 35, 135, false) returning id`);
        const draftId = draft.rows[0].id;
        await asUser(alice, async (c) => {
          const r = await c.query(`select name from public.shops where id = $1`, [draftId]);
          expect(r.rowCount).toBe(0);
          await expectFail(c, () => c.query(`insert into public.shops (name, address, latitude, longitude) values ('x', 'y', 0, 0)`), /row-level security/);
          const u = await c.query(`update public.shops set is_published = true where id = $1`, [draftId]);
          expect(u.rowCount).toBe(0);
          await expectFail(c, () => c.query(`select * from public.shop_referral_stats(current_date, current_date)`), /not_staff/);
        });
        await asUser(taniguchi, async (c) => {
          const r = await c.query(`select name from public.shops where id = $1`, [draftId]);
          expect(r.rows).toEqual([{ name: '管理の下書き' }]);
          const ins = await c.query(
            `insert into public.shops (name, address, latitude, longitude, listing_kind, display_priority, is_published) values ('管理の自社', '住所', 35, 135, 'own', 100, true) returning listing_kind`,
          );
          expect(ins.rows[0].listing_kind).toBe('own');
          const u = await c.query(`update public.shops set is_published = true, listing_ends_on = current_date + 30 where id = $1`, [draftId]);
          expect(u.rowCount).toBe(1);
          await expectFail(c, () => c.query(`delete from public.shops where id = $1`, [draftId]), /permission denied/);
          await expectFail(c, () => c.query(`update public.shops set created_at = now() where id = $1`, [draftId]), /permission denied/);
        });
      });

      it('送客は掲載中の店舗にだけ記録でき（スタッフが下書きを見ても数えない）、集計はスタッフが読める', async () => {
        const shops = await asAdmin(
          `insert into public.shops (name, address, latitude, longitude, is_published, listing_starts_on) values
             ('管理の掲載中', '住所', 35, 135, true, current_date - 1), ('管理の非公開', '住所', 35, 135, false, current_date - 1)
           returning id, name`,
        );
        const id = (name: string) => shops.rows.find((r) => r.name === name).id;
        await asAdmin(`insert into public.shop_referrals (shop_id, user_id, action) values ($1, $2, 'view'), ($1, $2, 'route'), ($1, $3, 'call')`, [
          id('管理の掲載中'),
          alice,
          bob,
        ]);
        await asUser(holy, async (c) => {
          await expectFail(c, () => c.query(`insert into public.shop_referrals (shop_id, action) values ($1, 'view')`, [id('管理の非公開')]), /row-level security/);
          const today = `(now() at time zone 'Asia/Tokyo')::date`;
          const r = await c.query(
            `select views::int, routes::int, calls::int, websites::int, users::int from public.shop_referral_stats(${today}, ${today}) where shop_id = $1`,
            [id('管理の掲載中')],
          );
          expect(r.rows).toEqual([{ views: 1, routes: 1, calls: 1, websites: 0, users: 2 }]);
        });
      });
    });

    describe('整備工場の掲載の申し込み', () => {
      const apply = (c: pg.PoolClient, name: string, extra = '') =>
        c.query(
          `insert into public.shop_applications (name, address, phone, contact_name${extra ? ', latitude, longitude' : ''})
           values ($1, '住所', '0000-00-0000', '担当者'${extra ? `, ${extra}` : ''}) returning id`,
          [name],
        );

      afterAll(async () => {
        await asAdmin(`delete from public.shop_applications`);
        await asAdmin(`delete from public.shops where name like '申込%'`);
      });

      it('本人は申し込めて自分の申し込みだけ見え、状態や審査の記録は書けない', async () => {
        const bobApp = await asAdmin(
          `insert into public.shop_applications (user_id, name, address, phone, contact_name) values ($1, '申込ボブ', '住所', '0000-00-0000', 'ボブ') returning id`,
          [bob],
        );
        await asUser(alice, async (c) => {
          const ins = await apply(c, '申込アリス');
          const r = await c.query(`select name, status, user_id::text as owner from public.shop_applications`);
          expect(r.rows).toEqual([{ name: '申込アリス', status: 'pending', owner: alice }]);
          // 審査中は1件まで
          await expectFail(c, () => apply(c, '申込アリス2'), /duplicate key/);
          // 状態・申込者・審査の記録は直接書けない
          await expectFail(c, () =>
            c.query(`insert into public.shop_applications (name, address, phone, contact_name, status) values ('x', 'y', '0000-00-0000', 'z', 'approved')`),
            /permission denied/,
          );
          await expectFail(c, () =>
            c.query(`insert into public.shop_applications (user_id, name, address, phone, contact_name) values ($1, 'x', 'y', '0000-00-0000', 'z')`, [bob]),
            /permission denied/,
          );
          await expectFail(c, () => c.query(`update public.shop_applications set status = 'approved'`), /permission denied/);
          await expectFail(c, () => c.query(`delete from public.shop_applications`), /permission denied/);
          // 他人の申し込みは取り下げられない。審査はスタッフだけ
          await expectFail(c, () => c.query(`select public.withdraw_shop_application($1)`, [bobApp.rows[0].id]), /application_not_pending/);
          await expectFail(c, () => c.query(`select public.reject_shop_application($1, 'x')`, [ins.rows[0].id]), /not_staff/);
          await expectFail(c, () => c.query(`select public.approve_shop_application($1, 35, 135, true, null, null, null)`, [ins.rows[0].id]), /not_staff/);
          // 取り下げたら、もう一度申し込める。古い版のアプリが店舗の位置（端末の現在地）を送っても残さない
          await c.query(`select public.withdraw_shop_application($1)`, [ins.rows[0].id]);
          const again = await apply(c, '申込アリス3', '35.1, 135.1');
          const loc = await c.query(`select latitude, longitude from public.shop_applications where id = $1`, [again.rows[0].id]);
          expect(loc.rows).toEqual([{ latitude: null, longitude: null }]);
        });
        await asUser(null, async (c) => {
          await expectFail(c, () => c.query(`select * from public.shop_applications`), /permission denied/);
        });
        await asAdmin(`delete from public.shop_applications where id = $1`, [bobApp.rows[0].id]);
      });

      it('スタッフへの通知の記録は利用者が書けず、通知の送り先はサーバーだけが読める', async () => {
        await asUser(alice, async (c) => {
          await expectFail(c, () =>
            c.query(
              `insert into public.shop_applications (name, address, phone, contact_name, staff_notified_at) values ('x', 'y', '0000-00-0000', 'z', now())`,
            ),
            /permission denied/,
          );
          await expectFail(c, () => c.query(`select * from public.staff_push_tokens()`), /permission denied/);
        });
        await asAdmin(`insert into public.push_tokens (token, user_id, platform) values ('tok-staff', $1, 'ios'), ('tok-user', $2, 'ios')`, [holy, alice]);
        try {
          const c = await pool!.connect();
          try {
            await c.query('begin');
            await c.query('set local role service_role');
            const r = await c.query(`select token from public.staff_push_tokens() where token like 'tok-%'`);
            expect(r.rows.map((x) => x.token)).toEqual(['tok-staff']);
          } finally {
            await c.query('rollback');
            c.release();
          }
        } finally {
          await asAdmin(`delete from public.push_tokens where token like 'tok-%'`);
        }
      });

      it('スタッフはすべての申し込みを見て、承認すると掲載店になる。見送りの理由は本人に見える', async () => {
        const apps = await asAdmin(
          `insert into public.shop_applications (user_id, name, address, phone, contact_name, latitude, longitude, services) values
             ($1, '申込承認', '住所', '0000-00-0000', 'アリス', null, null, '{車検}'),
             ($2, '申込見送り', '住所', '0000-00-0000', 'ボブ', null, null, '{}')
           returning id, name`,
          [alice, bob],
        );
        const id = (name: string) => apps.rows.find((r) => r.name === name).id;
        await asUser(taniguchi, async (c) => {
          const r = await c.query(`select count(*)::int as n from public.shop_applications where id = any($1)`, [apps.rows.map((x) => x.id)]);
          expect(r.rows[0].n).toBe(2);
          // 位置が無いまま承認はできない
          await expectFail(c, () => c.query(`select public.approve_shop_application($1, null, null, true, null, null, null)`, [id('申込承認')]), /location_required/);
          const shop = await c.query(`select public.approve_shop_application($1, 35.0, 135.0, true, current_date - 1, null, 'ご契約ありがとうございます') as id`, [
            id('申込承認'),
          ]);
          // アプリからの申し込みは宣伝広告（掲載料あり）として登録する
          const row = await c.query(`select name, services, is_published, latitude, listing_kind from public.shops where id = $1`, [shop.rows[0].id]);
          expect(row.rows).toEqual([{ name: '申込承認', services: ['車検'], is_published: true, latitude: 35.0, listing_kind: 'ad' }]);
          // 審査が済んだものは、もう一度審査できない
          await expectFail(c, () => c.query(`select public.reject_shop_application($1, 'x')`, [id('申込承認')]), /application_not_pending/);
          await c.query(`select public.reject_shop_application($1, '対象の地域外のため')`, [id('申込見送り')]);

          // 同じトランザクションのまま申し込んだ本人に切り替え、結果が見えることを確かめる
          await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [alice]);
          const mine = await c.query(`select status, review_note, shop_id is not null as linked from public.shop_applications`);
          expect(mine.rows).toEqual([{ status: 'approved', review_note: 'ご契約ありがとうございます', linked: true }]);
          const shops = await c.query(`select name from public.shops where name = '申込承認'`);
          expect(shops.rowCount).toBe(1);
          await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [bob]);
          const bobs = await c.query(`select status, review_note from public.shop_applications`);
          expect(bobs.rows).toEqual([{ status: 'rejected', review_note: '対象の地域外のため' }]);
        });
      });
    });
  });

  it('トリガー用の関数は API から呼べず、トリガーとしては動く', async () => {
    const fns = await asAdmin(
      `select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prorettype = 'trigger'::regtype order by 1`,
    );
    expect(fns.rows.length).toBeGreaterThan(0);
    const callable = await asAdmin(
      `select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
          and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`,
    );
    expect(callable.rows).toEqual([]);
    await asUser(alice, async (c) => {
      await expectFail(c, () => c.query(`select public.handle_new_user()`), /permission denied/);
      // トリガー（updated_at の更新など）は、権限を外しても利用者の書き込みで動く
      const u = await c.query(`update public.vehicles set name = name where id = $1 returning updated_at`, [aliceVehicle]);
      expect(u.rowCount).toBe(1);
    });
  });

  it('タイヤ・ブレーキ：他人の記録は見えず、Ledra から来た記録は書き換えられない', async () => {
    const link = await asAdmin(`select id from public.ledra_links where user_id = $1`, [alice]);
    await asAdmin(
      `insert into public.wear_checks (vehicle_id, user_id, kind, performed_on, odo_km, remaining_mm, source, ledra_link_id, ledra_record_id)
       values ($1, $2, 'tire', '2026-10-01', 41000, 4.5, 'ledra', $3, 'rec_1')`,
      [aliceVehicle, alice, link.rows[0].id],
    );
    await asAdmin(`insert into public.wear_checks (vehicle_id, user_id, kind, performed_on, odo_km) values ($1, $2, 'brake', '2026-09-01', 30100)`, [
      bobVehicle,
      bob,
    ]);
    await asUser(alice, async (c) => {
      const mine = await c.query(`select user_id::text as owner, source from public.wear_checks`);
      expect(mine.rows).toEqual([{ owner: alice, source: 'ledra' }]);
      // 走行距離はペースの計算にも入る
      const points = await c.query(`select source from public.odometer_points where source = 'wear_check'`);
      expect(points.rowCount).toBe(1);
      const u = await c.query(`update public.wear_checks set remaining_mm = 8 where source = 'ledra'`);
      expect(u.rowCount).toBe(0);
      const d = await c.query(`delete from public.wear_checks where source = 'ledra'`);
      expect(d.rowCount).toBe(0);
      await expectFail(
        c,
        () =>
          c.query(
            `insert into public.wear_checks (vehicle_id, kind, performed_on, source, ledra_record_id) values ($1, 'tire', '2026-10-02', 'ledra', 'fake')`,
            [aliceVehicle],
          ),
        /row-level security/,
      );
      await expectFail(
        c,
        () => c.query(`insert into public.wear_checks (vehicle_id, kind, performed_on) values ($1, 'brake', '2026-10-02')`, [bobVehicle]),
        /violates foreign key constraint|row-level security/,
      );
      const own = await c.query(
        `insert into public.wear_checks (vehicle_id, kind, performed_on, replaced, remaining_mm) values ($1, 'tire', '2026-10-20', true, 8.0) returning id`,
        [aliceVehicle],
      );
      const edited = await c.query(`update public.wear_checks set remaining_mm = 7.5 where id = $1`, [own.rows[0].id]);
      expect(edited.rowCount).toBe(1);
      await expectFail(
        c,
        () => c.query(`insert into public.wear_checks (vehicle_id, kind, performed_on, remaining_mm) values ($1, 'tire', '2026-10-20', 31)`, [aliceVehicle]),
        /check constraint/,
      );
    });
  });

  it('入力の計測は本人の分を追加できるだけで、読めない・変えられない', async () => {
    const insert = (c: pg.PoolClient, userId: string, vehicleId: string) =>
      c.query(
        `insert into public.input_sessions (user_id, vehicle_id, kind, mode, method, outcome, opened_at, finished_at, record_ref)
         values ($1, $2, 'tire', 'new', 'voice', 'saved', now() - interval '40 seconds', now(), 'wear:x')`,
        [userId, vehicleId],
      );
    await asUser(alice, async (c) => {
      await insert(c, alice, aliceVehicle);
      await expectFail(c, () => insert(c, bob, bobVehicle), /row-level security/);
      await expectFail(c, () => insert(c, alice, bobVehicle), /violates foreign key constraint|row-level security/);
      await expectFail(c, () => c.query(`select * from public.input_sessions`), /permission denied/);
      await expectFail(c, () => c.query(`delete from public.input_sessions`), /permission denied/);
      // 保存したのに記録の参照が無い行は受け付けない
      await expectFail(
        c,
        () =>
          c.query(
            `insert into public.input_sessions (vehicle_id, kind, mode, method, outcome, opened_at, finished_at) values ($1, 'tire', 'new', 'manual', 'saved', now(), now())`,
            [aliceVehicle],
          ),
        /check constraint/,
      );
    });
    await asUser(null, async (c) => {
      await expectFail(c, () => c.query(`select * from public.wear_checks`), /permission denied/);
    });
  });

  it('手放したクルマ（乗り換え・廃車）には記録を足せず、台数の上限にも数えない', async () => {
    const dave = randomUUID();
    await asAdmin(`insert into auth.users (id) values ($1)`, [dave]);
    try {
      const v = await asAdmin(
        `insert into public.vehicles (user_id, name, annual_km_estimate, oil_interval_km) values ($1, '前の車', 5000, 5000) returning id`,
        [dave],
      );
      const oldId = v.rows[0].id;
      await asAdmin(`insert into public.expenses (vehicle_id, user_id, spent_on, category, amount_yen) values ($1, $2, '2026-10-01', 'fuel', 3000)`, [oldId, dave]);

      // 利用者は自分では手放す状態を変えられない（連携の解除と一緒にサーバーが行う）
      await asUser(dave, async (c) => {
        await expectFail(c, () => c.query(`update public.vehicles set status = 'scrapped', released_at = now() where id = $1`, [oldId]), /release_via_server/);
      });

      await asAdmin(`update public.vehicles set status = 'scrapped', released_on = current_date, released_at = now() where id = $1`, [oldId]);

      await asUser(dave, async (c) => {
        await expectFail(c, () =>
          c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-10-02', 'fuel', 100)`, [oldId]),
          /vehicle_released/,
        );
        await expectFail(c, () => c.query(`insert into public.odometer_readings (vehicle_id, read_on, odo_km) values ($1, '2026-10-02', 100)`, [oldId]), /vehicle_released/);
        await expectFail(c, () => c.query(`insert into public.wear_checks (vehicle_id, kind, performed_on) values ($1, 'tire', '2026-10-02')`, [oldId]), /vehicle_released/);
        await expectFail(c, () => c.query(`update public.expenses set amount_yen = 1 where vehicle_id = $1`, [oldId]), /vehicle_released/);
        await expectFail(c, () => c.query(`delete from public.expenses where vehicle_id = $1`, [oldId]), /vehicle_released/);
        await expectFail(c, () => c.query(`update public.vehicles set name = 'x' where id = $1`, [oldId]), /vehicle_released/);
        await expectFail(c, () => c.query(`delete from public.vehicles where id = $1`, [oldId]), /vehicle_released/);
        await expectFail(c, () => c.query(`select public.register_deadline($1, 'shaken', '2027-01-01')`, [oldId]), /vehicle_released/);
        // 無料プランでも、手放したクルマは数えずに新しいクルマを登録できる
        await c.query(`insert into public.vehicles (name, annual_km_estimate, oil_interval_km) values ('新しい車', 5000, 5000)`);
      });

      // 記録は消さずに残る
      const kept = await asAdmin(`select count(*)::int as n from public.expenses where vehicle_id = $1`, [oldId]);
      expect(kept.rows[0].n).toBe(1);

      // 廃車では「次の持ち主に引き継ぐ」は選べない
      await expect(asAdmin(`update public.vehicles set history_share_consent = true where id = $1`, [oldId])).rejects.toThrow(/vehicles_release_consistent/);
    } finally {
      await asAdmin(`delete from auth.users where id = $1`, [dave]);
    }
  });

  describe('運営スタッフの招待', () => {
    const holy = randomUUID();
    const taniguchi = randomUUID();
    const newcomer = randomUUID();

    beforeAll(async () => {
      await asAdmin(`insert into auth.users (id) values ($1), ($2), ($3)`, [holy, taniguchi, newcomer]);
      await asAdmin(`insert into public.staff_members (user_id, org, display_name) values ($1, 'holy', 'HOLY'), ($2, 'taniguchi', '店長')`, [holy, taniguchi]);
    });

    afterAll(async () => {
      await asAdmin(`delete from public.staff_invites`);
      await asAdmin(`delete from auth.users where id = any($1)`, [[holy, taniguchi, newcomer]]);
    });

    it('招待コードを作れるのはスタッフだけ。たにぐち自動車は自社の分だけ、HOLY は両社の分を作れる', async () => {
      await asUser(alice, async (c) => {
        await expectFail(c, () => c.query(`select public.create_staff_invite('taniguchi', '山田')`), /not_staff/);
        await expectFail(c, () => c.query(`insert into public.staff_invites (code, org, display_name) values ('ABCDEFGH', 'holy', 'x')`), /permission denied/);
        const r = await c.query(`select count(*)::int as n from public.staff_invites`);
        expect(r.rows[0].n).toBe(0);
      });
      await asUser(null, async (c) => {
        await expectFail(c, () => c.query(`select public.create_staff_invite('holy', 'x')`), /permission denied/);
      });
      await asUser(taniguchi, async (c) => {
        await expectFail(c, () => c.query(`select public.create_staff_invite('holy', '山田')`), /not_staff/);
        const r = await c.query(`select * from public.create_staff_invite('taniguchi', ' 山田 ')`);
        expect(r.rows[0]).toMatchObject({ org: 'taniguchi', display_name: '山田', created_by: taniguchi, used_at: null });
        expect(r.rows[0].code).toMatch(/^[2-9A-HJ-NP-Z]{8}$/);
        await expectFail(c, () => c.query(`select public.create_staff_invite('taniguchi', '  ')`), /staff_invites_display_name_check/);
      });
      await asUser(holy, async (c) => {
        const a = await c.query(`select org from public.create_staff_invite('holy', '佐藤')`);
        const b = await c.query(`select org from public.create_staff_invite('taniguchi', '鈴木')`);
        expect([a.rows[0].org, b.rows[0].org]).toEqual(['holy', 'taniguchi']);
      });
    });

    it('招待コードは、追加・解除できる会社の分だけ見える', async () => {
      await asAdmin(
        `insert into public.staff_invites (code, org, display_name) values ('HHHHHHHH', 'holy', 'H'), ('TTTTTTTT', 'taniguchi', 'T')`,
      );
      try {
        await asUser(taniguchi, async (c) => {
          const r = await c.query(`select code from public.staff_invites order by code`);
          expect(r.rows.map((x) => x.code)).toEqual(['TTTTTTTT']);
          await expectFail(c, () => c.query(`update public.staff_invites set used_at = now()`), /permission denied/);
        });
        await asUser(holy, async (c) => {
          const r = await c.query(`select code from public.staff_invites order by code`);
          expect(r.rows.map((x) => x.code)).toEqual(['HHHHHHHH', 'TTTTTTTT']);
        });
      } finally {
        await asAdmin(`delete from public.staff_invites`);
      }
    });

    it('コードを入れるとその会社のスタッフになり、コードは1回だけ使える', async () => {
      await asAdmin(`insert into public.staff_invites (code, org, display_name) values ('K7M2Q9XA', 'taniguchi', '新人')`);
      try {
        await asUser(newcomer, async (c) => {
          await expectFail(c, () => c.query(`select public.redeem_staff_invite('ZZZZZZZZ')`), /invite_invalid/);
          // 小文字・区切り・空白は読み替える
          const r = await c.query(`select public.redeem_staff_invite(' k7m2-q9xa ') as org`);
          expect(r.rows[0].org).toBe('taniguchi');
          const me = await c.query(`select org, display_name from public.staff_members`);
          expect(me.rows).toEqual([{ org: 'taniguchi', display_name: '新人' }]);
          await expectFail(c, () => c.query(`select public.redeem_staff_invite('K7M2Q9XA')`), /already_staff/);
          // 使ったことは記録され（たにぐち自動車のスタッフになったので見える）、ほかの人はもう使えない
          const used = await c.query(`select used_by from public.staff_invites where code = 'K7M2Q9XA'`);
          expect(used.rows[0].used_by).toBe(newcomer);
          await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [alice]);
          await expectFail(c, () => c.query(`select public.redeem_staff_invite('K7M2Q9XA')`), /invite_invalid/);
        });
        // スタッフが既にいる人は、ほかのコードも使えない
        await asAdmin(`insert into public.staff_invites (code, org, display_name) values ('HQLY2345', 'holy', '別の会社')`);
        await asUser(taniguchi, async (c) => {
          await expectFail(c, () => c.query(`select public.redeem_staff_invite('HQLY2345')`), /already_staff/);
        });
        await asUser(null, async (c) => {
          await expectFail(c, () => c.query(`select public.redeem_staff_invite('HQLY2345')`), /permission denied/);
        });
      } finally {
        await asAdmin(`delete from public.staff_members where user_id = $1`, [newcomer]);
        await asAdmin(`delete from public.staff_invites`);
      }
    });

    it('期限切れ・取り消したコードは使えない。取り消せるのは管理できる会社の、使われる前のコードだけ', async () => {
      const inv = await asAdmin(
        `insert into public.staff_invites (code, org, display_name, expires_at) values
           ('EXP23456', 'taniguchi', '期限切れ', now() - interval '1 minute'),
           ('REV23456', 'taniguchi', '取り消す', now() + interval '7 days'),
           ('HLY23456', 'holy', 'HOLYの分', now() + interval '7 days')
         returning id, code`,
      );
      const id = (code: string) => inv.rows.find((r) => r.code === code).id;
      try {
        await asUser(newcomer, async (c) => {
          await expectFail(c, () => c.query(`select public.redeem_staff_invite('EXP23456')`), /invite_invalid/);
        });
        await asUser(alice, async (c) => {
          await expectFail(c, () => c.query(`select public.revoke_staff_invite($1)`, [id('REV23456')]), /not_staff/);
        });
        await asUser(taniguchi, async (c) => {
          await expectFail(c, () => c.query(`select public.revoke_staff_invite($1)`, [id('HLY23456')]), /not_staff/);
          await expectFail(c, () => c.query(`select public.revoke_staff_invite($1)`, [id('EXP23456')]), /invite_not_active/);
        });
        await asUser(taniguchi, async (c) => {
          await c.query(`select public.revoke_staff_invite($1)`, [id('REV23456')]);
          await expectFail(c, () => c.query(`select public.revoke_staff_invite($1)`, [id('REV23456')]), /invite_not_active/);
          await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [newcomer]);
          await expectFail(c, () => c.query(`select public.redeem_staff_invite('REV23456')`), /invite_invalid/);
        });
      } finally {
        await asAdmin(`delete from public.staff_invites`);
      }
    });

    it('スタッフの一覧と解除は、管理できる会社の分だけ。自分は外せない', async () => {
      await asUser(alice, async (c) => {
        const r = await c.query(`select * from public.list_staff_members()`);
        expect(r.rows).toEqual([]);
        await expectFail(c, () => c.query(`select public.remove_staff_member($1)`, [taniguchi]), /not_staff/);
      });
      await asUser(taniguchi, async (c) => {
        const r = await c.query(`select org, display_name, is_me from public.list_staff_members()`);
        expect(r.rows).toEqual([{ org: 'taniguchi', display_name: '店長', is_me: true }]);
        await expectFail(c, () => c.query(`select public.remove_staff_member($1)`, [holy]), /not_staff/);
        await expectFail(c, () => c.query(`select public.remove_staff_member($1)`, [taniguchi]), /cannot_remove_self/);
      });
      await asUser(holy, async (c) => {
        const r = await c.query(`select org, is_me from public.list_staff_members()`);
        expect(r.rows).toEqual([
          { org: 'holy', is_me: true },
          { org: 'taniguchi', is_me: false },
        ]);
        await expectFail(c, () => c.query(`select public.remove_staff_member($1)`, [holy]), /cannot_remove_self/);
        await c.query(`select public.remove_staff_member($1)`, [taniguchi]);
        const after = await c.query(`select count(*)::int as n from public.list_staff_members()`);
        expect(after.rows[0].n).toBe(1);
      });
      // asUser はロールバックするので、たにぐち自動車のスタッフは残っている
      const kept = await asAdmin(`select count(*)::int as n from public.staff_members where user_id = $1`, [taniguchi]);
      expect(kept.rows[0].n).toBe(1);
    });
  });

  describe('複数台プランの課金', () => {
    const erin = randomUUID();
    const vehicles: string[] = [];

    /** 定期購入の記録を、使える期限を指定して入れる（サーバーが確認したことにする） */
    async function setSubscription(entitledUntil: string | null) {
      await asAdmin(
        `insert into public.billing_purchases (user_id, platform, kind, product_id, store_ref, entitled_until, auto_renew)
         values ($1, 'ios', 'subscription', 'ijilog_plus_monthly', 'otx_erin', $2, true)
         on conflict (platform, store_ref) do update set entitled_until = excluded.entitled_until`,
        [erin, entitledUntil],
      );
    }
    async function planStatus() {
      return asUser(erin, async (c) => (await c.query(`select public.plan_status() as s`)).rows[0].s);
    }

    beforeAll(async () => {
      await asAdmin(`insert into auth.users (id) values ($1)`, [erin]);
      await setSubscription(new Date(Date.now() + 86400000).toISOString());
      for (const name of ['1台目', '2台目', '3台目']) {
        const r = await asAdmin(
          `insert into public.vehicles (user_id, name, annual_km_estimate, oil_interval_km, created_at)
           values ($1, $2, 5000, 5000, now() - make_interval(mins => $3)) returning id`,
          [erin, name, 10 - vehicles.length],
        );
        vehicles.push(r.rows[0].id);
      }
    });

    afterAll(async () => {
      await asAdmin(`delete from auth.users where id = $1`, [erin]);
    });

    it('購入の記録は本人だけが読め、利用者は書き込めない', async () => {
      await asUser(erin, async (c) => {
        const r = await c.query(`select store_ref from public.billing_purchases`);
        expect(r.rows.map((x) => x.store_ref)).toEqual(['otx_erin']);
        await expectFail(c, () =>
          c.query(
            `insert into public.billing_purchases (user_id, platform, kind, product_id, store_ref, entitled_until)
             values ($1, 'android', 'subscription', 'x', 'tok', now() + interval '1 year')`,
            [erin],
          ),
          /permission denied/,
        );
        await expectFail(c, () => c.query(`update public.billing_purchases set entitled_until = now() + interval '1 year'`), /permission denied/);
        await expectFail(c, () => c.query(`select public.apply_plan_restore($1)`, [erin]), /permission denied/);
        await expectFail(c, () => c.query(`select * from public.vehicles_in_service`), /permission denied/);
      });
      await asUser(alice, async (c) => {
        const r = await c.query(`select count(*)::int as n from public.billing_purchases`);
        expect(r.rows[0].n).toBe(0);
      });
    });

    it('使える定期購入がある間は複数台プラン。期限を過ぎると無料プラン（2台まで）に戻り、残すクルマを選ぶまで追加できない', async () => {
      let s = await planStatus();
      expect(s).toMatchObject({ plan: 'plus', vehicleLimit: null, visibleCount: 3, mustChooseVehicle: false });
      // 複数台プランの間は、すべてのクルマがお知らせ・Ledra 連携の対象
      const all = await asAdmin(`select count(*)::int as n from public.vehicles_in_service where user_id = $1`, [erin]);
      expect(all.rows[0].n).toBe(3);
      expect(s.subscription).toMatchObject({ platform: 'ios', autoRenew: true, active: true });

      await setSubscription(new Date(Date.now() - 1000).toISOString());
      s = await planStatus();
      expect(s).toMatchObject({ plan: 'free', vehicleLimit: 2, visibleCount: 3, mustChooseVehicle: true });
      expect(s.subscription.active).toBe(false);
      await asUser(erin, async (c) => {
        await expectFail(c, () =>
          c.query(`insert into public.vehicles (name, annual_km_estimate, oil_interval_km) values ('4台目', 5000, 5000)`),
          /vehicle_limit_reached/,
        );
      });
      // 選ぶまでは、登録の古い2台だけをお知らせ・Ledra 連携の対象にする
      const inService = await asAdmin(`select id from public.vehicles_in_service where user_id = $1`, [erin]);
      expect(inService.rows.map((r) => r.id).sort()).toEqual([vehicles[0], vehicles[1]].sort());
    });

    it('残すクルマを上限の台数まで選ぶと、ほかは休止になる。休止中のクルマには書き込めず、休止の状態も自分では変えられない', async () => {
      await asUser(erin, async (c) => {
        await expectFail(c, () => c.query(`select public.keep_vehicles($1)`, [[bobVehicle]]), /vehicle_not_found/);
        await expectFail(c, () => c.query(`select public.keep_vehicles($1)`, [[vehicles[1], bobVehicle]]), /vehicle_not_found/);
        await expectFail(c, () => c.query(`select public.keep_vehicles($1)`, [[]]), /vehicle_not_found/);
        await expectFail(c, () => c.query(`select public.keep_vehicles($1)`, [vehicles]), /keep_too_many/);
        await expectFail(c, () => c.query(`select public.keep_vehicle($1)`, [bobVehicle]), /vehicle_not_found/);
        await expectFail(c, () => c.query(`update public.vehicles set plan_suspended_at = now() where id = $1`, [vehicles[0]]), /suspend_via_server/);
      });
      // 古いアプリの keep_vehicle は、選んだ1台だけを残す（確定させない）
      await asUser(erin, async (c) => {
        const r = await c.query(`select public.keep_vehicle($1) as n`, [vehicles[1]]);
        expect(r.rows[0].n).toBe(2);
      });
      await asUser(erin, async (c) => {
        const r = await c.query(`select public.keep_vehicles($1) as n`, [[vehicles[1], vehicles[2]]]);
        expect(r.rows[0].n).toBe(1);
        await c.query('commit');
      });

      const s = await planStatus();
      expect(s).toMatchObject({ plan: 'free', visibleCount: 2, mustChooseVehicle: false, suspendedRestorable: 1, suspendedNeedsFee: 0 });
      const inService = await asAdmin(`select id from public.vehicles_in_service where user_id = $1`, [erin]);
      expect(inService.rows.map((r) => r.id).sort()).toEqual([vehicles[1], vehicles[2]].sort());

      await asUser(erin, async (c) => {
        // 上限以下になったあとは、選び直しても何も休止にしない
        const again = await c.query(`select public.keep_vehicles($1) as n`, [[vehicles[1]]]);
        expect(again.rows[0].n).toBe(0);
        await expectFail(c, () => c.query(`update public.vehicles set name = 'x' where id = $1`, [vehicles[0]]), /vehicle_suspended/);
        await expectFail(c, () => c.query(`update public.vehicles set plan_suspended_at = null where id = $1`, [vehicles[0]]), /vehicle_suspended/);
        await expectFail(c, () => c.query(`delete from public.vehicles where id = $1`, [vehicles[0]]), /vehicle_suspended/);
        await expectFail(c, () =>
          c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-10-02', 'fuel', 100)`, [vehicles[0]]),
          /vehicle_suspended/,
        );
        await expectFail(c, () => c.query(`select public.register_deadline($1, 'shaken', '2027-01-01')`, [vehicles[0]]), /vehicle_suspended/);
        // 残したクルマには書ける
        await c.query(`insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-10-02', 'fuel', 100)`, [vehicles[1]]);
        // 無料プランで上限に達していれば、休止を戻せない
        const r = await c.query(`select public.restore_suspended_vehicles() as n`);
        expect(r.rows[0].n).toBe(0);
      });
    });

    it('無料プランでも上限に空きがあれば、休止から90日以内のクルマは戻せる', async () => {
      // 残したクルマのうち1台が休止になったことにして、枠を1台空ける
      await asAdmin(`update public.vehicles set plan_suspended_at = now() - interval '1 day' where id = $1`, [vehicles[2]]);
      let s = await planStatus();
      expect(s).toMatchObject({ plan: 'free', visibleCount: 1, suspendedRestorable: 2 });
      const restored = await asUser(erin, async (c) => {
        const r = await c.query(`select public.restore_suspended_vehicles() as n`);
        await c.query('commit');
        return r;
      });
      // 空きは1台。休止にしたのが新しい順に戻す
      expect(restored.rows[0].n).toBe(1);
      s = await planStatus();
      expect(s).toMatchObject({ plan: 'free', visibleCount: 2, suspendedRestorable: 1 });
      const back = await asAdmin(`select plan_suspended_at from public.vehicles where id = $1`, [vehicles[0]]);
      expect(back.rows[0].plan_suspended_at).toBeNull();
    });

    it('再契約すると、休止から90日以内のクルマは戻る。90日を過ぎたものは事務手数料を払うまで戻らない', async () => {
      // 1台は休止から91日たったことにし、もう1台を休止にする
      await asAdmin(`update public.vehicles set plan_suspended_at = now() where id = $1`, [vehicles[0]]);
      await asAdmin(`update public.vehicles set plan_suspended_at = now() - interval '91 days' where id = $1`, [vehicles[2]]);
      let s = await planStatus();
      expect(s).toMatchObject({ visibleCount: 1, suspendedRestorable: 1, suspendedNeedsFee: 1, hasUnusedRestoreFee: false });

      await setSubscription(new Date(Date.now() + 30 * 86400000).toISOString());
      let restored = await asAdmin(`select public.apply_plan_restore($1) as n`, [erin]);
      expect(restored.rows[0].n).toBe(1);
      s = await planStatus();
      expect(s).toMatchObject({ plan: 'plus', visibleCount: 2, suspendedRestorable: 0, suspendedNeedsFee: 1 });

      // 事務手数料の購入（サーバーが確認したことにする）
      await asAdmin(
        `insert into public.billing_purchases (user_id, platform, kind, product_id, store_ref)
         values ($1, 'ios', 'restore_fee', 'ijilog_restore_fee', 'tx_fee_erin')`,
        [erin],
      );
      expect((await planStatus()).hasUnusedRestoreFee).toBe(true);
      restored = await asUser(erin, async (c) => {
        const r = await c.query(`select public.restore_suspended_vehicles() as n`);
        await c.query('commit');
        return r;
      });
      expect(restored.rows[0].n).toBe(1);
      s = await planStatus();
      expect(s).toMatchObject({ visibleCount: 3, suspendedNeedsFee: 0, hasUnusedRestoreFee: false });
      const fee = await asAdmin(`select used_at from public.billing_purchases where store_ref = 'tx_fee_erin'`);
      expect(fee.rows[0].used_at).not.toBeNull();
      const inService = await asAdmin(`select count(*)::int as n from public.vehicles_in_service where user_id = $1`, [erin]);
      expect(inService.rows[0].n).toBe(3);
    });

    it('返金された定期購入では複数台プランにならない', async () => {
      await asAdmin(`update public.billing_purchases set revoked_at = now() where store_ref = 'otx_erin'`);
      expect((await planStatus()).plan).toBe('free');
    });
  });

  it('アカウント削除でデータがすべて消える', async () => {
    const carol = randomUUID();
    await asAdmin(`insert into auth.users (id) values ($1)`, [carol]);
    const v = await asAdmin(
      `insert into public.vehicles (user_id, name, annual_km_estimate, oil_interval_km) values ($1, 'C', 5000, 5000) returning id`,
      [carol],
    );
    const o = await asAdmin(
      `insert into public.oil_changes (vehicle_id, user_id, performed_on, odo_km) values ($1, $2, '2026-10-01', 100) returning id`,
      [v.rows[0].id, carol],
    );
    await asAdmin(
      `insert into public.expenses (vehicle_id, user_id, spent_on, category, amount_yen, oil_change_id) values ($1, $2, '2026-10-01', 'oil_change', 4000, $3)`,
      [v.rows[0].id, carol, o.rows[0].id],
    );
    await asAdmin(`insert into public.wear_checks (vehicle_id, user_id, kind, performed_on) values ($1, $2, 'tire', '2026-10-01')`, [v.rows[0].id, carol]);
    await asAdmin(`insert into public.consumable_records (vehicle_id, user_id, item, performed_on) values ($1, $2, 'wiper', '2026-10-01')`, [v.rows[0].id, carol]);
    await asAdmin(`insert into public.consumable_settings (vehicle_id, user_id, item, interval_months) values ($1, $2, 'wiper', 12)`, [v.rows[0].id, carol]);
    await asAdmin(
      `insert into public.input_sessions (user_id, vehicle_id, kind, mode, method, outcome, opened_at, finished_at) values ($1, $2, 'tire', 'new', 'manual', 'abandoned', now(), now())`,
      [carol, v.rows[0].id],
    );
    await asAdmin(`delete from auth.users where id = $1`, [carol]);
    for (const t of ['profiles', 'vehicles', 'oil_changes', 'expenses', 'wear_checks', 'consumable_records', 'consumable_settings', 'input_sessions']) {
      const col = t === 'profiles' ? 'id' : 'user_id';
      const r = await asAdmin(`select count(*)::int as n from public.${t} where ${col} = $1`, [carol]);
      expect(r.rows[0].n, t).toBe(0);
    }
  });
});
