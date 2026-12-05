-- 整備工場の掲載の申し込み（アプリから）と、運営スタッフの審査
-- 方針：
--   * 整備工場の方は、ログインしたアカウントでアプリの「整備工場」タブから申し込む。審査中の申し込みは1人1件まで
--   * 申し込んだ本人は、自分の申し込みと審査の結果（スタッフからの連絡）だけを読める。審査中なら取り下げられる
--   * 審査は運営スタッフ（HOLY・たにぐち自動車。仮に両社とも。社内資料/要確認一覧.md 105）が運営メニューから行う
--   * 承認すると申し込みの内容を shops（掲載店）に写す。状態・審査の記録は関数だけが書き、利用者もスタッフも直接は書き換えられない

create table public.shop_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- 店舗の情報（承認すると shops にそのまま写す。制約は shops と同じ）
  name text not null check (char_length(name) between 1 and 100),
  address text not null check (char_length(address) between 1 and 200),
  phone text not null check (phone ~ '^[0-9+\-() ]{6,20}$'),
  -- 店舗で「現在地を使う」を押したときだけ入る。無ければ審査のときにスタッフが入れる
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  business_hours text check (business_hours is null or char_length(business_hours) <= 200),
  description text check (description is null or char_length(description) <= 500),
  website_url text check (website_url is null or website_url ~ '^https://'),
  services text[] not null default '{}' check (cardinality(services) <= 20),
  -- 申し込んだ方の連絡先（審査・契約の連絡に使う。掲載はしない）
  contact_name text not null check (char_length(contact_name) between 1 and 50),
  contact_email text check (contact_email is null or (char_length(contact_email) <= 254 and contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+$')),
  message text check (message is null or char_length(message) <= 1000),
  -- pending：審査中／approved：承認（掲載店に登録済み）／rejected：見送り／withdrawn：取り下げ
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  -- スタッフからの連絡（申し込んだ本人に見える。見送りの理由など）
  review_note text check (review_note is null or char_length(review_note) <= 500),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  shop_id uuid references public.shops (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((latitude is null) = (longitude is null))
);

-- 審査中の申し込みは1人1件まで（二重送信・連投を防ぐ）
create unique index shop_applications_one_pending_idx on public.shop_applications (user_id) where status = 'pending';
create index shop_applications_status_idx on public.shop_applications (status, created_at desc);

create trigger shop_applications_set_updated_at
  before update on public.shop_applications
  for each row execute function public.set_updated_at();

alter table public.shop_applications enable row level security;
revoke all on public.shop_applications from anon;
-- 申し込みは決まった列だけ書ける（状態・審査の記録・申込者は書かせない）。変更は関数だけで行う
revoke insert, update, delete on public.shop_applications from authenticated;
grant insert (name, address, phone, latitude, longitude, business_hours, description, website_url, services, contact_name, contact_email, message)
  on public.shop_applications to authenticated;

create policy "shop_applications: 本人の申し込みを参照" on public.shop_applications
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy "shop_applications: スタッフはすべて参照" on public.shop_applications
  for select to authenticated
  using (public.staff_org() is not null);
create policy "shop_applications: 本人が申し込む" on public.shop_applications
  for insert to authenticated
  with check (user_id = (select auth.uid()));

-- 審査中の自分の申し込みを取り下げる
create or replace function public.withdraw_shop_application(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  update public.shop_applications
     set status = 'withdrawn'
   where id = p_id and user_id = auth.uid() and status = 'pending';
  if not found then
    raise exception 'application_not_pending' using errcode = 'P0001';
  end if;
end;
$$;

-- 承認する。申し込みの内容を掲載店（shops）に写し、作った店舗の id を返す。
-- 位置は申し込みに無ければ必ず渡す。掲載の開始日・終了日・公開するかは審査のときに決める
create or replace function public.approve_shop_application(
  p_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_publish boolean,
  p_listing_starts_on date,
  p_listing_ends_on date,
  p_review_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.shop_applications;
  v_shop_id uuid;
begin
  if public.staff_org() is null then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  select * into v_app from public.shop_applications where id = p_id for update;
  if not found or v_app.status <> 'pending' then
    raise exception 'application_not_pending' using errcode = 'P0001';
  end if;
  if coalesce(p_latitude, v_app.latitude) is null or coalesce(p_longitude, v_app.longitude) is null then
    raise exception 'location_required' using errcode = 'P0001';
  end if;

  insert into public.shops (name, address, phone, latitude, longitude, business_hours, description, website_url, services,
                            is_published, listing_starts_on, listing_ends_on)
  values (v_app.name, v_app.address, v_app.phone, coalesce(p_latitude, v_app.latitude), coalesce(p_longitude, v_app.longitude),
          v_app.business_hours, v_app.description, v_app.website_url, v_app.services,
          coalesce(p_publish, false), coalesce(p_listing_starts_on, (now() at time zone 'Asia/Tokyo')::date), p_listing_ends_on)
  returning id into v_shop_id;

  update public.shop_applications
     set status = 'approved', shop_id = v_shop_id, review_note = nullif(btrim(p_review_note), ''),
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id;
  return v_shop_id;
end;
$$;

-- 見送る。理由（review_note）は申し込んだ本人に見える
create or replace function public.reject_shop_application(p_id uuid, p_review_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.staff_org() is null then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  update public.shop_applications
     set status = 'rejected', review_note = nullif(btrim(p_review_note), ''), reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id and status = 'pending';
  if not found then
    raise exception 'application_not_pending' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.withdraw_shop_application(uuid) from public, anon;
revoke execute on function public.approve_shop_application(uuid, double precision, double precision, boolean, date, date, text) from public, anon;
revoke execute on function public.reject_shop_application(uuid, text) from public, anon;
grant execute on function public.withdraw_shop_application(uuid) to authenticated;
grant execute on function public.approve_shop_application(uuid, double precision, double precision, boolean, date, date, text) to authenticated;
grant execute on function public.reject_shop_application(uuid, text) to authenticated;
