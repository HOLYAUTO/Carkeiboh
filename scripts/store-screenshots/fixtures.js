/* eslint-disable */
// ストアのスクリーンショット用のデモデータ（docs/store/screenshots.md）。Supabase への問い合わせに、この中身を返す。本番のデータは使わない
const UID = '11111111-1111-4111-8111-111111111111';
const VID = '22222222-2222-4222-8222-222222222222';
const ts = d => d + 'T09:00:00+09:00';
const vehicle = { id: VID, user_id: UID, name: 'N-BOX', plate_number: null, annual_km_estimate: 9000,
  oil_interval_km: 5000, oil_interval_months: 6, filter_interval_km: 10000, filter_interval_months: 12,
  notify_oil: true, notify_filter: true, notify_shaken: true, notify_inspection: true, notify_insurance: true, notify_car_tax: true, notify_consumables: true,
  photo_path: null, photo_updated_at: null, distance_unit: 'km', business_use_percent: null,
  vehicle_class: 'kei', displacement_cc: 658, first_registered_on: '2022-03-15', powertrain: 'gasoline', vehicle_weight_kg: 890,
  usage: 'private', business_class: null, seating_capacity: 4, max_load_kg: null, gross_weight_kg: 1110, use_purpose: 'passenger',
  acquisition_type: 'purchase', depreciation_note: null, status: 'active', plan_suspended_at: null, created_at: ts('2025-04-01') };
const oil = [
  { id: 'o1', vehicle_id: VID, performed_on: '2026-08-20', odo_km: 38420, oil_changed: true, filter_changed: true, source: 'manual', shop_name: 'たにぐち自動車', ledra_record_id: null, created_at: ts('2026-08-20') },
  { id: 'o2', vehicle_id: VID, performed_on: '2026-02-14', odo_km: 33900, oil_changed: true, filter_changed: false, source: 'manual', shop_name: 'たにぐち自動車', ledra_record_id: null, created_at: ts('2026-02-14') },
];
const exp = [];
let n = 0;
const fuelDays = ['2026-01-09','2026-01-28','2026-02-16','2026-03-07','2026-03-26','2026-04-14','2026-05-03','2026-05-22','2026-06-10','2026-06-29','2026-07-18','2026-08-06','2026-08-25','2026-09-13','2026-10-02','2026-10-21','2026-11-09','2026-11-28','2026-12-08'];
let odo = 33000;
for (const d of fuelDays) { odo += 410 + (n % 3) * 25; const l = 22 + (n % 4) * 1.3; const price = 168 + (n % 3);
  exp.push({ id: 'f' + n, vehicle_id: VID, spent_on: d, category: 'fuel', amount_yen: Math.round(l * price), odo_km: odo, oil_change_id: null, note: null,
    fuel_liters: l.toFixed(2), fuel_unit_price: String(price), fuel_type: 'regular', fuel_price_basis: 'tax_included', fuel_full_tank: true,
    on_account: false, entered_amount_yen: null, exempt_yen: null, source: 'manual', created_at: ts(d) }); n++; }
const other = (id, d, category, amount_yen, note) => ({ id, vehicle_id: VID, spent_on: d, category, amount_yen, odo_km: null, oil_change_id: null, note,
  fuel_liters: null, fuel_unit_price: null, fuel_type: null, fuel_price_basis: null, fuel_full_tank: null, on_account: false, entered_amount_yen: null, exempt_yen: null, source: 'manual', created_at: ts(d) });
for (const m of ['01','02','03','04','05','06','07','08','09','10','11','12']) { exp.push(other('p' + m, `2026-${m}-01`, 'parking_toll', 8000, '月極駐車場')); exp.push(other('i' + m, `2026-${m}-05`, 'insurance', 3200, '任意保険')); }
exp.push(other('m1', '2026-08-20', 'oil_change', 6600, 'オイル・フィルター交換')); exp.push(other('m2', '2026-02-14', 'oil_change', 4400, 'オイル交換')); exp.push(other('m3', '2026-06-18', 'maintenance', 12100, '12か月点検')); exp.push(other('h1', '2026-04-29', 'parking_toll', 3480, '高速代'));
exp.push(other('t1', '2026-05-20', 'car_tax', 10800, '軽自動車税'));
exp.push(other('w1', '2026-10-02', 'other', 1200, '洗車'));
const deadlines = [
  { id: 'd1', vehicle_id: VID, kind: 'shaken', due_on: '2027-03-14', status: 'active' },
  { id: 'd2', vehicle_id: VID, kind: 'insurance', due_on: '2027-01-20', status: 'active' },
  { id: 'd3', vehicle_id: VID, kind: 'car_tax', due_on: '2027-05-31', status: 'active' },
];
const readings = [{ id: 'r1', vehicle_id: VID, read_on: '2026-12-06', odo_km: odo, source: 'manual', created_at: ts('2026-12-06') }];
const points = [...oil.map(o => ({ vehicle_id: VID, date: o.performed_on, odo_km: o.odo_km, source: 'oil_change' })),
  ...exp.filter(e => e.odo_km).map(e => ({ vehicle_id: VID, date: e.spent_on, odo_km: e.odo_km, source: 'expense' }))];
const tables = { vehicles: [vehicle], oil_changes: oil, expenses: exp, deadlines, odometer_readings: readings, odometer_points: points };
module.exports = (method, u) => {
  const m = u.pathname.match(/^\/rest\/v1\/(.+)$/); if (!m) return null;
  const t = m[1];
  if (t === 'rpc/plan_status') return { plan: 'free', vehicle_limit: 2, active_vehicles: 1 };
  if (t === 'profiles') return (u.search.includes('select=') && !u.search.includes('display_name')) ? [{ shop_news_opt_in: true, announcements_seen_at: '2026-12-12T00:00:00Z', display_name: 'デモ' }] : [{ shop_news_opt_in: true, announcements_seen_at: '2026-12-12T00:00:00Z', display_name: 'デモ' }];
  if (tables[t] && method === 'GET') return tables[t];
  return null;
};
module.exports.tables = tables;
