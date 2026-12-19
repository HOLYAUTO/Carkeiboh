// ガソリンスタンドの場所を、区画（約5km四方）ごとに返す。
// スタンドの一覧は、データベースが OpenStreetMap（Overpass API）から1度ごとの大区画に分けて取り込む
// （fuel_station_import_tick、毎月取り直す。migrations/20261219000001_fuel_station_import.sql）。
// この関数は Overpass に問い合わせない（Edge Functions の送信元は 406 で断られるため）。
// 区画の名前だけを受け取り、利用者の正確な位置は受け取らない
import { cellOfTile, isTileKey, type FuelStation } from '../_shared/fuel-stations.ts';
import { handle, HttpError, json, readJson, requirePost } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';

const MAX_TILES = 9;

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
    const cells = [...new Set(keys.map(cellOfTile))];
    const [{ data: rows, error }, { data: imported, error: cellError }] = await Promise.all([
      admin.from('fuel_station_tiles').select('tile, stations').in('tile', keys),
      admin.from('fuel_station_import_cells').select('cell').in('cell', cells).not('imported_at', 'is', null),
    ]);
    if (error) throw error;
    if (cellError) throw cellError;
    const stations = new Map((rows ?? []).map((r) => [r.tile as string, r.stations as FuelStation[]]));
    const importedCells = new Set((imported ?? []).map((r) => r.cell as string));
    // 取り込み済みの大区画で表に無い区画は、スタンドが無い（0件）。まだ取り込んでいない大区画の区画は返さない（端末はあとで取り直す）
    const result: Record<string, FuelStation[]> = {};
    const failed: string[] = [];
    for (const tile of keys) {
      if (stations.has(tile)) result[tile] = stations.get(tile)!;
      else if (importedCells.has(cellOfTile(tile))) result[tile] = [];
      else failed.push(tile);
    }
    if (Object.keys(result).length === 0) throw new HttpError(502, 'stations_unavailable', 'ガソリンスタンドの場所をまだ用意できていません。');
    return json({ tiles: result, failed, attribution: '© OpenStreetMap contributors' });
  }),
);
