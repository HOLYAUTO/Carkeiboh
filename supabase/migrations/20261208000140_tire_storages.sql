-- タイヤの保管（開発構想 7章）。夏・冬タイヤなどを整備工場・タイヤ店・自宅などに預けた記録。
-- 預け先・預けた日・引き取った日・本数・溝の残り（いちばん浅いところ）を、利用者が入れる。
-- 番号の 000140 は、同じ日の別の作業（000001〜000139）とぶつからないようにするため（社内資料/要確認一覧.md 142）

create table public.tire_storages (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- summer = 夏タイヤ、winter = 冬タイヤ（スタッドレス）、all_season = オールシーズン、other = その他
  season text not null default 'other' check (season in ('summer', 'winter', 'all_season', 'other')),
  storage_place text not null check (char_length(btrim(storage_place)) between 1 and 80),
  stored_on date not null,
  -- 引き取った日。保管中は null
  returned_on date check (returned_on is null or returned_on >= stored_on),
  tire_count smallint not null default 4 check (tire_count between 1 and 8),
  -- 溝の残り（いちばん浅いところ、mm）。新品は 8mm 前後
  tread_mm numeric(3, 1) check (tread_mm is null or tread_mm between 0 and 20),
  -- タイヤのサイズ（例：195/65R15）・製造年週などのメモ
  tire_size text check (tire_size is null or char_length(tire_size) <= 40),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (vehicle_id, user_id) references public.vehicles (id, user_id) on delete cascade
);

create index tire_storages_vehicle_idx on public.tire_storages (vehicle_id, stored_on desc);

create trigger tire_storages_set_updated_at
  before update on public.tire_storages
  for each row execute function public.set_updated_at();

alter table public.tire_storages enable row level security;
revoke all on public.tire_storages from anon;

create policy "tire_storages: 本人のみ" on public.tire_storages for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 手放したクルマには、記録を足したり直したりできない
create trigger tire_storages_ensure_vehicle_active
  before insert or update or delete on public.tire_storages
  for each row execute function public.ensure_vehicle_active();
