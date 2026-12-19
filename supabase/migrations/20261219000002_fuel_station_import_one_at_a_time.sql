-- ガソリンスタンドの取り込み（20261219000001）の直し。
-- Overpass は1つの送信元から同時に受け付ける数が少なく、4件を同時に送ると「混んでいる（502）」で断られた。
-- 1回に1件だけ送り（既定 p_batch = 1）、失敗した大区画は後回しにする。定期実行は3分ごと（supabase/cron.example.sql）

drop function if exists public.fuel_station_import_tick(integer);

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
begin
  -- 1. 届いた返事を取り込む
  for r in
    select c.cell, c.request_id, h.status_code, h.content, h.error_msg, h.timed_out
    from public.fuel_station_import_cells c
    join net._http_response h on h.id = c.request_id
    where c.request_id is not null
  loop
    begin
      if r.status_code is distinct from 200 then
        raise exception 'overpass HTTP %: %', coalesce(r.status_code::text, '-'), left(coalesce(r.error_msg, r.content, ''), 200);
      end if;
      perform public.fuel_station_store_cell(r.cell, r.content::jsonb);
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
    select cell, lat, lon from public.fuel_station_import_cells
    where imported_at is null or imported_at < now() - interval '30 days'
    -- 失敗した大区画は後回しにする（問い合わせた時刻の古い順）
    order by imported_at nulls first, requested_at nulls first, abs(lat - 35) + abs(lon - 137)
    limit greatest(p_batch, 0)
  loop
    v_query := format(
      '[out:json][timeout:60];(node["amenity"="fuel"](%s,%s,%s,%s);way["amenity"="fuel"](%s,%s,%s,%s););out center tags;',
      r.lat, r.lon, r.lat + 1, r.lon + 1, r.lat, r.lon, r.lat + 1, r.lon + 1
    );
    select net.http_get(
      url := 'https://overpass-api.de/api/interpreter',
      params := jsonb_build_object('data', v_query),
      headers := jsonb_build_object('user-agent', 'ijilog-fuel-stations/1.0 (+https://www.holy-inc.jp/)'),
      timeout_milliseconds := 90000
    ) into v_request;
    update public.fuel_station_import_cells set request_id = v_request, requested_at = now() where cell = r.cell;
    v_requested := v_requested + 1;
  end loop;
  return jsonb_build_object('stored', v_stored, 'failed', v_failed, 'requested', v_requested);
end;
$$;

revoke all on function public.fuel_station_import_tick(integer) from public, anon, authenticated;
