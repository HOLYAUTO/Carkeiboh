import { describe, expect, it } from 'vitest';
import {
  hasSeveralItemLines,
  splitVehicleItems,
  splitByCategory,
  draftForSplit,
  draftsForSplits,
  isDraftSufficient,
  mergeDrafts,
  parseJapaneseNumber,
  parseReceiptText,
  parseSpokenRecord,
  sanitizeDraft,
} from '../../supabase/functions/_shared/record-draft.ts';

const TODAY = '2026-10-24';

describe('数の読み取り', () => {
  it.each([
    ['4500', 4500],
    ['4千500', 4500],
    ['1万2000', 12000],
    ['1.2万', 12000],
    ['三千五百', 3500],
    ['四万千', 41000],
    ['十万', 100000],
  ])('%s → %d', (token, expected) => {
    expect(parseJapaneseNumber(token)).toBe(expected);
  });

  it('数でない文字があれば読まない', () => {
    expect(parseJapaneseNumber('4500a')).toBeNull();
  });
});

describe('音声の解析', () => {
  it('給油：日付・金額・走行距離・項目を読む', () => {
    expect(parseSpokenRecord('昨日ガソリン満タンで4,500円、走行距離41200キロ', TODAY)).toEqual({
      date: '2026-10-23',
      amountYen: 4500,
      odo: 41200,
      category: 'fuel',
      fullTank: true,
    });
  });

  it('全角数字と km を読む', () => {
    expect(parseSpokenRecord('４１２００ｋｍ', TODAY)).toEqual({ odo: 41200, category: 'odometer' });
  });

  it('漢数字の金額を読む', () => {
    expect(parseSpokenRecord('高速代 三千五百円', TODAY)).toMatchObject({ amountYen: 3500, category: 'parking_toll' });
  });

  it('オイル交換とフィルター交換', () => {
    expect(parseSpokenRecord('今日オイル交換 フィルターも交換 3万5000キロ', TODAY)).toEqual({
      date: TODAY,
      odo: 35000,
      filterChanged: true,
      category: 'oil_change',
      note: 'オイル交換 フィルターも交換',
    });
    expect(parseSpokenRecord('オイル交換 フィルターは交換なし', TODAY).filterChanged).toBe(false);
  });

  it('月日の指定。年がなく未来になる日付は前の年', () => {
    expect(parseSpokenRecord('10月3日 洗車 1500円', TODAY)).toEqual({
      date: '2026-10-03',
      amountYen: 1500,
      category: 'maintenance',
      note: '洗車',
    });
    expect(parseSpokenRecord('12月30日 駐車場 800円', TODAY).date).toBe('2025-12-30');
  });

  it('N日前', () => {
    expect(parseSpokenRecord('3日前に給油 5000円', TODAY).date).toBe('2026-10-21');
  });

  it('項目名だけの言葉はメモにしない', () => {
    expect(parseSpokenRecord('ガソリン 4500円', TODAY).note).toBeUndefined();
  });

  it('読み取れなければ空', () => {
    expect(parseSpokenRecord('えーと', TODAY)).toEqual({ note: 'えーと' });
    expect(parseSpokenRecord('', TODAY)).toEqual({});
  });
});

describe('読み取り結果の検証', () => {
  it('範囲外・形式違いの値は捨てる', () => {
    expect(
      sanitizeDraft(
        { date: '2026-13-01', amountYen: -1, odo: 3_000_000, category: 'gasoline', filterChanged: 'yes', note: '  ' },
        TODAY,
      ),
    ).toEqual({});
  });

  it('整備の作業の内容は決まった値だけ、交換した部品は200文字まで残す', () => {
    expect(sanitizeDraft({ workKind: 'replacement', parts: ' ワイパーゴム、エアコンフィルター ' }, TODAY)).toEqual({
      workKind: 'replacement',
      parts: 'ワイパーゴム、エアコンフィルター',
    });
    expect(sanitizeDraft({ workKind: 'wash', parts: '  ' }, TODAY)).toEqual({});
    expect(sanitizeDraft({ parts: 'あ'.repeat(250) }, TODAY).parts).toHaveLength(200);
  });

  it('未来の日付は翌日まで', () => {
    expect(sanitizeDraft({ date: '2026-10-25' }, TODAY)).toEqual({ date: '2026-10-25' });
    expect(sanitizeDraft({ date: '2026-10-26' }, TODAY)).toEqual({});
  });

  it('正しい値は残す', () => {
    expect(
      sanitizeDraft({ date: '2026-10-01', amountYen: 4500.4, odo: 41200, category: 'fuel', filterChanged: false, note: 'ENEOS' }, TODAY),
    ).toEqual({ date: '2026-10-01', amountYen: 4500, odo: 41200, category: 'fuel', filterChanged: false, note: 'ENEOS' });
  });
});

describe('端末の OCR の解析', () => {
  it('ガソリンスタンドのレシート：合計・日付・項目を拾い、小計・お預りは使わない', () => {
    const lines = [
      'ENEOS 〇〇SS',
      '2026/10/23(金) 18:42',
      'レギュラー 32.15L',
      '小計 ¥4,500',
      '(内消費税 ¥409)',
      '合計 ¥4,500',
      'お預り ¥5,000',
      'お釣 ¥500',
    ];
    expect(parseReceiptText(lines, 'fuel', TODAY)).toEqual({
      amountYen: 4500,
      date: '2026-10-23',
      category: 'fuel',
      fuelLiters: 32.15,
      fuelType: 'regular',
    });
  });

  it('「合計」と金額が別の行でも拾う。令和の日付も読む', () => {
    const lines = ['令和8年10月20日', 'タイヤ交換', 'ご請求金額', '32,800円'];
    expect(parseReceiptText(lines, 'maintenance', TODAY)).toEqual({ amountYen: 32800, date: '2026-10-20', category: 'maintenance' });
  });

  it('オイル交換の明細：走行距離を拾い、次回の目安は使わない', () => {
    const lines = ['作業日 26.10.24', 'エンジンオイル交換', 'オイルエレメント', '走行距離 41,200km', '次回交換目安 46,200km', '合計 6,380円'];
    expect(parseReceiptText(lines, 'oil_change', TODAY)).toEqual({
      date: '2026-10-24',
      odo: 41200,
      amountYen: 6380,
      filterChanged: true,
      category: 'oil_change',
    });
  });

  it('メーターの写真：時刻・トリップを除いた数が1つなら総走行距離', () => {
    expect(parseReceiptText(['12:34', 'TRIP A 123.4', '41200', '22°C'], 'odometer', TODAY)).toEqual({ odo: 41200 });
    // 候補が2つあれば決めない（サーバーで読み直す）
    expect(parseReceiptText(['41200', '1234'], 'odometer', TODAY)).toEqual({});
  });

  it('ラベルのない数を走行距離にするのはメーターの写真だけ。金額・電話番号・日付は候補にしない', () => {
    expect(parseReceiptText(['オイル交換', '6380円'], 'oil_change', TODAY).odo).toBeUndefined();
    expect(parseReceiptText(['TEL 03-1234-5678', '2026/10/24', '¥6380', '41200'], 'odometer', TODAY).odo).toBe(41200);
  });

  it('未来すぎる日付・合計のないレシートは拾わない', () => {
    expect(parseReceiptText(['2027/01/01', '¥1,200'], 'other', TODAY)).toEqual({});
  });
});

describe('端末の読み取りで足りるか', () => {
  it('走行距離だけ・オイル交換は走行距離があれば足りる', () => {
    expect(isDraftSufficient('odometer', { odo: 41200 })).toBe(true);
    expect(isDraftSufficient('oil_change', { amountYen: 6000 })).toBe(false);
  });

  it('支出は金額と日付の両方が要る', () => {
    expect(isDraftSufficient('maintenance', { amountYen: 4500, date: TODAY })).toBe(true);
    expect(isDraftSufficient('maintenance', { amountYen: 4500 })).toBe(false);
  });

  it('サーバーの結果を優先し、足りない項目を端末の結果で埋める', () => {
    expect(mergeDrafts({ amountYen: 4500, date: TODAY }, { amountYen: 4800, odo: 41200 })).toEqual({
      amountYen: 4800,
      date: TODAY,
      odo: 41200,
    });
  });
});

describe('給油の詳細（2026-11-05）', () => {
  it('音声：給油量・単価・油種・満タンを読む', () => {
    expect(parseSpokenRecord('今日レギュラー満タン 32.5リットル 単価172円 走行距離41200キロ', TODAY)).toEqual({
      date: TODAY,
      fuelLiters: 32.5,
      fuelUnitPrice: 172,
      fuelType: 'regular',
      fullTank: true,
      odo: 41200,
      category: 'fuel',
    });
  });

  it('音声：「リッター168.5円」「1リットルあたり」も単価として読む。合計の金額とは分ける', () => {
    const d = parseSpokenRecord('ハイオク 30リットル リッター168.5円 5055円', TODAY);
    expect(d).toMatchObject({ fuelLiters: 30, fuelUnitPrice: 168.5, amountYen: 5055, fuelType: 'premium' });
    expect(parseSpokenRecord('軽油 1リットルあたり150円 40リットル', TODAY)).toMatchObject({ fuelUnitPrice: 150, fuelLiters: 40, fuelType: 'diesel' });
  });

  it('音声：量と一緒に言った小さな金額は単価とみなす', () => {
    expect(parseSpokenRecord('30リットル 172円', TODAY)).toMatchObject({ fuelLiters: 30, fuelUnitPrice: 172 });
    expect(parseSpokenRecord('30リットル 5160円', TODAY)).toMatchObject({ fuelLiters: 30, amountYen: 5160 });
  });

  it('音声：マイルの走行距離も読む（単位はそのまま）', () => {
    expect(parseSpokenRecord('25600マイル', TODAY).odo).toBe(25600);
  });

  it('レシート：数量・単価・油種を読む。単価の行を合計と取り違えない', () => {
    const lines = ['ENEOS', '2026/10/23 18:02', 'レギュラー', '数量 32.15L', '税込単価 ¥172', '合計 ¥5,529'];
    expect(parseReceiptText(lines, 'fuel', TODAY)).toEqual({
      date: '2026-10-23',
      amountYen: 5529,
      fuelLiters: 32.15,
      fuelUnitPrice: 172,
      fuelType: 'regular',
      category: 'fuel',
    });
    expect(parseReceiptText(['軽油 40.00ℓ @148.5', '合計 5940円'], 'fuel', TODAY)).toMatchObject({ fuelLiters: 40, fuelUnitPrice: 148.5, fuelType: 'diesel' });
  });

  it('給油は給油量まで読めたときだけ端末の読み取りで足りるとする', () => {
    expect(isDraftSufficient('fuel', { amountYen: 4500, date: TODAY })).toBe(false);
    expect(isDraftSufficient('fuel', { amountYen: 4500, date: TODAY, fuelLiters: 26.1 })).toBe(true);
  });

  it('外から来た給油の値を検査する', () => {
    expect(sanitizeDraft({ fuelLiters: 32.154, fuelUnitPrice: 172.46, fuelType: 'regular', fullTank: true }, TODAY)).toEqual({
      fuelLiters: 32.15,
      fuelUnitPrice: 172.5,
      fuelType: 'regular',
      fullTank: true,
    });
    expect(sanitizeDraft({ fuelLiters: -1, fuelUnitPrice: 0, fuelType: 'gasoline', fullTank: 'yes' }, TODAY)).toEqual({});
  });
});

describe('レシートの品目ごとの判定', () => {
  const today = '2026-12-08';
  const base = { category: 'maintenance', date: '2026-12-01', amountYen: 3300 };

  it('内税：品目の合計が支払合計と同じなら、関係しない品目を引く', () => {
    const d = sanitizeDraft(
      {
        ...base,
        items: [
          { name: 'エンジンオイル 4L', amountYen: 3150, vehicleRelated: true },
          { name: 'お茶', amountYen: 150, vehicleRelated: false },
        ],
      },
      today,
    );
    expect(d.amountYen).toBe(3150);
    expect(d.receiptTotalYen).toBe(3300);
    expect(d.excludedItems).toEqual([{ name: 'お茶', amountYen: 150 }]);
    expect(d.excludedEstimated).toBeUndefined();
  });

  it('外税：品目の合計と支払合計が違えば、割合で分けた見込みにする', () => {
    const d = splitVehicleItems({ amountYen: 3300 }, [
      { name: 'ワイパー', amountYen: 2000, vehicleRelated: true },
      { name: '雑誌', amountYen: 1000, vehicleRelated: false },
    ]);
    expect(d.amountYen).toBe(2200);
    expect(d.excludedEstimated).toBe(true);
  });

  it('関係しない品目が無ければ変えない。分からない品目だけなら金額はそのまま', () => {
    const items = [
      { name: 'レギュラー', amountYen: 5000, vehicleRelated: true },
      { name: '???', amountYen: 300, vehicleRelated: null },
    ];
    expect(splitVehicleItems({ amountYen: 5300 }, items)).toEqual({ amountYen: 5300 });
  });

  it('関係しない品目と分からない品目があれば、分からない品目を知らせる（金額には含める）', () => {
    const d = splitVehicleItems({ amountYen: 1000 }, [
      { name: '洗車', amountYen: 500, vehicleRelated: true },
      { name: 'ジュース', amountYen: 200, vehicleRelated: false },
      { name: 'くじ', amountYen: 300, vehicleRelated: null },
    ]);
    expect(d.amountYen).toBe(800);
    expect(d.uncertainItems).toEqual([{ name: 'くじ', amountYen: 300 }]);
  });

  it('すべて車に関係しなければ、金額を入れない', () => {
    const d = splitVehicleItems({ amountYen: 300 }, [{ name: 'パン', amountYen: 300, vehicleRelated: false }]);
    expect(d.amountYen).toBeUndefined();
    expect(d.receiptTotalYen).toBe(300);
  });

  it('形の違う品目は捨てる', () => {
    const d = sanitizeDraft({ ...base, items: [{ name: '', amountYen: 100 }, { name: 'x', amountYen: 'a' }, 'bad'] }, today);
    expect(d).toEqual(base);
  });
});

describe('品目の行が何行もあるか（端末の読み取り）', () => {
  it('品名と金額の行が2行以上あれば true', () => {
    expect(hasSeveralItemLines(['ローソン', 'お茶 ¥150', 'エンジンオイル ¥3,150', '合計 ¥3,300'])).toBe(true);
  });
  it('品目が1行・合計や給油量の行は数えない', () => {
    expect(hasSeveralItemLines(['ENEOS', 'レギュラー 30.00L', '単価 170円', '合計 ¥5,100'])).toBe(false);
  });
});

describe('1枚のレシートを項目ごとに分ける（2026-12-11）', () => {
  const today = '2026-12-11';

  it('オイル交換と整備が混ざった明細：項目ごとの内訳を作る（内税は品目の金額のまま）', () => {
    const d = sanitizeDraft(
      {
        category: 'oil_change',
        date: '2026-12-10',
        amountYen: 9000,
        odo: 41200,
        filterChanged: true,
        workKind: 'replacement',
        items: [
          { name: 'エンジンオイル 4L', amountYen: 4000, vehicleRelated: true, category: 'oil_change' },
          { name: 'オイル交換工賃', amountYen: 1000, vehicleRelated: true, category: 'oil_change' },
          { name: 'ワイパーゴム', amountYen: 2500, vehicleRelated: true, category: 'maintenance' },
          { name: 'ワイパー交換工賃', amountYen: 500, vehicleRelated: true, category: 'maintenance' },
          { name: 'お茶', amountYen: 1000, vehicleRelated: false, category: null },
        ],
      },
      today,
    );
    expect(d.amountYen).toBe(8000);
    expect(d.splits).toEqual([
      { category: 'oil_change', amountYen: 5000, itemNames: ['エンジンオイル 4L', 'オイル交換工賃'] },
      { category: 'maintenance', amountYen: 3000, itemNames: ['ワイパーゴム', 'ワイパー交換工賃'] },
    ]);
    expect(d.splitEstimated).toBeUndefined();

    const [oil, work] = draftsForSplits(d);
    expect(oil).toEqual({ category: 'oil_change', amountYen: 5000, date: '2026-12-10', odo: 41200, filterChanged: true });
    // 工賃の行は部品に入れない。作業の内容は整備に残す
    expect(work).toEqual({ category: 'maintenance', amountYen: 3000, date: '2026-12-10', odo: 41200, parts: 'ワイパーゴム', workKind: 'replacement' });
  });

  it('外税：割合で分けた見込みにし、合計は支払額と同じにする', () => {
    const d = splitByCategory({ category: 'fuel', amountYen: 5500 }, [
      { name: 'レギュラー', amountYen: 4000, vehicleRelated: true, category: 'fuel' },
      { name: '洗車', amountYen: 1000, vehicleRelated: true, category: 'maintenance' },
    ]);
    expect(d.splits?.map((s) => s.amountYen)).toEqual([4400, 1100]);
    expect(d.splitEstimated).toBe(true);
  });

  it('端数は合計が支払額と同じになるよう配る', () => {
    const d = splitByCategory({ amountYen: 1000 }, [
      { name: 'a', amountYen: 1, vehicleRelated: true, category: 'fuel' },
      { name: 'b', amountYen: 1, vehicleRelated: true, category: 'maintenance' },
      { name: 'c', amountYen: 1, vehicleRelated: true, category: 'other' },
    ]);
    expect(d.splits!.reduce((a, s) => a + s.amountYen, 0)).toBe(1000);
  });

  it('項目の分からない品目は、レシート全体の項目に入れる。給油の値は給油の分だけに残す', () => {
    const d = splitByCategory({ category: 'fuel', amountYen: 5300, fuelLiters: 30, fuelType: 'regular' }, [
      { name: 'レギュラー', amountYen: 5000, vehicleRelated: true, category: null },
      { name: 'ウォッシャー液', amountYen: 300, vehicleRelated: null, category: 'maintenance' },
    ]);
    expect(d.splits?.map((s) => s.category)).toEqual(['fuel', 'maintenance']);
    expect(draftForSplit(d, d.splits![0])).toMatchObject({ fuelLiters: 30, fuelType: 'regular' });
    expect(draftForSplit(d, d.splits![1]).fuelLiters).toBeUndefined();
  });

  it('項目が1つだけ・金額が無い・値引きで0円以下になる項目があれば分けない', () => {
    const one = [
      { name: 'オイル', amountYen: 3000, vehicleRelated: true, category: 'oil_change' as const },
      { name: '工賃', amountYen: 1000, vehicleRelated: true, category: 'oil_change' as const },
    ];
    expect(splitByCategory({ amountYen: 4000 }, one).splits).toBeUndefined();
    expect(splitByCategory({}, [...one, { name: 'ワイパー', amountYen: 1000, vehicleRelated: true, category: 'maintenance' }]).splits).toBeUndefined();
    expect(
      splitByCategory({ amountYen: 3000 }, [
        ...one,
        { name: '値引き', amountYen: -1000, vehicleRelated: true, category: 'maintenance' },
      ]).splits,
    ).toBeUndefined();
    expect(draftsForSplits({ amountYen: 4000 })).toEqual([]);
  });

  it('知らない項目は捨てる（レシート全体の項目に入れる）', () => {
    const d = sanitizeDraft(
      {
        category: 'maintenance',
        date: '2026-12-10',
        amountYen: 3000,
        items: [
          { name: 'ワイパー', amountYen: 2000, vehicleRelated: true, category: 'wiper' },
          { name: 'バッテリー点検', amountYen: 1000, vehicleRelated: true, category: 'maintenance' },
        ],
      },
      today,
    );
    expect(d.splits).toBeUndefined();
  });
});
