-- 開発構想（2026-10-23 の「開発構想・技術検証提案」）で不足していた項目（2026-11-29）
--
-- 1) vehicles：使用用途・取得/契約形態・減価償却・変速機・駆動方式・指定空気圧・オイルの規格/粘度/量・
--    周期の出どころ（メーカー指定かご自身の設定か）・購入と売却の金額。すべて任意
-- 2) deadlines：自賠責保険の満期（compulsory_insurance）を追加
-- 3) expenses：「修理」（repair）を「整備・点検」と分けて記録できるようにする。整備・修理の記録に、
--    点検か交換か（work_kind）と、交換した部品・作業（parts）を持つ
-- 4) consumable_records / consumable_settings：ワイパー・エアクリーナー・エアコンフィルター・燃料フィルター・
--    空気圧点検などの消耗品の交換・点検の記録と、品目ごとの周期・通知・予約
-- 5) odometer_points：消耗品の記録の走行距離もペースの計算に使う
-- 6) vehicles_in_service：vehicles に足した列を含めて作り直す

-- ---------------------------------------------------------------------------
-- 1) 車両のプロフィール
-- ---------------------------------------------------------------------------
alter table public.vehicles
  -- 使用用途（車検証の用途・自家用/事業用とは別に、利用者の使い方として持つ）
  add column use_purpose text check (use_purpose is null or use_purpose in ('private', 'delivery', 'taxi', 'business', 'other')),
  -- 取得・契約形態
  add column acquisition_type text check (
    acquisition_type is null or acquisition_type in ('cash', 'loan', 'residual_loan', 'lease', 'residual_lease', 'other')
  ),
  -- 減価償却の状態（任意のメモ。例：償却中・償却済み）
  add column depreciation_note text check (depreciation_note is null or char_length(depreciation_note) <= 100),
  add column transmission text check (transmission is null or transmission in ('at', 'mt', 'cvt', 'other')),
  add column drivetrain text check (drivetrain is null or drivetrain in ('2wd', '4wd')),
  -- 指定空気圧（運転席ドアのラベルの値、kPa）。実際に測った値は consumable_records に分けて持つ
  add column tire_pressure_front_kpa smallint check (tire_pressure_front_kpa is null or tire_pressure_front_kpa between 100 and 900),
  add column tire_pressure_rear_kpa smallint check (tire_pressure_rear_kpa is null or tire_pressure_rear_kpa between 100 and 900),
  -- オイルの適合（取扱説明書・整備工場で確かめた値を利用者が入れる。アプリは推測しない）
  add column oil_spec text check (oil_spec is null or char_length(oil_spec) <= 60),
  add column oil_viscosity text check (oil_viscosity is null or char_length(oil_viscosity) <= 20),
  add column oil_capacity_l numeric(4, 1) check (oil_capacity_l is null or (oil_capacity_l > 0 and oil_capacity_l <= 50)),
  -- 周期の出どころ：maker = メーカー指定の周期、user = ご自身の設定。null は未確認
  add column oil_interval_source text check (oil_interval_source is null or oil_interval_source in ('maker', 'user')),
  add column filter_interval_source text check (filter_interval_source is null or filter_interval_source in ('maker', 'user')),
  -- 消耗品の通知（品目ごとのオン・オフは consumable_settings）
  add column notify_consumables boolean not null default true,
  -- 購入と売却（トータルコストの計算に使う）
  add column purchased_on date,
  add column purchase_price_yen integer check (purchase_price_yen is null or purchase_price_yen between 0 and 999999999),
  add column sold_on date,
  add column sale_price_yen integer check (sale_price_yen is null or sale_price_yen between 0 and 999999999);

-- ---------------------------------------------------------------------------
-- 2) 自賠責保険の満期
-- ---------------------------------------------------------------------------
alter table public.deadlines drop constraint deadlines_kind_check;
alter table public.deadlines add constraint deadlines_kind_check
  check (kind in ('shaken', 'inspection_legal', 'inspection_voluntary', 'insurance', 'compulsory_insurance'));

-- ---------------------------------------------------------------------------
-- 3) 修理
-- ---------------------------------------------------------------------------
alter table public.expenses drop constraint expenses_category_check;
alter table public.expenses add constraint expenses_category_check check (category in (
  'oil_change', 'fuel', 'maintenance', 'repair', 'shaken', 'insurance',
  'car_tax', 'parking_toll', 'loan_lease', 'other'
));
alter table public.expenses
  -- inspection = 点検だけ、replacement = 部品を交換した、both = 点検と交換。整備・修理の記録だけで使う
  add column work_kind text check (work_kind is null or work_kind in ('inspection', 'replacement', 'both')),
  add column parts text check (parts is null or char_length(parts) <= 200),
  add constraint expenses_work_details_category check (
    (work_kind is null and parts is null) or category in ('maintenance', 'repair')
  );

-- ---------------------------------------------------------------------------
-- 4) 消耗品
-- ---------------------------------------------------------------------------
create table public.consumable_records (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item text not null check (item in (
    'tire_pressure', 'wiper', 'air_filter', 'ac_filter', 'fuel_filter', 'battery',
    'coolant', 'brake_fluid', 'atf', 'mt_oil', 'diff_oil'
  )),
  performed_on date not null,
  odo_km integer check (odo_km between 0 and 2000000),
  -- replaced = 交換した、checked = 点検・補充だけ
  action text not null default 'replaced' check (action in ('replaced', 'checked')),
  -- 空気圧点検で測った値（kPa）。指定空気圧（vehicles）とは分けて持つ
  measured_front_kpa smallint check (measured_front_kpa is null or measured_front_kpa between 0 and 900),
  measured_rear_kpa smallint check (measured_rear_kpa is null or measured_rear_kpa between 0 and 900),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (vehicle_id, user_id) references public.vehicles (id, user_id) on delete cascade
);

create index consumable_records_vehicle_idx on public.consumable_records (vehicle_id, item, performed_on);

create trigger consumable_records_set_updated_at
  before update on public.consumable_records
  for each row execute function public.set_updated_at();

create table public.consumable_settings (
  vehicle_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item text not null check (item in (
    'tire_pressure', 'wiper', 'air_filter', 'ac_filter', 'fuel_filter', 'battery',
    'coolant', 'brake_fluid', 'atf', 'mt_oil', 'diff_oil'
  )),
  interval_km integer check (interval_km is null or interval_km between 100 and 300000),
  interval_months smallint check (interval_months is null or interval_months between 1 and 120),
  -- maker = メーカー指定の周期、user = ご自身の設定
  interval_source text not null default 'user' check (interval_source in ('maker', 'user')),
  notify boolean not null default true,
  -- 整備工場に予約した日。予約済みのあいだは事前のお知らせを止める
  reserved_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (vehicle_id, item),
  check (interval_km is not null or interval_months is not null),
  foreign key (vehicle_id, user_id) references public.vehicles (id, user_id) on delete cascade
);

create trigger consumable_settings_set_updated_at
  before update on public.consumable_settings
  for each row execute function public.set_updated_at();

alter table public.consumable_records enable row level security;
alter table public.consumable_settings enable row level security;
revoke all on public.consumable_records from anon;
revoke all on public.consumable_settings from anon;

create policy "consumable_records: 本人のみ" on public.consumable_records for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "consumable_settings: 本人のみ" on public.consumable_settings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 手放したクルマには記録・設定を足せない（ほかの記録と同じ）
create trigger consumable_records_ensure_vehicle_active
  before insert or update or delete on public.consumable_records
  for each row execute function public.ensure_vehicle_active();
create trigger consumable_settings_ensure_vehicle_active
  before insert or update or delete on public.consumable_settings
  for each row execute function public.ensure_vehicle_active();

-- ---------------------------------------------------------------------------
-- 5) 走行距離の点（列の並びと型は元のビューと同じ）
-- ---------------------------------------------------------------------------
create or replace view public.odometer_points
with (security_invoker = true)
as
  select vehicle_id, user_id, read_on as date, odo_km, 'reading'::text as source
    from public.odometer_readings
  union all
  select vehicle_id, user_id, performed_on, odo_km, 'oil_change'
    from public.oil_changes
  union all
  select vehicle_id, user_id, spent_on, odo_km, 'expense'
    from public.expenses
   where odo_km is not null and oil_change_id is null
  union all
  select vehicle_id, user_id, performed_on, odo_km, 'wear_check'
    from public.wear_checks
   where odo_km is not null
  union all
  select vehicle_id, user_id, performed_on, odo_km, 'consumable'
    from public.consumable_records
   where odo_km is not null;

-- ---------------------------------------------------------------------------
-- 6) 通知の配信で読む、使っているクルマの一覧（足した列を含める）
-- ---------------------------------------------------------------------------
create or replace view public.vehicles_in_service
with (security_invoker = true)
as
select v.*
  from public.vehicles v
 where v.id in (
   select r.id
     from (
       select id, user_id, row_number() over (partition by user_id order by created_at, id) as rn
         from public.vehicles
        where status = 'active' and plan_suspended_at is null
     ) r
    where r.rn <= public.vehicle_limit(public.effective_plan(r.user_id))
 );
