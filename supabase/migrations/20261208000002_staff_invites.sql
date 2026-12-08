-- 運営スタッフを、アプリの運営メニューから招待コードで登録・解除できるようにする（2026-12-08 決定）
-- 方針：
--   * スタッフが運営メニューで招待コードを作り、相手に渡す。相手はアプリの設定でコードを入れるとスタッフになる
--     （Apple でログインした人はメールが非公開になり、アカウントを名前で探せないため、相手のアカウントは探さない）
--   * コードは1回だけ使え、7日で期限が切れる。作ったスタッフは使われる前なら取り消せる
--   * 追加・解除できる範囲：HOLY のスタッフは両社、たにぐち自動車のスタッフはたにぐち自動車だけ
--   * 自分で自分を外すことはできない（誰も運営メニューに入れなくなるのを防ぐ）
--   * SQL（service_role）での登録・解除（docs/setup.md 7章）も、これまでどおり使える

-- 呼び出した利用者が、その会社のスタッフを追加・解除できるか
create or replace function public.staff_can_manage(p_org text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(public.staff_org() = 'holy' or public.staff_org() = p_org, false);
$$;

revoke execute on function public.staff_can_manage(text) from public, anon;
grant execute on function public.staff_can_manage(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 招待コード
-- ---------------------------------------------------------------------------
create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  -- 読み違えやすい I・O・0・1 を使わない8文字（画面では XXXX-XXXX と区切って出す）
  code text not null unique check (code ~ '^[2-9A-HJ-NP-Z]{8}$'),
  org text not null check (org in ('holy', 'taniguchi')),
  -- 運営メニューに出す名前。スタッフになったとき staff_members.display_name に入れる
  display_name text not null check (char_length(display_name) between 1 and 50 and display_name = btrim(display_name)),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz,
  revoked_at timestamptz
);

alter table public.staff_invites enable row level security;
revoke all on public.staff_invites from anon, authenticated;
grant select on public.staff_invites to authenticated;

-- 追加・解除できる会社の招待コードだけ見える。書き込みは下の関数だけ
create policy "staff_invites: 管理できるスタッフだけ参照" on public.staff_invites
  for select to authenticated using (public.staff_can_manage(org));

-- 招待コードを作る
create or replace function public.create_staff_invite(p_org text, p_display_name text)
returns public.staff_invites
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_code text;
  v_row public.staff_invites;
begin
  if p_org is null or p_org not in ('holy', 'taniguchi') or not public.staff_can_manage(p_org) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  loop
    -- gen_random_uuid() の乱数の部分（6〜8バイト目の版・種類の印を除く）から、32文字のどれかを8つ選ぶ
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, case when i < 6 then i else i + 3 end) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.staff_invites where code = v_code);
  end loop;

  insert into public.staff_invites (code, org, display_name, created_by)
  values (v_code, p_org, btrim(coalesce(p_display_name, '')), auth.uid())
  returning * into v_row;
  return v_row;
end;
$$;

-- 使われる前の招待コードを取り消す
create or replace function public.revoke_staff_invite(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_inv public.staff_invites;
begin
  select * into v_inv from public.staff_invites where id = p_id for update;
  if not found or not public.staff_can_manage(v_inv.org) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  if v_inv.used_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now() then
    raise exception 'invite_not_active' using errcode = 'P0001';
  end if;
  update public.staff_invites set revoked_at = now() where id = p_id;
end;
$$;

-- 招待コードを入れて、運営スタッフになる。所属（holy / taniguchi）を返す
create or replace function public.redeem_staff_invite(p_code text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[[:space:]-]', '', 'g'));
  v_inv public.staff_invites;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.staff_members where user_id = auth.uid()) then
    raise exception 'already_staff' using errcode = 'P0001';
  end if;
  select * into v_inv from public.staff_invites where code = v_code for update;
  if not found or v_inv.used_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now() then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  insert into public.staff_members (user_id, org, display_name) values (auth.uid(), v_inv.org, v_inv.display_name);
  update public.staff_invites set used_by = auth.uid(), used_at = now() where id = v_inv.id;
  return v_inv.org;
end;
$$;

-- 追加・解除できる会社のスタッフの一覧（staff_members は本人の行しか読めないため、関数で返す）
create or replace function public.list_staff_members()
returns table (user_id uuid, org text, display_name text, created_at timestamptz, is_me boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, m.org, m.display_name, m.created_at, m.user_id = auth.uid()
    from public.staff_members m
   where public.staff_can_manage(m.org)
   order by m.org, m.created_at;
$$;

-- スタッフから外す（アカウントは消さない。運営メニューが出なくなるだけ）
create or replace function public.remove_staff_member(p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org text;
begin
  if p_user_id = auth.uid() then
    raise exception 'cannot_remove_self' using errcode = 'P0001';
  end if;
  select org into v_org from public.staff_members where user_id = p_user_id for update;
  if not found or not public.staff_can_manage(v_org) then
    raise exception 'not_staff' using errcode = '42501';
  end if;
  delete from public.staff_members where user_id = p_user_id;
end;
$$;

revoke execute on function public.create_staff_invite(text, text) from public, anon;
revoke execute on function public.revoke_staff_invite(uuid) from public, anon;
revoke execute on function public.redeem_staff_invite(text) from public, anon;
revoke execute on function public.list_staff_members() from public, anon;
revoke execute on function public.remove_staff_member(uuid) from public, anon;
grant execute on function public.create_staff_invite(text, text) to authenticated;
grant execute on function public.revoke_staff_invite(uuid) to authenticated;
grant execute on function public.redeem_staff_invite(text) to authenticated;
grant execute on function public.list_staff_members() to authenticated;
grant execute on function public.remove_staff_member(uuid) to authenticated;
