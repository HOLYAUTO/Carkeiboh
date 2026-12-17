// 事前通知の配信（毎日 日本時間 9:00、pg_cron から呼ぶ）。
// 予測は日々変わるため、端末の予約通知に頼らず、毎朝サーバーで計算して送る。
import { addDays, toJstDate, isIsoDate } from '../_shared/domain/dates.ts';
import { birthdayCelebration, vehicleCelebrations } from '../_shared/domain/celebrations.ts';
import { wearNotifications } from '../_shared/domain/health.ts';
import { effectiveOdo } from '../_shared/domain/odo.ts';
import { RECALL_NOTIFY_RECENT_DAYS, recallLookupKeys, recallNotifications, type RecallLike, type VinRange } from '../_shared/domain/recalls.ts';
import { buildVehicleState, vehicleNotifications } from '../_shared/domain/vehicle.ts';
import {
  toVehicleData,
  type ConsumableRecordRow,
  type ConsumableSettingRow,
  type DeadlineRow,
  type MeterReplacementRow,
  type OdometerPointRow,
  type OilChangeRow,
  type VehicleRow,
} from '../_shared/db-mapping.ts';
import { sendPush } from '../_shared/expo-push.ts';
import { handle, HttpError, json, readJson, requireCronSecret, requirePost } from '../_shared/http.ts';
import { adminClient, type SupabaseClient } from '../_shared/supabase.ts';

interface Body {
  /** 試験用：日付を指定して実行する（テスト端末で各タイミングの通知を確かめるため） */
  today?: string;
  /** 試験用：特定の利用者だけに送る */
  userId?: string;
  /** 試験用：送らずに内容だけ返す */
  dryRun?: boolean;
}

const PAGE = 200;

async function rowsFor<T>(admin: SupabaseClient, table: string, columns: string, vehicleIds: string[]): Promise<T[]> {
  const { data, error } = await admin.from(table).select(columns).in('vehicle_id', vehicleIds);
  if (error) throw error;
  return (data ?? []) as T[];
}

function groupBy<T extends { vehicle_id: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) map.set(r.vehicle_id, [...(map.get(r.vehicle_id) ?? []), r]);
  return map;
}

/** 最近の届け出のうち、このページのクルマの型式・車台の記号に関係しそうなもの */
async function loadRecentRecalls(
  admin: SupabaseClient,
  identities: { modelCode: string | null; chassisNumber: string | null }[],
  today: string,
): Promise<(RecallLike & { part: string | null })[]> {
  const keys = identities.map(recallLookupKeys);
  const codes = [...new Set(keys.map((k) => k.modelCode).filter((c): c is string => !!c))];
  const frames = [...new Set(keys.map((k) => k.frame).filter((f): f is string => !!f))];
  if (codes.length === 0 && frames.length === 0) return [];
  const since = addDays(today, -RECALL_NOTIFY_RECENT_DAYS);
  const rows = new Map<string, Record<string, unknown>>();
  for (const [column, values] of [['model_codes', codes], ['frames', frames]] as const) {
    if (values.length === 0) continue;
    const { data, error } = await admin
      .from('recalls')
      .select('id, kind, notified_on, part, model_codes, vin_ranges')
      .eq('status', 'parsed')
      .gte('notified_on', since)
      .overlaps(column, values);
    if (error) throw error;
    for (const r of data ?? []) rows.set(r.id as string, r);
  }
  return [...rows.values()].map((r) => ({
    id: r.id as string,
    kind: r.kind === 'improvement' ? 'improvement' : 'recall',
    notifiedOn: (r.notified_on as string | null) ?? null,
    part: (r.part as string | null) ?? null,
    modelCodes: (r.model_codes as string[]) ?? [],
    vinRanges: (r.vin_ranges as VinRange[]) ?? [],
  }));
}

Deno.serve(
  handle(async (req) => {
    requirePost(req);
    requireCronSecret(req);
    const body = await readJson<Body>(req).catch(() => ({}) as Body);
    if (body.today && !isIsoDate(body.today)) throw new HttpError(400, 'invalid_today');
    const today = body.today ?? toJstDate(new Date());
    const admin = adminClient();

    const summary = { today, vehicles: 0, notifications: 0, sent: 0, removedTokens: 0, preview: [] as unknown[] };

    for (let from = 0; ; from += PAGE) {
      // 手放したクルマ・複数台プランの解約で休止中のクルマには送らない
      let q = admin.from('vehicles_in_service').select('*').order('id').range(from, from + PAGE - 1);
      if (body.userId) q = q.eq('user_id', body.userId);
      const { data: vehicles, error } = await q;
      if (error) throw error;
      if (!vehicles || vehicles.length === 0) break;

      const ids = vehicles.map((v) => v.id as string);
      const ownerIds = [...new Set(vehicles.map((v) => v.user_id as string))];
      // 家族での共有：「通知を受け取る」にしたメンバーにも送る（家族での共有、docs/family-sharing-design.md）
      const memberRows = (await rowsFor<{ vehicle_id: string; user_id: string; notify: boolean }>(admin, 'vehicle_members', 'vehicle_id, user_id, notify', ids))
        .filter((m) => m.notify);
      const membersBy = groupBy(memberRows);
      const userIds = [...new Set([...ownerIds, ...memberRows.map((m) => m.user_id)])];
      const [oil, points, meters, deadlines, logs, tokens, consumables, consumableSettings, wearChecks] = await Promise.all([
        rowsFor<OilChangeRow>(admin, 'oil_changes', '*', ids),
        rowsFor<OdometerPointRow>(admin, 'odometer_points', 'vehicle_id, date, odo_km, source', ids),
        rowsFor<MeterReplacementRow>(admin, 'meter_replacements', '*', ids),
        rowsFor<DeadlineRow>(admin, 'deadlines', '*', ids),
        rowsFor<{ vehicle_id: string; key: string }>(admin, 'notification_log', 'vehicle_id, key', ids),
        admin.from('push_tokens').select('token, user_id').in('user_id', userIds),
        rowsFor<ConsumableRecordRow>(admin, 'consumable_records', '*', ids),
        rowsFor<ConsumableSettingRow>(admin, 'consumable_settings', '*', ids),
        rowsFor<{ id: string; vehicle_id: string; kind: 'tire' | 'brake'; performed_on: string; odo_km: number | null; replaced: boolean; remaining_mm: number | string | null }>(
          admin,
          'wear_checks',
          'id, vehicle_id, kind, performed_on, odo_km, replaced, remaining_mm',
          ids,
        ),
      ]);
      if (tokens.error) throw tokens.error;
      // お祝い（誕生日・納車記念日・走行距離の節目）。誕生日は利用者ごとに1回なので、いちばん先に登録したクルマに付けて送る
      const [celebrationSettings, firstVehicles] = await Promise.all([
        admin.from('celebration_settings').select('user_id, birthday_md, notify').in('user_id', ownerIds),
        admin.from('vehicles_in_service').select('id, user_id').in('user_id', ownerIds).order('created_at').order('id'),
      ]);
      if (celebrationSettings.error) throw celebrationSettings.error;
      if (firstVehicles.error) throw firstVehicles.error;
      const celebrationBy = new Map((celebrationSettings.data ?? []).map((c) => [c.user_id as string, c as { birthday_md: string | null; notify: boolean }]));
      const firstVehicleBy = new Map<string, string>();
      for (const fv of firstVehicles.data ?? []) if (!firstVehicleBy.has(fv.user_id)) firstVehicleBy.set(fv.user_id, fv.id);
      const oilBy = groupBy(oil);
      const pointsBy = groupBy(points);
      const metersBy = groupBy(meters);
      const deadlinesBy = groupBy(deadlines);
      const logsBy = groupBy(logs);
      const consumablesBy = groupBy(consumables);
      const consumableSettingsBy = groupBy(consumableSettings);
      const wearChecksBy = groupBy(wearChecks);
      // リコール：車検証の型式・車台番号と、最近の届け出を照らし合わせる（車台番号はサーバーの中だけで使う）
      const [certRows, statusRows] = await Promise.all([
        rowsFor<{ vehicle_id: string; model_code: string | null; chassis_number: string | null }>(admin, 'vehicle_certificates', 'vehicle_id, model_code, chassis_number', ids),
        rowsFor<{ vehicle_id: string; recall_id: string }>(admin, 'vehicle_recall_statuses', 'vehicle_id, recall_id', ids),
      ]);
      const certBy = new Map(certRows.map((c) => [c.vehicle_id, { modelCode: c.model_code, chassisNumber: c.chassis_number }]));
      const resolvedBy = groupBy(statusRows);
      const recentRecalls = await loadRecentRecalls(admin, [...certBy.values()], today);
      const tokensBy = new Map<string, string[]>();
      for (const t of tokens.data ?? []) tokensBy.set(t.user_id, [...(tokensBy.get(t.user_id) ?? []), t.token]);

      for (const v of vehicles as VehicleRow[]) {
        summary.vehicles++;
        const userTokens = tokensBy.get(v.user_id) ?? [];
        const memberTokens = (membersBy.get(v.id) ?? []).flatMap((m) => tokensBy.get(m.user_id) ?? []);
        // 通知を許可していない利用者には送らない（記録もしないので、許可した後に今の段階が届く）
        if (userTokens.length === 0 && memberTokens.length === 0 && !body.dryRun) continue;

        const data = toVehicleData(v, {
          oilChanges: oilBy.get(v.id) ?? [],
          points: pointsBy.get(v.id) ?? [],
          meterReplacements: metersBy.get(v.id) ?? [],
          deadlines: deadlinesBy.get(v.id) ?? [],
          consumableRecords: consumablesBy.get(v.id) ?? [],
          consumableSettings: consumableSettingsBy.get(v.id) ?? [],
        });
        const sent = new Set((logsBy.get(v.id) ?? []).map((l) => l.key));
        const readings = buildVehicleState(data, today).readings;
        // ownerOnly：持ち主本人あての通知（誕生日）。家族には送らない
        const pending: { kind: string; keys: string[]; title: string; body: string; ownerOnly?: boolean }[] = vehicleNotifications(data, today, sent);
        // タイヤの溝・ブレーキパッドの残りが少ない記録（通知のオン・オフは「消耗品・空気圧」に従う）
        if (data.settings.consumable !== false) {
          pending.push(
            ...wearNotifications({
              vehicleName: v.name,
              today,
              checks: (wearChecksBy.get(v.id) ?? []).map((w) => ({
                id: w.id,
                kind: w.kind,
                date: w.performed_on,
                replaced: w.replaced,
                remainingMm: w.remaining_mm != null ? Number(w.remaining_mm) : null,
                odoKm: w.odo_km != null ? effectiveOdo({ date: w.performed_on, odoKm: w.odo_km }, data.meterReplacements) : null,
              })),
              sentKeys: sent,
              pace: { readings, annualKmEstimate: v.annual_km_estimate, distanceUnit: data.distanceUnit },
            }),
          );
        }
        // リコール・改善対策の届け出（通知の設定に関係なく知らせる。安全に関わるため）
        const identity = certBy.get(v.id);
        if (identity && recentRecalls.length > 0) {
          pending.push(
            ...recallNotifications({
              vehicleName: v.name,
              today,
              vehicle: identity,
              recalls: recentRecalls,
              resolved: new Set((resolvedBy.get(v.id) ?? []).map((r) => r.recall_id)),
              sentKeys: sent,
            }),
          );
        }
        // お祝いの通知。設定が無い（登録していない）ときは納車日・走行距離の節目だけで、既定はオン
        const celebration = celebrationBy.get(v.user_id);
        if (celebration?.notify ?? true) {
          const found = [
            ...(firstVehicleBy.get(v.user_id) === v.id ? [birthdayCelebration(celebration?.birthday_md ?? null, today)] : []),
            ...vehicleCelebrations({
              vehicleName: v.name,
              today,
              deliveredOn: v.delivered_on ?? v.purchased_on ?? null,
              readings,
              unit: v.distance_unit === 'mile' ? 'mile' : 'km',
            }),
          ];
          for (const c of found) {
            if (c && !sent.has(c.key)) pending.push({ kind: 'celebration', keys: [c.key], title: c.title, body: c.body, ownerOnly: c.kind === 'birthday' });
          }
        }
        summary.notifications += pending.length;
        if (body.dryRun) {
          summary.preview.push(...pending.map((n) => ({ vehicleId: v.id, ...n })));
          continue;
        }

        for (const n of pending) {
          const recipients = [...new Set([...userTokens, ...(n.ownerOnly ? [] : memberTokens)])];
          // 送り先がいない（持ち主が通知を許可していない誕生日など）ときは、記録もしない（許可した後に届くように）
          if (recipients.length === 0) continue;
          // 先に送信済みとして記録し、同時実行や再実行で二重に送らないようにする
          const { data: claimed, error: claimError } = await admin
            .from('notification_log')
            .upsert(
              n.keys.map((key) => ({ vehicle_id: v.id, user_id: v.user_id, key, title: n.title, body: n.body })),
              { onConflict: 'vehicle_id,key', ignoreDuplicates: true },
            )
            .select('id');
          if (claimError) throw claimError;
          if (!claimed || claimed.length === 0) continue;

          try {
            const result = await sendPush(
              recipients.map((to) => ({ to, title: n.title, body: n.body, data: { kind: n.kind, vehicleId: v.id } })),
            );
            summary.sent += result.accepted.length;
            if (result.unregistered.length > 0) {
              await admin.from('push_tokens').delete().in('token', result.unregistered);
              summary.removedTokens += result.unregistered.length;
            }
          } catch (e) {
            // 送れなかった分は記録を戻し、次の回に送り直す
            await admin.from('notification_log').delete().in('id', claimed.map((c) => c.id));
            console.error(e);
          }
        }
      }
      if (vehicles.length < PAGE) break;
    }

    console.log('notify-dispatch', { ...summary, preview: summary.preview.length });
    return json(summary);
  }),
);
