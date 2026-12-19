// ガソリンスタンドの場所を、区画（約5km四方）ごとに返す。OpenStreetMap（Overpass API）から取り、30日間ためる。
// 区画の名前だけを受け取り、利用者の正確な位置は受け取らない
import { isOverpassFailure, isTileCacheFresh, isTileKey, parseOverpass, tileBounds, type FuelStation } from '../_shared/fuel-stations.ts';
import { handle, HttpError, json, readJson, requirePost } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';

const MAX_TILES = 9;
const CACHE_DAYS = 30;
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

async function fetchTile(tile: string): Promise<FuelStation[]> {
  const b = tileBounds(tile);
  const bbox = `${b.south},${b.west},${b.north},${b.east}`;
  const query = `[out:json][timeout:25];(node["amenity"="fuel"](${bbox});way["amenity"="fuel"](${bbox}););out center tags;`;
  // POST だと 406 が返るようになった（2026-12-18）。データベースから GET で同じ問い合わせをすると通るため、GET で送る
  const res = await fetch(`${OVERPASS_URL}?data=${encodeURIComponent(query)}`, {
    headers: { accept: 'application/json', 'user-agent': 'ijilog-fuel-stations/1.0 (+https://www.holy-inc.jp/)' },
    signal: AbortSignal.timeout(40_000),
  });
  if (!res.ok) throw new Error(`overpass HTTP ${res.status}: ${(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`);
  const body = await res.json();
  // 混んでいるときは 200 のまま空の結果と remark が返る。0件としてためない
  if (isOverpassFailure(body)) throw new Error(`overpass: ${(body as { remark?: string })?.remark ?? 'no elements'}`);
  return parseOverpass(body);
}

Deno.serve(
  handle(async (req) => {
    requirePost(req);
    const admin = adminClient();
    await requireUser(req, admin);
    const { tiles } = await readJson<{ tiles: unknown }>(req);
    if (!Array.isArray(tiles) || tiles.length === 0 || tiles.length > MAX_TILES || !tiles.every(isTileKey)) {
      throw new HttpError(400, 'invalid_tiles', '区画の指定が正しくありません。');
    }
    const keys = [...new Set(tiles as string[])];
    const now = Date.now();
    const since = new Date(now - CACHE_DAYS * 86_400_000).toISOString();
    const { data: cached, error } = await admin.from('fuel_station_tiles').select('tile, stations, fetched_at').in('tile', keys).gte('fetched_at', since);
    if (error) throw error;
    const result = new Map<string, FuelStation[]>(
      (cached ?? [])
        .filter((r) => isTileCacheFresh((r.stations as FuelStation[]).length, Date.parse(r.fetched_at as string), now, CACHE_DAYS))
        .map((r) => [r.tile as string, r.stations as FuelStation[]]),
    );
    // 取れなかった区画は返さない（端末は次の機会に取り直す）。1つも取れなければ 502
    const failed: string[] = [];
    for (const tile of keys.filter((k) => !result.has(k))) {
      try {
        const stations = await fetchTile(tile);
        result.set(tile, stations);
        await admin.from('fuel_station_tiles').upsert({ tile, stations, fetched_at: new Date().toISOString() });
      } catch (e) {
        console.error('fuel-stations', tile, e);
        failed.push(tile);
      }
    }
    if (result.size === 0) throw new HttpError(502, 'stations_unavailable', 'ガソリンスタンドの場所を取れませんでした。');
    return json({ tiles: Object.fromEntries(result), failed, attribution: '© OpenStreetMap contributors' });
  }),
);
