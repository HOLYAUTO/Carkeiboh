-- 掲載店の管理（運営スタッフがアプリから登録・変更・公開の切り替え・掲載の終了をする）と、
-- 新しい掲載の申し込みをスタッフにプッシュ通知で知らせる
-- 方針：
--   * 掲載店の登録・変更は運営スタッフ（HOLY・たにぐち自動車。仮に両社とも。社内資料/要確認一覧.md 105）。削除はしない
--     （送客の記録が消え、掲載料の根拠が無くなるため。止めるときは公開をオフにするか、掲載の終了日を入れる）
--   * スタッフは下書き・掲載終了の店舗も読める。利用者向けの一覧はアプリ側でも掲載中に絞る
--   * 送客の記録は、掲載中の店舗にだけ書ける（スタッフが下書きを確かめた分は数えない）
--   * 送客の集計は、スタッフが関数で読む（掲載店への報告と、掲載料の根拠に使う）
--   * 新しい申し込みは announce-dispatch（10分ごと）がスタッフ全員に1回だけ知らせる

-- ---------------------------------------------------------------------------
-- 掲載店の管理
-- ---------------------------------------------------------------------------
grant insert (name, address, phone, latitude, longitude, business_hours, description, website_url, services,
              is_published, listing_starts_on, listing_ends_on, display_priority, listing_kind)
  on public.shops to authenticated;
grant update (name, address, phone, latitude, longitude, business_hours, description, website_url, services,
              is_published, listing_starts_on, listing_ends_on, display_priority, listing_kind)
  on public.shops to authenticated;

create policy "shops: スタッフは下書きも参照" on public.shops
  for select to authenticated
  using (public.staff_org() is not null);
create policy "shops: スタッフが登録" on public.shops
  for insert to authenticated
  with check (public.staff_org() is not null);
create policy "shops: スタッフが変更" on public.shops
  for update to authenticated
  using (public.staff_org() is not null)
  with check (public.staff_org() is not null);

-- スタッフに下書きが見えるようになったため、送客の記録は掲載中の店舗に限ることを明示する
drop policy "shop_referrals: 本人が掲載中の店舗に記録" on public.shop_referrals;
create policy "shop_referrals: 本人が掲載中の店舗に記録" on public.shop_referrals
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.shops s
       where s.id = shop_id
         and s.is_published
         and s.listing_starts_on <= (now() at time zone 'Asia/Tokyo')::date
         and (s.listing_ends_on is null or s.listing_ends_on >= (now() at time zone 'Asia/Tokyo')::date)
    )
  );

-- 期間（日本時間の日付、両端を含む）の送客の数。スタッフだけが読める
create or replace function public.shop_referral_stats(p_from date, p_to date)
returns table (shop_id uuid, views bigint, routes bigint, calls bigint, websites bigint, users bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.staff_org() is null then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  return query
    select r.shop_id,
           count(*) filter (where r.action = 'view'),
           count(*) filter (where r.action = 'route'),
           count(*) filter (where r.action = 'call'),
           count(*) filter (where r.action = 'website'),
           count(distinct r.user_id)
      from public.shop_referrals r
     where r.created_at >= (p_from::timestamp at time zone 'Asia/Tokyo')
       and r.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Tokyo')
     group by r.shop_id;
end;
$$;

revoke execute on function public.shop_referral_stats(date, date) from public, anon;
grant execute on function public.shop_referral_stats(date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 新しい申し込みをスタッフに知らせる
-- ---------------------------------------------------------------------------
-- スタッフに知らせた時刻（announce-dispatch だけが書く。利用者・スタッフには書かせない）
alter table public.shop_applications add column staff_notified_at timestamptz;
create index shop_applications_staff_notice_idx on public.shop_applications (created_at)
  where status = 'pending' and staff_notified_at is null;

-- 運営スタッフの端末の通知用トークン（announce-dispatch から service_role で呼ぶ）
create or replace function public.staff_push_tokens()
returns table (token text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.token
    from public.push_tokens t
    join public.staff_members s on s.user_id = t.user_id
   order by t.token;
$$;

revoke execute on function public.staff_push_tokens() from public, anon, authenticated;
grant execute on function public.staff_push_tokens() to service_role;
