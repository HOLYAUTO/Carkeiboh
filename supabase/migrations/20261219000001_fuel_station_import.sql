-- ガソリンスタンドの一覧を、データベースから OpenStreetMap（Overpass API）にまとめて問い合わせて取り込む。
-- Edge Functions の送信元は Overpass に 406 で断られるようになった（2026-12-18、docs/error-codes.md の記録）が、
-- データベース（pg_net）からの問い合わせは通る。そこで日本を1度ごとの「大区画」に分け、少しずつ取り込んで
-- fuel_station_tiles（0.05度の区画ごとのスタンド）に入れる。fuel-stations 関数はこの表から返すだけにする。
-- 定期実行（pg_cron）の登録は supabase/cron.example.sql。

-- 1度ごとの大区画（例：'35_139' は北緯35〜36度・東経139〜140度）。取り込んだ時刻と、問い合わせ中のリクエスト
create table public.fuel_station_import_cells (
  cell text primary key check (cell ~ '^\d{1,2}_\d{1,3}$'),
  lat integer not null,
  lon integer not null,
  imported_at timestamptz,
  station_count integer,
  request_id bigint,
  requested_at timestamptz,
  last_error text
);

alter table public.fuel_station_import_cells enable row level security;
revoke all on public.fuel_station_import_cells from anon, authenticated;

-- 日本のまわり（北緯24〜45度・東経122〜153度）。海だけの大区画は0件で返るので、そのまま取り込み済みにする
insert into public.fuel_station_import_cells (cell, lat, lon)
select lat || '_' || lon, lat, lon
from generate_series(24, 45) as lat, generate_series(122, 153) as lon;

-- Overpass の返事を1つの大区画の分として fuel_station_tiles に入れる。返したスタンドの数。
-- 返事が使えない（elements が無い・時間切れなどの remark がある）ときは例外にする（0件としてためない）
create or replace function public.fuel_station_store_cell(p_cell text, p_body jsonb)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_lat integer;
  v_lon integer;
  v_count integer;
begin
  select lat, lon into v_lat, v_lon from public.fuel_station_import_cells where cell = p_cell;
  if v_lat is null then
    raise exception 'unknown cell %', p_cell;
  end if;
  if p_body is null or jsonb_typeof(p_body -> 'elements') is distinct from 'array' then
    raise exception 'overpass: no elements';
  end if;
  if coalesce(p_body ->> 'remark', '') ~* '(runtime error|timed out|out of memory|rate limit|too many)' then
    raise exception 'overpass: %', left(p_body ->> 'remark', 200);
  end if;

  -- この大区画の中の 0.05度の区画（20×20）を入れ替える
  delete from public.fuel_station_tiles
  where floor(split_part(tile, '_', 1)::numeric / 20) = v_lat
    and floor(split_part(tile, '_', 2)::numeric / 20) = v_lon;

  with stations as (
    select
      coalesce(e ->> 'type', 'node') || '/' || (e ->> 'id') as id,
      left(coalesce(e -> 'tags' ->> 'name:ja', e -> 'tags' ->> 'name', e -> 'tags' ->> 'brand', e -> 'tags' ->> 'operator', 'ガソリンスタンド'), 60) as name,
      round(coalesce((e ->> 'lat')::numeric, (e -> 'center' ->> 'lat')::numeric), 6) as latitude,
      round(coalesce((e ->> 'lon')::numeric, (e -> 'center' ->> 'lon')::numeric), 6) as longitude
    from jsonb_array_elements(p_body -> 'elements') as e
    where e ->> 'id' is not null
      and coalesce(e ->> 'lat', e -> 'center' ->> 'lat') is not null
      and coalesce(e ->> 'lon', e -> 'center' ->> 'lon') is not null
  ),
  tiled as (
    -- アプリ・関数と同じ区画の名前（floor(緯度 / 0.05)_floor(経度 / 0.05)）
    select distinct on (id) id, name, latitude, longitude,
      floor(latitude / 0.05)::integer as a,
      floor(longitude / 0.05)::integer as b
    from stations
  ),
  inside as (
    -- 大区画の境の上のスタンドは、隣の大区画の分として入れる
    select * from tiled where floor(a::numeric / 20) = v_lat and floor(b::numeric / 20) = v_lon
  ),
  inserted as (
    insert into public.fuel_station_tiles (tile, stations, fetched_at)
    select a || '_' || b,
      jsonb_agg(jsonb_build_object('id', id, 'name', name, 'latitude', latitude, 'longitude', longitude) order by id),
      now()
    from inside
    group by a, b
    returning jsonb_array_length(stations) as n
  )
  select coalesce(sum(n), 0) into v_count from inserted;

  update public.fuel_station_import_cells
  set imported_at = now(), station_count = v_count, request_id = null, last_error = null
  where cell = p_cell;
  return v_count;
end;
$$;

-- 定期実行から呼ぶ。届いた返事を取り込み、まだ取り込んでいない（または30日たった）大区画を p_batch 件だけ問い合わせる
create or replace function public.fuel_station_import_tick(p_batch integer default 4)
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
    order by imported_at nulls first, abs(lat - 35) + abs(lon - 137)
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

-- 利用者からは呼ばせない（定期実行・service role だけ）
revoke all on function public.fuel_station_store_cell(text, jsonb) from public, anon, authenticated;
revoke all on function public.fuel_station_import_tick(integer) from public, anon, authenticated;
