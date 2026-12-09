-- 複数台プラン（3台目から有料）の台数の上限をなくす（2026-12-09 の決定「一旦上限なしで3台目から有料化」）。無料プランは2台のまま
-- - vehicle_limit('plus') は null（上限なし）を返す。null を受ける関数・ビューを、上限なしとして扱うように直す
--   * enforce_vehicle_limit：count >= null は真にならないので、そのままで上限なしになる
--   * vehicles_in_service：rn <= null が偽になり対象から外れるため、上限なしなら全台を対象にする
--   * apply_plan_restore・keep_vehicles・plan_status：null を上限なしとして扱う
-- - 上限を戻すときは vehicle_limit の値を変えるだけでよい

create or replace function public.vehicle_limit(p_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$
  -- null は上限なし
  select case p_plan when 'plus' then null::integer else 2 end;
$$;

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
    where r.rn <= coalesce(public.vehicle_limit(public.effective_plan(r.user_id)), r.rn)
 );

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

  -- 上限なし（null）なら、休止中のクルマはすべて戻せる
  select coalesce(public.vehicle_limit(public.effective_plan(p_user_id)) - count(*), 2147483647) into v_room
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
  -- 上限なし（null）か、上限以下なら選ばなくてよい
  if v_limit is null or v_visible <= v_limit then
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

create or replace function public.plan_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_plan text;
  v_limit integer;
  v_visible integer;
  v_cutoff timestamptz := now() - make_interval(days => public.plan_restore_grace_days());
  v_result jsonb;
begin
  if v_user is null then
    raise exception 'unauthorized' using errcode = 'P0001';
  end if;
  v_plan := public.effective_plan(v_user);
  v_limit := public.vehicle_limit(v_plan);
  select count(*) into v_visible
    from public.vehicles
   where user_id = v_user and status = 'active' and plan_suspended_at is null;

  select jsonb_build_object(
    'plan', v_plan,
    -- null は上限なし（複数台プラン）
    'vehicleLimit', v_limit,
    'visibleCount', v_visible,
    -- 上限なし（null）のときは選ばなくてよい
    'mustChooseVehicle', v_limit is not null and v_visible > v_limit,
    -- 休止中で、再契約だけで戻せるもの／事務手数料も要るもの
    'suspendedRestorable', (
      select count(*) from public.vehicles
       where user_id = v_user and status = 'active' and plan_suspended_at >= v_cutoff),
    'suspendedNeedsFee', (
      select count(*) from public.vehicles
       where user_id = v_user and status = 'active' and plan_suspended_at < v_cutoff),
    -- 休止中のクルマのうち、事務手数料なしで戻せる期限がいちばん早いもの
    'restoreFreeUntil', (
      select min(plan_suspended_at) + make_interval(days => public.plan_restore_grace_days())
        from public.vehicles
       where user_id = v_user and status = 'active' and plan_suspended_at >= v_cutoff),
    'hasUnusedRestoreFee', exists (
      select 1 from public.billing_purchases
       where user_id = v_user and kind = 'restore_fee' and used_at is null and revoked_at is null),
    'manualPlus', exists (select 1 from public.profiles where id = v_user and plan = 'plus'),
    'subscription', (
      select jsonb_build_object(
        'platform', platform,
        'entitledUntil', entitled_until,
        'autoRenew', auto_renew,
        'active', coalesce(entitled_until > now() and revoked_at is null, false))
        from public.billing_purchases
       where user_id = v_user and kind = 'subscription'
       order by (entitled_until > now() and revoked_at is null) desc nulls last, entitled_until desc nulls last
       limit 1)
  ) into v_result;
  return v_result;
end;
$$;

