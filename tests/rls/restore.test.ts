/**
 * 機種変更を想定した復旧の試験（開発構想 6章「無料の引き継ぎと復旧の試験」。手順は docs/restore-test.md）。
 *
 * 記録・期限・通知の設定・複数台プランは、すべてサーバー（Supabase）に利用者ごとに持ち、端末には持たない。
 * 新しい端末で同じアカウントにログインし直したとき（＝同じ利用者 ID の新しいセッション）に、
 * 古い端末で入れたものがすべて読めることを、DB の権限（RLS）込みで確かめる。
 * 端末の中だけに持つもの（表示の色・アプリのロック・選んでいるクルマ・給油の検知）は引き継がない（docs/restore-test.md の表）。
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.RLS_DATABASE_URL;
const pool = url ? new pg.Pool({ connectionString: url }) : null;

/** 指定の利用者としてトランザクション内で実行し、最後に必ずロールバックする（rls.test.ts と同じ） */
async function asUser<T>(userId: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool!.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    return await fn(c);
  } finally {
    await c.query('rollback');
    c.release();
  }
}

/** 古い端末での操作。利用者として書いて確定させる */
async function onOldDevice(userId: string, statements: [string, unknown[]][]) {
  const c = await pool!.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    const results = [];
    for (const [sql, params] of statements) results.push(await c.query(sql, params));
    await c.query('commit');
    return results;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

const user = randomUUID();
const other = randomUUID();
let vehicleId = '';
let secondVehicleId = '';

describe.skipIf(!pool)('機種変更の復旧', () => {
  beforeAll(async () => {
    await pool!.query(`insert into auth.users (id, email) values ($1, 'restore@example.com'), ($2, 'other-restore@example.com')`, [user, other]);
    // 複数台プラン（ストアの購入はサーバーの billing-verify が書く）
    await pool!.query(`update public.profiles set plan = 'plus' where id = $1`, [user]);
    await pool!.query(
      `insert into public.billing_purchases (user_id, platform, kind, product_id, store_ref, entitled_until, auto_renew)
       values ($1, 'ios', 'subscription', 'ijilog_plus_monthly', 'orig_restore_1', now() + interval '20 days', true)`,
      [user],
    );
    // 古い端末で、クルマ2台・記録・期限・通知の設定を入れる
    const [v1, v2] = await onOldDevice(user, [
      [`insert into public.vehicles (name, annual_km_estimate, oil_interval_km, oil_interval_months, notify_car_tax, notify_insurance) values ('いつものクルマ', 8000, 5000, 6, true, false) returning id`, []],
      [`insert into public.vehicles (name, annual_km_estimate, oil_interval_km, oil_interval_months) values ('2台目', 5000, 5000, 6) returning id`, []],
    ]);
    vehicleId = v1.rows[0].id;
    secondVehicleId = v2.rows[0].id;
    await onOldDevice(user, [
      [`insert into public.odometer_readings (vehicle_id, read_on, odo_km, source) values ($1, '2026-10-01', 41200, 'onboarding')`, [vehicleId]],
      [`insert into public.oil_changes (vehicle_id, performed_on, odo_km) values ($1, '2026-10-15', 41500)`, [vehicleId]],
      [`insert into public.expenses (vehicle_id, spent_on, category, amount_yen) values ($1, '2026-11-01', 'fuel', 5000)`, [vehicleId]],
      [`insert into public.deadlines (vehicle_id, kind, due_on) values ($1, 'shaken', '2027-06-30')`, [vehicleId]],
      [`insert into public.push_tokens (token, platform) values ('ExponentPushToken[old-device]', 'ios')`, []],
    ]);
  });

  afterAll(async () => {
    await pool?.query(`delete from auth.users where id in ($1, $2)`, [user, other]);
    await pool?.end();
  });

  it('ログインし直すと、クルマ・記録・期限が戻る', async () => {
    await asUser(user, async (c) => {
      const vehicles = await c.query(`select id, name from public.vehicles order by created_at`);
      expect(vehicles.rows.map((r) => r.name)).toEqual(['いつものクルマ', '2台目']);
      expect((await c.query(`select odo_km from public.odometer_readings where vehicle_id = $1`, [vehicleId])).rows).toEqual([{ odo_km: 41200 }]);
      expect((await c.query(`select odo_km from public.oil_changes where vehicle_id = $1`, [vehicleId])).rowCount).toBe(1);
      expect((await c.query(`select amount_yen from public.expenses where vehicle_id = $1`, [vehicleId])).rows).toEqual([{ amount_yen: 5000 }]);
      const deadline = await c.query(`select kind, to_char(due_on, 'YYYY-MM-DD') as due_on, status from public.deadlines where vehicle_id = $1`, [vehicleId]);
      expect(deadline.rows).toEqual([{ kind: 'shaken', due_on: '2027-06-30', status: 'active' }]);
    });
  });

  it('通知の設定（項目ごとのオン・オフ）が戻る', async () => {
    await asUser(user, async (c) => {
      const v = await c.query(`select notify_car_tax, notify_insurance, notify_oil from public.vehicles where id = $1`, [vehicleId]);
      expect(v.rows[0]).toEqual({ notify_car_tax: true, notify_insurance: false, notify_oil: true });
    });
  });

  it('複数台プランが戻り、2台とも使える（ストアの「購入を復元」を待たずにサーバーの記録で分かる）', async () => {
    await asUser(user, async (c) => {
      expect((await c.query(`select plan from public.profiles where id = $1`, [user])).rows[0].plan).toBe('plus');
      const p = await c.query(`select kind, entitled_until > now() as active from public.billing_purchases`);
      expect(p.rows).toEqual([{ kind: 'subscription', active: true }]);
      expect((await c.query(`select id from public.vehicles where id = $1`, [secondVehicleId])).rowCount).toBe(1);
    });
  });

  it('新しい端末の通知の宛先を登録できる（古い端末の宛先も、本人だけが消せる）', async () => {
    await asUser(user, async (c) => {
      await c.query(`insert into public.push_tokens (token, platform) values ('ExponentPushToken[new-device]', 'android')`);
      const tokens = await c.query(`select token from public.push_tokens order by created_at, token`);
      expect(tokens.rows.map((r) => r.token).sort()).toEqual(['ExponentPushToken[new-device]', 'ExponentPushToken[old-device]']);
      await c.query(`delete from public.push_tokens where token = 'ExponentPushToken[old-device]'`);
      expect((await c.query(`select 1 from public.push_tokens`)).rowCount).toBe(1);
    });
  });

  it('別のアカウントでログインしても、ほかの人のデータは戻らない', async () => {
    await asUser(other, async (c) => {
      for (const t of ['vehicles', 'expenses', 'deadlines', 'oil_changes', 'billing_purchases', 'push_tokens']) {
        expect((await c.query(`select 1 from public.${t}`)).rowCount, t).toBe(0);
      }
    });
  });
});
