import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  matchRecall,
  matchRecalls,
  normalizeModelCode,
  parseJapaneseDate,
  parseRecallDocument,
  parseRecallListPage,
  parseRecallPressPage,
  parseSmallVolumeDocument,
  recallNotifications,
  splitChassisNumber,
  type RecallLike,
} from '../../supabase/functions/_shared/domain/recalls.ts';

// 国土交通省の公開資料（2026年12月時点の実物の文字・HTML）
const fixture = (name: string) => readFileSync(new URL(`../fixtures/recalls/${name}`, import.meta.url), 'utf8');

describe('リコール情報：国交省の資料の読み取り', () => {
  it('年ごとの一覧から、リコールと改善対策の報道発表を分けて集める', () => {
    const entries = parseRecallListPage(fixture('list_r8.html'));
    expect(entries.length).toBeGreaterThan(5);
    expect(entries.find((e) => e.id === 'jidosha08_hh_005913')).toEqual({
      id: 'jidosha08_hh_005913',
      kind: 'recall',
      url: 'https://www.mlit.go.jp/report/press/jidosha08_hh_005913.html',
    });
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
  });

  it('報道発表から題・届出日・届出一覧表の PDF を取り出す', () => {
    const page = parseRecallPressPage(fixture('press_005913.html'));
    expect(page.title).toContain('ホンダ');
    expect(page.notifiedOn).toBe('2026-12-10');
    expect(page.pdfUrl).toBe('https://www.mlit.go.jp/report/press/content/002049642.pdf');
  });

  it('和暦の日付を読む（全角・元年も）', () => {
    expect(parseJapaneseDate('令和８年１２月１０日')).toBe('2026-12-10');
    expect(parseJapaneseDate('平成31年1月7日')).toBe('2019-01-07');
    expect(parseJapaneseDate('令和元年5月1日')).toBe('2019-05-01');
    expect(parseJapaneseDate('日付なし')).toBeNull();
  });

  it('届出一覧表から届出番号・届出者・部位・型式・車台番号の範囲を取り出す（ホンダ）', () => {
    const doc = parseRecallDocument(fixture('005913.txt'));
    expect(doc.noticeNumber).toBe('5923');
    expect(doc.maker).toContain('本田技研工業');
    expect(doc.part).toContain('ニュートラルスイッチ');
    expect(doc.remedy).toContain('対策品と交換');
    expect(doc.modelCodes).toEqual(['8BL-SC83']);
    expect(doc.vinRanges).toEqual([
      { frame: 'SC83', from: 1000011, to: 1007410 },
      { frame: 'SC83', from: 1100011, to: 1104717 },
      { frame: 'SC83', from: 1200001, to: 1200631 },
    ]);
  });

  it('型式がいくつもある届け出も読む（スズキ・マツダ）。電話番号は型式にしない', () => {
    const suzuki = parseRecallDocument(fixture('005783.txt'));
    expect(suzuki.modelCodes).toContain('DAA-MK53S');
    expect(suzuki.vinRanges).toContainEqual({ frame: 'MK53S', from: 180362, to: 251708 });
    const mazda = parseRecallDocument(fixture('005918.txt'));
    expect(mazda.modelCodes).toEqual(expect.arrayContaining(['LA-SE3P', 'ABA-SE3P', 'CBA-SE3P', 'CBA-ER3P']));
    expect(mazda.vinRanges).toContainEqual({ frame: 'SE3P', from: 100078, to: 308439 });
    for (const d of [suzuki, mazda]) expect(d.modelCodes.some((c) => /^\d+-\d+$/.test(c))).toBe(false);
  });

  it('1台だけの車台番号も範囲として読む', () => {
    const doc = parseRecallDocument(fixture('005640.txt'));
    expect(doc.vinRanges).toContainEqual({ frame: 'V37', from: 72451, to: 72451 });
  });

  it('輸入車の17けたの車台番号は範囲として読まない（誤って照らし合わせないため）', () => {
    const doc = parseRecallDocument(fixture('005920.txt'));
    expect(doc.vinRanges.some((r) => r.frame.startsWith('HA7KJB4B'))).toBe(false);
  });
});

describe('リコール情報：クルマとの照らし合わせ', () => {
  const recall: RecallLike = {
    id: 'r1',
    kind: 'recall',
    notifiedOn: '2026-12-01',
    modelCodes: ['DAA-MK53S', '8BL-SC83'],
    vinRanges: [{ frame: 'MK53S', from: 180362, to: 251708 }],
  };

  it('型式・車台番号を比べられる形にする（全角・小文字・空白）', () => {
    expect(normalizeModelCode('ｄａａ－ｍｋ５３ｓ ')).toBe('DAA-MK53S');
    expect(splitChassisNumber('MK53S-0200000')).toEqual({ frame: 'MK53S', number: 200000 });
    expect(splitChassisNumber('HA7KJB4B9MB000820')).toBeNull();
  });

  it('車台番号が範囲に入れば in_range、範囲の外なら型式が同じでも当てはまらない', () => {
    expect(matchRecall({ modelCode: 'DAA-MK53S', chassisNumber: 'MK53S-200000' }, recall)).toBe('in_range');
    expect(matchRecall({ modelCode: 'DAA-MK53S', chassisNumber: 'MK53S-900000' }, recall)).toBeNull();
    // 型式が無くても、車台番号で当てはまる
    expect(matchRecall({ modelCode: null, chassisNumber: 'MK53S-200000' }, recall)).toBe('in_range');
  });

  it('車台番号が無い・届け出に同じ車台の範囲が無いときは、型式で model とする', () => {
    expect(matchRecall({ modelCode: 'DAA-MK53S', chassisNumber: null }, recall)).toBe('model');
    expect(matchRecall({ modelCode: '8BL-SC83', chassisNumber: 'SC83-1000020' }, recall)).toBe('model');
    expect(matchRecall({ modelCode: 'DBA-NHP10', chassisNumber: null }, recall)).toBeNull();
    expect(matchRecall({ modelCode: null, chassisNumber: null }, recall)).toBeNull();
  });

  it('当てはまるものを新しい順に並べる', () => {
    const older = { ...recall, id: 'r0', notifiedOn: '2025-01-01' };
    expect(matchRecalls({ modelCode: 'DAA-MK53S', chassisNumber: null }, [older, recall]).map((m) => m.recall.id)).toEqual(['r1', 'r0']);
  });

  it('新しい届け出だけを1回知らせる。確かめた記録・送った記録・60日より前のものは知らせない', () => {
    const base = {
      vehicleName: 'スペーシア',
      today: '2026-12-12',
      vehicle: { modelCode: 'DAA-MK53S', chassisNumber: 'MK53S-200000' },
      recalls: [{ ...recall, part: '電気装置' }, { ...recall, id: 'old', notifiedOn: '2026-09-01' }],
      resolved: new Set<string>(),
      sentKeys: new Set<string>(),
    };
    const r = recallNotifications(base);
    expect(r.map((n) => n.keys[0])).toEqual(['recall:r1']);
    expect(r[0].title).toBe('スペーシア：リコールの届け出がありました');
    expect(r[0].body).toContain('車台番号が対象の範囲に入っています（電気装置）');
    expect(recallNotifications({ ...base, resolved: new Set(['r1']) })).toEqual([]);
    expect(recallNotifications({ ...base, sentKeys: new Set(['recall:r1']) })).toEqual([]);
  });
});

describe('リコール情報：HTML の文字の戻し方', () => {
  it('「&amp;lt;」は「&lt;」のまま残す（二重に戻さない）', () => {
    const page = parseRecallPressPage('<title>報道発表資料：A&amp;lt;B - 国土交通省</title>');
    expect(page.title).toBe('A&lt;B');
  });
});

describe('リコール情報：見出しと中身が別の列に並ぶ届出一覧表', () => {
  it('別の欄の見出しが混じった値は使わず、届出者は会社名から探す', () => {
    const mercedes = parseRecallDocument(fixture('005892.txt'));
    expect(mercedes.maker).toBe('メルセデス・ベンツ日本合同会社');
    expect(mercedes.part ?? '').not.toContain('改善措置の内容');
    expect(mercedes.defect ?? '').not.toContain('自動車使用者及び');
    expect(parseRecallDocument(fixture('005879.txt')).maker).toBe('いすゞ自動車株式会社');
    expect(parseRecallDocument(fixture('005923.txt')).maker).toBe('東プレ株式会社');
  });

  it('部位の後ろに続いた余計な文を切る', () => {
    expect(parseRecallDocument(fixture('005900.txt')).part).toBe('原動機（ウォーターポンプ）');
  });

  it('型式・車台番号の読み取りは変わらない', () => {
    const isuzu = parseRecallDocument(fixture('005879.txt'));
    expect(isuzu.modelCodes.length).toBeGreaterThan(50);
    expect(isuzu.vinRanges.length).toBeGreaterThan(20);
  });
});

describe('少数台数のまとめ（月ごとの PDF）', () => {
  it('報道発表のページ：「一覧」の字が無くても、添付の PDF を届出の PDF とみなす', () => {
    const page = parseRecallPressPage(fixture('press_005930.html'));
    expect(page.title).toBe('少数台数のリコール届出の公表について（令和８年１１月分）');
    expect(page.notifiedOn).toBe('2026-12-21');
    expect(page.pdfUrl).toBe('https://www.mlit.go.jp/report/press/content/002051144.pdf');
  });

  it('令和8年11月分：届け出を1件ずつ読み、型式で照らし合わせられる形にする', () => {
    const entries = parseSmallVolumeDocument(fixture('small_005930.txt'), '2026-12-21');
    expect(entries).toHaveLength(8);
    expect(entries[0]).toMatchObject({
      index: 1,
      maker: '株式会社タダノ',
      notifiedOn: '2026-11-06',
      noticeNumber: '5906',
      carName: 'タダノ',
      commonName: 'GR-160N-5',
      modelCodes: ['YDS-T018'],
      units: 23,
      part: 'ホイール・クレーンのアクスルシャフトのセンターヨーク',
    });
    // 輸入車の届出番号・乗用車の型式
    expect(entries[3]).toMatchObject({ maker: '東風本田汽車有限公司', noticeNumber: '外-4261', commonName: 'INSIGHT', modelCodes: ['ZAA-RM7'] });
    // 型式が「不明」「―」のものは型式なし（推測で埋めない）
    expect(entries[1].modelCodes).toEqual([]);
    expect(entries[2]).toMatchObject({ modelCodes: [], commonName: null });
    // 最後の届け出に、PDF の終わりの参考の表・問い合わせ先が混じらない
    expect(entries[7].defect).not.toMatch(/参考|問い合わせ先/);
    expect(entries[7].modelCodes).toEqual(['3LA-P845G06H']);
  });

  it('令和元年12月分（古い形：「届出者：」・半角の数字）：12月の届け出は前の年にする', () => {
    const entries = parseSmallVolumeDocument(fixture('small_003595.txt'), '2020-01-09');
    expect(entries).toHaveLength(6);
    expect(entries[1]).toMatchObject({
      maker: 'トヨタ自動車株式会社',
      notifiedOn: '2019-12-11',
      noticeNumber: '4626',
      carName: 'レクサス',
      modelCodes: ['DBA-AYZ10'],
      units: 28,
      part: '運転者席用ニーエアバッグ',
    });
    expect(entries[2].noticeNumber).toBe('外-2967');
  });

  it('訂正の PDF（同じ届け出が「新」「旧」で2回）は1件にする', () => {
    const entries = parseSmallVolumeDocument(fixture('small_004847.txt'), '2023-07-14');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ index: 6, maker: 'Ferrari Japan 株式会社', noticeNumber: '外-3624', modelCodes: ['7LA-171K'] });
  });

  it('前の届け出の本文に「2」などの数字があっても、見出しを取り違えない（令和4年12月分）', () => {
    const entries = parseSmallVolumeDocument(fixture('small_004686.txt'), '2023-01-25');
    expect(entries.map((e) => e.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(entries[7]).toMatchObject({ maker: 'メルセデス・ベンツ日本株式会社', noticeNumber: '外-3540' });
    // 令和5年1月の報道発表に載る12月の届け出は、前の年（2022年）
    expect(entries[0].notifiedOn?.slice(0, 7)).toBe('2022-12');
  });

  it('報道発表の日が分からなければ、届出日は空にする', () => {
    expect(parseSmallVolumeDocument(fixture('small_005930.txt'), null)[0].notifiedOn).toBeNull();
  });
});
