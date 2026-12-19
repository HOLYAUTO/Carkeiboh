import { describe, expect, it } from 'vitest';
import {
  cellOfTile,
  distanceMeters,
  shouldNotifyVisit,
  isTileKey,
  isVisit,
  nearestStations,
  isOverpassFailure,
  isTileCacheFresh,
  parseOverpass,
  stationAt,
  tileBounds,
  tileOf,
  tilesAround,
  type FuelStation,
} from '../../supabase/functions/_shared/fuel-stations.ts';

const osaka = { latitude: 34.7025, longitude: 135.4959 };

describe('区画', () => {
  it('0.05度ごとの番号で、範囲が戻せる', () => {
    expect(tileOf(osaka)).toBe('694_2709');
    expect(tileBounds('694_2709')).toEqual({ south: 34.7, west: 135.45, north: 34.75, east: 135.5 });
    expect(isTileKey('694_2709')).toBe(true);
    expect(isTileKey('694_2709; drop')).toBe(false);
    expect(isTileKey('9999_0')).toBe(false);
  });
  it('区画の境の近くなら隣の区画も入れる', () => {
    expect(tilesAround(osaka, 150)).toEqual(['694_2709']);
    // 東経 135.5 の境から約 90m
    expect(new Set(tilesAround({ latitude: 34.7025, longitude: 135.499 }, 150))).toEqual(new Set(['694_2709', '694_2710']));
    expect(tilesAround(osaka, 6000).length).toBeGreaterThanOrEqual(4);
  });
});

describe('スタンドの判定', () => {
  const stations: FuelStation[] = [
    { id: 'node/1', name: 'A店', latitude: 34.7026, longitude: 135.496 },
    { id: 'node/2', name: 'B店', latitude: 34.71, longitude: 135.5 },
  ];
  it('150m 以内のいちばん近いスタンド', () => {
    expect(distanceMeters(osaka, stations[0])).toBeLessThan(20);
    expect(stationAt(osaka, stations)?.name).toBe('A店');
    expect(stationAt({ latitude: 34.72, longitude: 135.52 }, stations)).toBeNull();
  });
  it('位置の誤差が大きすぎるときは判定しない', () => {
    expect(stationAt({ ...osaka, accuracy: 1200 }, stations)).toBeNull();
  });
  it('近い順', () => {
    expect(nearestStations(osaka, stations, 1).map((s) => s.name)).toEqual(['A店']);
  });
  it('2〜60分の滞在を立ち寄りとみなす', () => {
    expect(isVisit(0, 60_000)).toBe(false);
    expect(isVisit(0, 5 * 60_000)).toBe(true);
    expect(isVisit(0, 90 * 60_000)).toBe(false);
  });
});

describe('parseOverpass', () => {
  it('node と way（center）を読み、名前が無ければブランド', () => {
    expect(
      parseOverpass({
        elements: [
          { type: 'node', id: 1, lat: 34.1, lon: 135.1, tags: { name: 'ENEOS 梅田SS' } },
          { type: 'way', id: 2, center: { lat: 34.2, lon: 135.2 }, tags: { brand: '出光' } },
          { type: 'node', id: 3, tags: { name: '位置なし' } },
        ],
      }),
    ).toEqual([
      { id: 'node/1', name: 'ENEOS 梅田SS', latitude: 34.1, longitude: 135.1 },
      { id: 'way/2', name: '出光', latitude: 34.2, longitude: 135.2 },
    ]);
    expect(parseOverpass(null)).toEqual([]);
  });
});

describe('shouldNotifyVisit（スタンドを出たときの通知）', () => {
  const min = 60_000;
  it('2〜60分いて、給油を記録しておらず、今日まだ出していなければ出す', () => {
    expect(shouldNotifyVisit({ enteredAtMs: 1000, exitedAtMs: 1000 + 5 * min, lastFuelSavedAtMs: null, alreadyNotifiedToday: false })).toBe(true);
  });
  it('前を通っただけ・入った時刻が分からない・長い駐車は出さない', () => {
    expect(shouldNotifyVisit({ enteredAtMs: 1000, exitedAtMs: 1000 + min, lastFuelSavedAtMs: null, alreadyNotifiedToday: false })).toBe(false);
    expect(shouldNotifyVisit({ enteredAtMs: null, exitedAtMs: 5 * min, lastFuelSavedAtMs: null, alreadyNotifiedToday: false })).toBe(false);
    expect(shouldNotifyVisit({ enteredAtMs: 1000, exitedAtMs: 1000 + 90 * min, lastFuelSavedAtMs: null, alreadyNotifiedToday: false })).toBe(false);
  });
  it('立ち寄りのあいだに給油を記録していたら出さない（入る前の記録は関係ない）', () => {
    expect(shouldNotifyVisit({ enteredAtMs: 1000, exitedAtMs: 1000 + 5 * min, lastFuelSavedAtMs: 1000 + 3 * min, alreadyNotifiedToday: false })).toBe(false);
    expect(shouldNotifyVisit({ enteredAtMs: 1000, exitedAtMs: 1000 + 5 * min, lastFuelSavedAtMs: 500, alreadyNotifiedToday: false })).toBe(true);
  });
  it('同じスタンドは1日1回まで', () => {
    expect(shouldNotifyVisit({ enteredAtMs: 1000, exitedAtMs: 1000 + 5 * min, lastFuelSavedAtMs: null, alreadyNotifiedToday: true })).toBe(false);
  });
});

describe('Overpass の返事が使えるか・ためた区画の鮮度', () => {
  it('混んでいて時間切れになった返事は失敗にする（0件としてためない）', () => {
    expect(isOverpassFailure({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 26 seconds.' })).toBe(true);
    expect(isOverpassFailure({ elements: [], remark: 'runtime error: Query run out of memory' })).toBe(true);
    expect(isOverpassFailure(null)).toBe(true);
    expect(isOverpassFailure({ remark: 'x' })).toBe(true);
    expect(isOverpassFailure({ elements: [] })).toBe(false);
    expect(isOverpassFailure({ elements: [{ type: 'node', id: 1, lat: 1, lon: 1 }] })).toBe(false);
  });
  it('0件の区画は1日、スタンドのある区画は決めた日数だけ使う', () => {
    const day = 86_400_000;
    expect(isTileCacheFresh(0, 0, day / 2, 30)).toBe(true);
    expect(isTileCacheFresh(0, 0, day, 30)).toBe(false);
    expect(isTileCacheFresh(3, 0, 29 * day, 30)).toBe(true);
    expect(isTileCacheFresh(3, 0, 30 * day, 30)).toBe(false);
  });
});

describe('cellOfTile（データベースが取り込む1度ごとの大区画）', () => {
  it('0.05度の区画を、20×20 ずつの大区画にまとめる', () => {
    expect(cellOfTile('714_2795')).toBe('35_139');
    expect(cellOfTile(tileOf(osaka))).toBe('34_135');
    expect(cellOfTile('719_2799')).toBe('35_139');
    expect(cellOfTile('720_2800')).toBe('36_140');
  });
});
