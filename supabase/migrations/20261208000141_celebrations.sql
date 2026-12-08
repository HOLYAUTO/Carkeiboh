-- お祝い・記念日（開発構想 2章・7章）。誕生日・納車記念日・走行距離の節目を、花束のアイコンで祝う。
-- 登録は任意。通知はオン・オフできる（社内資料/要確認一覧.md 144）。
-- 1) celebration_settings：利用者ごとの誕生日（月日だけ。生まれた年は持たない）と、お祝いの通知のオン・オフ
-- 2) vehicles.delivered_on：納車日（納車記念日に使う。未入力なら購入日 purchased_on を使う）
-- 3) vehicles_in_service：vehicles に足した列を含めて作り直す

create table public.celebration_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- 'MM-DD'。年は持たない（個人情報を少なくするため）
  birthday_md text check (birthday_md is null or birthday_md ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  notify boolean not null default true,
  updated_at timestamptz not null default now()
);

create trigger celebration_settings_set_updated_at
  before update on public.celebration_settings
  for each row execute function public.set_updated_at();

alter table public.celebration_settings enable row level security;
revoke all on public.celebration_settings from anon;

create policy "celebration_settings: 本人のみ" on public.celebration_settings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter table public.vehicles
  add column delivered_on date check (delivered_on is null or delivered_on >= date '1900-01-01');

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
