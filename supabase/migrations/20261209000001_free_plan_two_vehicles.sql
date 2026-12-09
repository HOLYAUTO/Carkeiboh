-- 無料プランで2台まで登録できるようにする（2026-12-09 の要望「2台目も無料にしてほしい」）。複数台プランは5台までのまま
-- - vehicle_limit を変えるだけで、登録の上限（enforce_vehicle_limit）・お知らせの対象（vehicles_in_service）・plan_status に効く
-- - 解約後に残すクルマを、上限の台数まで選べるようにする（keep_vehicles）。これまでの keep_vehicle は1台だけ残す形で残す（古いアプリ用）
-- - 休止中のクルマは、無料プランでも上限に空きがあれば表示を戻せるようにする（apply_plan_restore）。90日を過ぎたものは、これまでどおり事務手数料が要る
-- - いま休止中のクルマは、空いた枠のぶん、このマイグレーションで表示を戻す

create or replace function public.vehicle_limit(p_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_plan when 'plus' then 5 else 2 end;
$$;

-- 休止中のクルマの表示を戻す（サーバー用）。いまのプランの上限に空きがあるだけ戻す。
-- 休止から90日以内のものはそのまま、過ぎたものは未使用の事務手数料が1件あれば、それを使って戻す。戻した台数を返す
create or replace function public.apply_plan_restore(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room integer;
  v_recent integer;
  v_old integer;
  v_fee uuid;
  v_cutoff timestamptz := now() - make_interval(days => public.plan_restore_grace_days());
begin
  -- 同じ利用者の購入の確認・残すクルマの選択と重ならないようにする
  perform 1 from public.profiles where id = p_user_id for update;

  select public.vehicle_limit(public.effective_plan(p_user_id)) - count(*) into v_room
    from public.vehicles
   where user_id = p_user_id and status = 'active' and plan_suspended_at is null;
  if v_room <= 0 then
    return 0;
  end if;

  with picked as (
    select id from public.vehicles
     where user_id = p_user_id and status = 'active' and plan_suspended_at >= v_cutoff
     order by plan_suspended_at desc, created_at
     limit v_room
  )
  update public.vehicles v set plan_suspended_at = null
    from picked where v.id = picked.id;
  get diagnostics v_recent = row_count;
  v_room := v_room - v_recent;

  v_old := 0;
  if v_room > 0 and exists (
    select 1 from public.vehicles
     where user_id = p_user_id and status = 'active' and plan_suspended_at < v_cutoff
  ) then
    select id into v_fee
      from public.billing_purchases
     where user_id = p_user_id and kind = 'restore_fee' and used_at is null and revoked_at is null
     order by created_at
     limit 1
     for update;
    if v_fee is not null then
      with picked as (
        select id from public.vehicles
         where user_id = p_user_id and status = 'active' and plan_suspended_at < v_cutoff
         order by plan_suspended_at desc, created_at
         limit v_room
      )
      update public.vehicles v set plan_suspended_at = null
        from picked where v.id = picked.id;
      get diagnostics v_old = row_count;
      update public.billing_purchases set used_at = now() where id = v_fee;
    end if;
  end if;

  return v_recent + v_old;
end;
$$;

-- 解約後、上限を超えているときに残すクルマを選ぶ（1台から上限の台数まで）。ほかの（手放していない）クルマは休止にする。休止にした台数を返す
create or replace function public.keep_vehicles(p_vehicle_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_ids uuid[];
  v_limit integer;
  v_visible integer;
  v_found integer;
  v_suspended integer;
begin
  if v_user is null then
    raise exception 'unauthorized' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(p_vehicle_ids) as x where x is not null;
  perform 1 from public.profiles where id = v_user for update;

  select count(*) into v_found
    from public.vehicles
   where id = any (v_ids) and user_id = v_user and status = 'active' and plan_suspended_at is null;
  if cardinality(v_ids) = 0 or v_found <> cardinality(v_ids) then
    raise exception 'vehicle_not_found' using errcode = 'P0001';
  end if;

  v_limit := public.vehicle_limit(public.effective_plan(v_user));
  select count(*) into v_visible
    from public.vehicles
   where user_id = v_user and status = 'active' and plan_suspended_at is null;
  if v_visible <= v_limit then
    return 0;
  end if;
  if cardinality(v_ids) > v_limit then
    raise exception 'keep_too_many' using errcode = 'P0001';
  end if;

  update public.vehicles
     set plan_suspended_at = now()
   where user_id = v_user and status = 'active' and plan_suspended_at is null and not (id = any (v_ids));
  get diagnostics v_suspended = row_count;
  return v_suspended;
end;
$$;

-- 古いアプリ用。選んだ1台だけを残す（古いアプリは「ほかは休止になります」と確かめてから呼ぶ）
create or replace function public.keep_vehicle(p_vehicle_id uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  select public.keep_vehicles(array[p_vehicle_id]);
$$;

revoke execute on function public.keep_vehicles(uuid[]) from public, anon;
grant execute on function public.keep_vehicles(uuid[]) to authenticated;

-- いま休止中のクルマを、無料プランの新しい上限の空きのぶん戻す（90日を過ぎたものは、未使用の事務手数料があるときだけ）
do $$
declare
  u uuid;
begin
  for u in
    select distinct user_id from public.vehicles
     where status = 'active' and plan_suspended_at is not null
  loop
    perform public.apply_plan_restore(u);
  end loop;
end;
$$;
