-- ガソリンスタンドの取り込みに予備の問い合わせ先を足す。
-- Overpass の本体（overpass-api.de）は混んでいることが多く、半分ほどが「混んでいる（502）」で断られた。
-- 前回、本体が混んでいた・返事が無かった大区画は、予備（overpass.kumi.systems）に問い合わせる。
-- 予備のデータは古いことがある（2026-12 時点で約半年前）ため、予備から取った分は7日で本体から取り直す。

alter table public.fuel_station_import_cells
  add column request_endpoint text check (request_endpoint in ('main', 'mirror')),
  add column imported_from text check (imported_from in ('main', 'mirror'));

update public.fuel_station_import_cells set imported_from = 'main' where imported_at is not null;

create or replace function public.fuel_station_import_tick(p_batch integer default 1)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  r record;
  v_stored integer := 0;
  v_failed integer := 0;
  v_requested integer := 0;
  v_query text;
  v_request bigint;
  v_endpoint text;
begin
  -- 1. 届いた返事を取り込む
  for r in
    select c.cell, c.request_id, c.request_endpoint, h.status_code, h.content, h.error_msg, h.timed_out
    from public.fuel_station_import_cells c
    join net._http_response h on h.id = c.request_id
    where c.request_id is not null
  loop
    begin
      if r.status_code is distinct from 200 then
        raise exception 'overpass HTTP %: %', coalesce(r.status_code::text, '-'), left(coalesce(r.error_msg, r.content, ''), 200);
      end if;
      perform public.fuel_station_store_cell(r.cell, r.content::jsonb);
      update public.fuel_station_import_cells set imported_from = r.request_endpoint where cell = r.cell;
      v_stored := v_stored + 1;
    exception when others then
      update public.fuel_station_import_cells
      set request_id = null, last_error = left(sqlerrm, 300)
      where cell = r.cell;
      v_failed := v_failed + 1;
    end;
  end loop;

  -- 返事が来ないまま10分たったものは、次の回に問い合わせ直す
  update public.fuel_station_import_cells
  set request_id = null, last_error = 'no response'
  where request_id is not null and requested_at < now() - interval '10 minutes';

  -- 2. 次の大区画を問い合わせる（本州の中ほどから。混んでいるときに一度にたくさん送らない）
  if exists (select 1 from public.fuel_station_import_cells where request_id is not null) then
    return jsonb_build_object('stored', v_stored, 'failed', v_failed, 'requested', 0);
  end if;
  for r in
    select cell, lat, lon, last_error from public.fuel_station_import_cells
    -- 予備から取った分は、データが古いことがあるので7日で本体から取り直す
    where imported_at is null
       or imported_at < now() - interval '30 days'
       or (imported_from = 'mirror' and imported_at < now() - interval '7 days')
    -- 失敗した大区画は後回しにする（問い合わせた時刻の古い順）
    order by imported_at nulls first, requested_at nulls first, abs(lat - 35) + abs(lon - 137)
    limit greatest(p_batch, 0)
  loop
    v_query := format(
      '[out:json][timeout:60];(node["amenity"="fuel"](%s,%s,%s,%s);way["amenity"="fuel"](%s,%s,%s,%s););out center tags;',
      r.lat, r.lon, r.lat + 1, r.lon + 1, r.lat, r.lon, r.lat + 1, r.lon + 1
    );
    -- 前回、本体が混んでいた・返事が無かった大区画は、予備（overpass.kumi.systems）に問い合わせる
    v_endpoint := case
      when r.last_error ~* '(HTTP 50[234]|at capacity|no response|timed out|too many)' then 'mirror'
      else 'main'
    end;
    select net.http_get(
      url := case v_endpoint when 'mirror' then 'https://overpass.kumi.systems/api/interpreter' else 'https://overpass-api.de/api/interpreter' end,
      params := jsonb_build_object('data', v_query),
      headers := jsonb_build_object('user-agent', 'ijilog-fuel-stations/1.0 (+https://www.holy-inc.jp/)'),
      timeout_milliseconds := 90000
    ) into v_request;
    update public.fuel_station_import_cells set request_id = v_request, requested_at = now(), request_endpoint = v_endpoint where cell = r.cell;
    v_requested := v_requested + 1;
  end loop;
  return jsonb_build_object('stored', v_stored, 'failed', v_failed, 'requested', v_requested);
end;
$$;

revoke all on function public.fuel_station_import_tick(integer) from public, anon, authenticated;
