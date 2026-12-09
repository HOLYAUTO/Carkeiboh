-- 家族での共有（開発構想 7章。設計は docs/family-sharing-design.md、社内資料/要確認一覧.md 147）
-- 方針：
--   * クルマの持ち主（オーナー）は1人。家族（別のアカウント）を viewer（見るだけ）・editor（記録する）として招く
--   * 招待・権限の変更・外す・クルマを手放す・削除・車両の設定はオーナーだけ
--   * 招待コードは8文字（運営スタッフの招待と同じ文字）。24時間・1回だけ有効。DB にはコードのハッシュだけを持つ
--   * 記録の user_id はこれまでどおり車両のオーナーにする（外部キーとアカウント削除の連鎖を変えない）。だれが入れたかは created_by
--   * 車検証（名義・住所）・決まった支出・Ledra の連携・通知の記録は共有しない（オーナーだけ）
--   * 手放した・休止中のクルマは、メンバーからは見えない（オーナーは今までどおり見える）
-- 番号の 000143 は、同じ日の別の作業（000001〜000139）とぶつからないようにするため

-- ---------------------------------------------------------------------------
-- メンバーと招待
-- ---------------------------------------------------------------------------
create table public.vehicle_members (
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  -- オーナーがメンバーに付ける呼び名（例：妻・長男）。相手のアカウントの名前・メールは見せないため
  label text check (label is null or char_length(label) between 1 and 20),
  -- 期限・オイルなどの通知をこのメンバーにも送るか（既定は送らない）
  notify boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (vehicle_id, user_id)
);

create index vehicle_members_user_idx on public.vehicle_members (user_id);

create table public.vehicle_invites (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  -- コードの SHA-256（16進）。コードそのものは持たない
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  role text not null check (role in ('viewer', 'editor')),
  label text check (label is null or char_length(label) between 1 and 20),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz,
  revoked_at timestamptz
);

create index vehicle_invites_vehicle_idx on public.vehicle_invites (vehicle_id, created_at desc);

-- 【要確認】1台に招けるメンバーの数（オーナーのほか。仮の値。社内資料/要確認一覧.md 147）
create or replace function public.vehicle_member_limit()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 4;
$$;

-- ---------------------------------------------------------------------------
-- 権限を調べる関数（RLS から呼ぶ）。security definer で vehicles・vehicle_members を RLS を通さずに読むので、
-- 必ず auth.uid() で絞る
-- ---------------------------------------------------------------------------
create or replace function public.is_vehicle_owner(p_vehicle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.vehicles v where v.id = p_vehicle_id and v.user_id = (select auth.uid()));
$$;

-- メンバーとして見られるか（手放していない・休止していないクルマだけ）
create or replace function public.is_vehicle_member(p_vehicle_id uuid, p_editor_only boolean default false)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.vehicle_members m
      join public.vehicles v on v.id = m.vehicle_id
     where m.vehicle_id = p_vehicle_id
       and m.user_id = (select auth.uid())
       and (not p_editor_only or m.role = 'editor')
       and v.status = 'active'
       and v.plan_suspended_at is null
  );
$$;

create or replace function public.can_view_vehicle(p_vehicle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_vehicle_owner(p_vehicle_id) or public.is_vehicle_member(p_vehicle_id, false);
$$;

create or replace function public.can_edit_vehicle(p_vehicle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_vehicle_owner(p_vehicle_id) or public.is_vehicle_member(p_vehicle_id, true);
$$;

revoke execute on function public.vehicle_member_limit() from public, anon;
revoke execute on function public.is_vehicle_owner(uuid) from public, anon;
revoke execute on function public.is_vehicle_member(uuid, boolean) from public, anon;
revoke execute on function public.can_view_vehicle(uuid) from public, anon;
revoke execute on function public.can_edit_vehicle(uuid) from public, anon;
grant execute on function public.vehicle_member_limit() to authenticated;
grant execute on function public.is_vehicle_owner(uuid) to authenticated;
grant execute on function public.is_vehicle_member(uuid, boolean) to authenticated;
grant execute on function public.can_view_vehicle(uuid) to authenticated;
grant execute on function public.can_edit_vehicle(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS：メンバーと招待（書き込みは下の関数だけ）
-- ---------------------------------------------------------------------------
alter table public.vehicle_members enable row level security;
alter table public.vehicle_invites enable row level security;
revoke all on public.vehicle_members from anon, authenticated;
revoke all on public.vehicle_invites from anon, authenticated;
grant select on public.vehicle_members to authenticated;
grant select on public.vehicle_invites to authenticated;

create policy "vehicle_members: オーナーと本人が参照" on public.vehicle_members
  for select to authenticated using (user_id = (select auth.uid()) or public.is_vehicle_owner(vehicle_id));
create policy "vehicle_invites: オーナーが参照" on public.vehicle_invites
  for select to authenticated using (public.is_vehicle_owner(vehicle_id));

-- ---------------------------------------------------------------------------
-- 車両：メンバーは見るだけ（オーナーの「本人のみ」の方針はそのまま）
-- ---------------------------------------------------------------------------
create policy "vehicles: 共有されたメンバーが参照" on public.vehicles
  for select to authenticated using (public.is_vehicle_member(id, false));

-- ---------------------------------------------------------------------------
-- 記録の表：だれが入れたか（created_by）と、持ち主をオーナーにそろえるトリガー
-- ---------------------------------------------------------------------------
-- security definer にしない（中で current_user が利用者のロールであることを使うため）。
-- 記録できるメンバーは車両の行を読めるので、オーナーの ID を引ける。読めない人は RLS・外部キーで止まる
create or replace function public.set_record_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- 家族が入れても、記録の持ち主は車両のオーナー（見つからなければそのまま。外部キーと RLS に任せる）
    new.user_id := coalesce((select v.user_id from public.vehicles v where v.id = new.vehicle_id), new.user_id);
    new.created_by := auth.uid();
  else
    new.created_by := old.created_by;
    new.user_id := old.user_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_record_owner() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['oil_changes', 'expenses', 'wear_checks', 'odometer_readings', 'meter_replacements', 'consumable_records', 'tire_storages']
  loop
    execute format('alter table public.%I add column created_by uuid references auth.users (id) on delete set null', t);
    execute format(
      'create trigger %1$s_set_record_owner
         before insert or update on public.%1$I
         for each row execute function public.set_record_owner()', t);
  end loop;
end;
$$;

-- だれでも入れられる記録（Ledra の区別が無い表）：見る＝見られる人、足す＝記録できる人、
-- 直す・消す＝オーナー、または自分が入れた記録を、記録できるメンバー
do $$
declare
  t text;
  old_policy text;
begin
  foreach t in array array['odometer_readings', 'meter_replacements', 'consumable_records', 'tire_storages']
  loop
    old_policy := t || ': 本人のみ';
    execute format('drop policy %I on public.%I', old_policy, t);
    execute format('create policy %I on public.%I for select to authenticated using (public.can_view_vehicle(vehicle_id))', t || ': 見られる人が参照', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_edit_vehicle(vehicle_id))', t || ': 記録できる人が作成', t);
    execute format(
      'create policy %I on public.%I for update to authenticated
         using (user_id = (select auth.uid()) or (created_by = (select auth.uid()) and public.can_edit_vehicle(vehicle_id)))
         with check (public.can_edit_vehicle(vehicle_id))', t || ': オーナーと入れた人が編集', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated
         using (user_id = (select auth.uid()) or (created_by = (select auth.uid()) and public.can_edit_vehicle(vehicle_id)))', t || ': オーナーと入れた人が削除', t);
  end loop;
end;
$$;

-- Ledra から来る記録のある表：Ledra の記録はこれまでどおり、だれも作れず・変えられず・消せない
drop policy "oil_changes: 本人のみ参照" on public.oil_changes;
drop policy "oil_changes: 自分で入力した記録を作成" on public.oil_changes;
drop policy "oil_changes: 自分で入力した記録を編集" on public.oil_changes;
drop policy "oil_changes: 自分で入力した記録を削除" on public.oil_changes;
create policy "oil_changes: 見られる人が参照" on public.oil_changes
  for select to authenticated using (public.can_view_vehicle(vehicle_id));
create policy "oil_changes: 記録できる人が作成" on public.oil_changes
  for insert to authenticated with check (public.can_edit_vehicle(vehicle_id) and source = 'manual' and ledra_link_id is null);
create policy "oil_changes: オーナーと入れた人が編集" on public.oil_changes
  for update to authenticated
  using ((user_id = (select auth.uid()) or (created_by = (select auth.uid()) and public.can_edit_vehicle(vehicle_id))) and source = 'manual')
  with check (public.can_edit_vehicle(vehicle_id) and source = 'manual' and ledra_link_id is null);
create policy "oil_changes: オーナーと入れた人が削除" on public.oil_changes
  for delete to authenticated
  using ((user_id = (select auth.uid()) or (created_by = (select auth.uid()) and public.can_edit_vehicle(vehicle_id))) and source = 'manual');

drop policy "wear_checks: 本人のみ参照" on public.wear_checks;
drop policy "wear_checks: 自分で入力した記録を作成" on public.wear_checks;
drop policy "wear_checks: 自分で入力した記録を編集" on public.wear_checks;
drop policy "wear_checks: 自分で入力した記録を削除" on public.wear_checks;
create policy "wear_checks: 見られる人が参照" on public.wear_checks
  for select to authenticated using (public.can_view_vehicle(vehicle_id));
create policy "wear_checks: 記録できる人が作成" on public.wear_checks
  for insert to authenticated with check (public.can_edit_vehicle(vehicle_id) and source = 'manual' and ledra_link_id is null);
create policy "wear_checks: オーナーと入れた人が編集" on public.wear_checks
  for update to authenticated
  using ((user_id = (select auth.uid()) or (created_by = (select auth.uid()) and public.can_edit_vehicle(vehicle_id))) and source = 'manual')
  with check (public.can_edit_vehicle(vehicle_id) and source = 'manual' and ledra_link_id is null);
create policy "wear_checks: オーナーと入れた人が削除" on public.wear_checks
  for delete to authenticated
  using ((user_id = (select auth.uid()) or (created_by = (select auth.uid()) and public.can_edit_vehicle(vehicle_id))) and source = 'manual');

drop policy "expenses: 本人のみ参照" on public.expenses;
drop policy "expenses: 自分で入力した支出を作成" on public.expenses;
drop policy "expenses: 自分で入力した支出を編集" on public.expenses;
drop policy "expenses: 自分で入力した支出を削除" on public.expenses;
create policy "expenses: 見られる人が参照" on public.expenses
  for select to authenticated using (public.can_view_vehicle(vehicle_id));
create policy "expenses: 記録できる人が作成" on public.expenses
  for insert to authenticated
  with check (public.can_edit_vehicle(vehicle_id) and source = 'manual' and ledra_link_id is null and ledra_record_id is null);
create policy "expenses: オーナーと入れた人が編集" on public.expenses
  for update to authenticated
  using ((user_id = (select auth.uid()) or (created_by = (select auth.uid()) and public.can_edit_vehicle(vehicle_id))) and source = 'manual')
  with check (public.can_edit_vehicle(vehicle_id) and source = 'manual' and ledra_link_id is null and ledra_record_id is null);
create policy "expenses: オーナーと入れた人が削除" on public.expenses
  for delete to authenticated
  using ((user_id = (select auth.uid()) or (created_by = (select auth.uid()) and public.can_edit_vehicle(vehicle_id))) and source = 'manual');

-- 期限・消耗品の周期：メンバーは見るだけ。書き込みはオーナーだけ（これまでどおり）
drop policy "deadlines: 本人のみ" on public.deadlines;
create policy "deadlines: 見られる人が参照" on public.deadlines
  for select to authenticated using (public.can_view_vehicle(vehicle_id));
create policy "deadlines: オーナーが作成" on public.deadlines
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "deadlines: オーナーが編集" on public.deadlines
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "deadlines: オーナーが削除" on public.deadlines
  for delete to authenticated using (user_id = (select auth.uid()));

drop policy "consumable_settings: 本人のみ" on public.consumable_settings;
create policy "consumable_settings: 見られる人が参照" on public.consumable_settings
  for select to authenticated using (public.can_view_vehicle(vehicle_id));
create policy "consumable_settings: オーナーが作成" on public.consumable_settings
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "consumable_settings: オーナーが編集" on public.consumable_settings
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "consumable_settings: オーナーが削除" on public.consumable_settings
  for delete to authenticated using (user_id = (select auth.uid()));

-- 愛車の写真：メンバーも見られる（パスの先頭はオーナーのアカウント。車両の photo_path と同じものだけ）
create policy "vehicle-photos: 共有されたメンバーが参照" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'vehicle-photos'
    and exists (select 1 from public.vehicles v where v.photo_path = objects.name and public.is_vehicle_member(v.id, false))
  );

-- ---------------------------------------------------------------------------
-- 招待・参加・権限の変更・外す（関数だけで書き込む）
-- ---------------------------------------------------------------------------

-- 招待コードを作る（オーナーだけ）。コードはこの戻り値でだけ返し、DB にはハッシュを持つ
create or replace function public.create_vehicle_invite(p_vehicle_id uuid, p_role text, p_label text default null)
returns table (id uuid, code text, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_code text;
  v_hash text;
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
  v_row public.vehicle_invites;
begin
  if not public.is_vehicle_owner(p_vehicle_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vehicles v where v.id = p_vehicle_id and v.status = 'active' and v.plan_suspended_at is null) then
    raise exception 'vehicle_released' using errcode = 'P0001';
  end if;
  if p_role not in ('viewer', 'editor') then
    raise exception 'invalid_role' using errcode = 'P0001';
  end if;
  if (select count(*) from public.vehicle_members m where m.vehicle_id = p_vehicle_id) >= public.vehicle_member_limit() then
    raise exception 'member_limit' using errcode = 'P0001';
  end if;
  loop
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, case when i < 6 then i else i + 3 end) % 32) + 1, 1);
    end loop;
    v_hash := encode(sha256(convert_to(v_code, 'UTF8')), 'hex');
    exit when not exists (select 1 from public.vehicle_invites i where i.code_hash = v_hash);
  end loop;
  insert into public.vehicle_invites (vehicle_id, code_hash, role, label, created_by)
  values (p_vehicle_id, v_hash, p_role, v_label, auth.uid())
  returning * into v_row;
  return query select v_row.id, v_code, v_row.expires_at;
end;
$$;

-- 使われる前の招待コードを取り消す（オーナーだけ）
create or replace function public.revoke_vehicle_invite(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_inv public.vehicle_invites;
begin
  select * into v_inv from public.vehicle_invites where id = p_id for update;
  if not found or not public.is_vehicle_owner(v_inv.vehicle_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  update public.vehicle_invites set revoked_at = now() where id = p_id and used_at is null and revoked_at is null;
end;
$$;

-- 招待コードを入れて、そのクルマのメンバーになる。クルマの ID を返す
create or replace function public.accept_vehicle_invite(p_code text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[[:space:]-]', '', 'g'));
  v_inv public.vehicle_invites;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select * into v_inv
    from public.vehicle_invites
   where code_hash = encode(sha256(convert_to(v_code, 'UTF8')), 'hex')
   for update;
  if not found or v_inv.used_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now()
     or not exists (select 1 from public.vehicles v where v.id = v_inv.vehicle_id and v.status = 'active' and v.plan_suspended_at is null) then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.vehicles v where v.id = v_inv.vehicle_id and v.user_id = auth.uid()) then
    raise exception 'own_vehicle' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.vehicle_members m where m.vehicle_id = v_inv.vehicle_id and m.user_id = auth.uid()) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;
  -- 同時に参加しても上限を超えないよう、クルマの行を押さえてから数える
  perform 1 from public.vehicles v where v.id = v_inv.vehicle_id for update;
  if (select count(*) from public.vehicle_members m where m.vehicle_id = v_inv.vehicle_id) >= public.vehicle_member_limit() then
    raise exception 'member_limit' using errcode = 'P0001';
  end if;
  insert into public.vehicle_members (vehicle_id, user_id, role, label) values (v_inv.vehicle_id, auth.uid(), v_inv.role, v_inv.label);
  update public.vehicle_invites set used_by = auth.uid(), used_at = now() where id = v_inv.id;
  return v_inv.vehicle_id;
end;
$$;

-- メンバーの権限・呼び名を変える（オーナーだけ）
create or replace function public.update_vehicle_member(p_vehicle_id uuid, p_user_id uuid, p_role text, p_label text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_vehicle_owner(p_vehicle_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if p_role not in ('viewer', 'editor') then
    raise exception 'invalid_role' using errcode = 'P0001';
  end if;
  update public.vehicle_members
     set role = p_role, label = nullif(btrim(coalesce(p_label, '')), '')
   where vehicle_id = p_vehicle_id and user_id = p_user_id;
end;
$$;

-- メンバーを外す（オーナー）、または共有をやめる（本人）
create or replace function public.remove_vehicle_member(p_vehicle_id uuid, p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not (p_user_id = auth.uid() or public.is_vehicle_owner(p_vehicle_id)) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  delete from public.vehicle_members where vehicle_id = p_vehicle_id and user_id = p_user_id;
end;
$$;

-- 自分あての通知を受け取るか（メンバー本人だけ）
create or replace function public.set_vehicle_member_notify(p_vehicle_id uuid, p_notify boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.vehicle_members set notify = coalesce(p_notify, false)
   where vehicle_id = p_vehicle_id and user_id = auth.uid();
end;
$$;

revoke execute on function public.create_vehicle_invite(uuid, text, text) from public, anon;
revoke execute on function public.revoke_vehicle_invite(uuid) from public, anon;
revoke execute on function public.accept_vehicle_invite(text) from public, anon;
revoke execute on function public.update_vehicle_member(uuid, uuid, text, text) from public, anon;
revoke execute on function public.remove_vehicle_member(uuid, uuid) from public, anon;
revoke execute on function public.set_vehicle_member_notify(uuid, boolean) from public, anon;
grant execute on function public.create_vehicle_invite(uuid, text, text) to authenticated;
grant execute on function public.revoke_vehicle_invite(uuid) to authenticated;
grant execute on function public.accept_vehicle_invite(text) to authenticated;
grant execute on function public.update_vehicle_member(uuid, uuid, text, text) to authenticated;
grant execute on function public.remove_vehicle_member(uuid, uuid) to authenticated;
grant execute on function public.set_vehicle_member_notify(uuid, boolean) to authenticated;
