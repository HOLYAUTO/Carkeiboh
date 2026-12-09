import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  buildWidgetTimeline,
  slotAt,
  slotBoundaries,
  vehicleView,
  WIDGET_TIMELINE_DAYS,
  withoutNulls,
  type WidgetVehicleSnapshot,
} from '../../src/lib/widget/content';

/** 日本時間の日時 */
function jst(iso: string): Date {
  return new Date(`${iso}+09:00`);
}

/** 「おまかせ」の中・大サイズに出すカード（時間で替わる）と、共通の項目 */
function auto(s: WidgetVehicleSnapshot, at: Date) {
  const v = vehicleView(s, at);
  return { ...v, ...v.auto };
}

const base: WidgetVehicleSnapshot = {
  id: 'v1',
  name: 'ノート',
  unit: 'km',
  asOf: '2026-12-09',
  shared: false,
  upcoming: [
    { kind: 'shaken', label: '車検満了', dueOn: '2026-12-21', estimated: false, deadlineKind: 'shaken' },
    { kind: 'oil', label: 'オイル交換の目安', dueOn: '2027-01-20', estimated: true },
  ],
  oil: { remainingKm: 1200, kmPerDay: 30 },
  month: { key: '2026-12', totalYen: 12_340, count: 3 },
  notifications: [{ title: 'ノート：車検満了まであと14日', body: '車検満了日は 12/21 です。', sentOn: '2026-12-07' }],
  lastOdoOn: '2026-12-01',
  deliveredOn: '2020-05-01',
};

describe('時間帯', () => {
  it.each([
    ['2026-12-09T04:59', 'night'],
    ['2026-12-09T05:00', 'morning'],
    ['2026-12-09T10:00', 'day'],
    ['2026-12-09T17:00', 'evening'],
    ['2026-12-09T21:00', 'night'],
  ])('%s は %s', (at, slot) => {
    expect(slotAt(jst(at))).toBe(slot);
  });

  it('最初の3日は1時間ごと、その先は時間帯ごとに切り替える', () => {
    const now = jst('2026-12-09T12:34');
    const times = slotBoundaries(now);
    expect(times[0]).toEqual(now);
    expect(times[1]).toEqual(jst('2026-12-09T13:00'));
    expect(times[2]).toEqual(jst('2026-12-09T14:00'));
    expect(times).toContainEqual(jst('2026-12-12T12:00'));
    expect(times).not.toContainEqual(jst('2026-12-12T13:00'));
    expect(times).toContainEqual(jst('2026-12-14T17:00'));
    expect(times).not.toContainEqual(jst('2026-12-14T18:00'));
    expect(times.at(-1)!.getTime()).toBeLessThanOrEqual(now.getTime() + WIDGET_TIMELINE_DAYS * 86_400_000);
    for (let i = 1; i < times.length; i++) expect(times[i].getTime()).toBeGreaterThan(times[i - 1].getTime());
  });
});

describe('時間帯で出す内容が変わる', () => {
  it('朝は次にやることと、あと何日', () => {
    const v = auto(base, jst('2026-12-09T05:00'));
    expect(v.greeting).toBe('おはようございます');
    expect(v.headline).toBe('車検満了まであと12日');
    expect(v.focus.value).toBe('あと12日');
    expect(v.detail).toBe('オイル交換まで推定であと1,200km');
    expect(v.url).toBe('ijilog://settings/deadlines?vehicle=v1');
  });

  it('昼は今月の維持費（金額はロック中に隠す）', () => {
    const v = auto(base, jst('2026-12-09T10:00'));
    expect(v.headline).toBe('今月の維持費は¥12,340');
    expect(v.focus).toEqual({ value: '¥12,340', caption: '今月の維持費', sensitive: true });
    expect(v.url).toBe('ijilog://costs?vehicle=v1');
  });

  it('月が変わると、今月の維持費は 0 から', () => {
    const v = auto({ ...base, upcoming: [], asOf: '2026-12-30' }, jst('2027-01-02T10:00'));
    expect(v.headline).toBe('今月の支出はまだありません');
    expect(v.focus.value).toBe('¥0');
  });

  it('夕方は届いたお知らせ（車名は省く）', () => {
    const v = auto(base, jst('2026-12-09T17:00'));
    expect(v.headline).toBe('車検満了まであと14日');
    expect(v.detail).toBe('車検満了日は 12/21 です。');
    expect(v.url).toBe('ijilog://notifications?vehicle=v1');
  });

  it('お知らせが無く、距離の記録が古いと、記録をお願いする', () => {
    const v = auto({ ...base, notifications: [], asOf: '2026-12-18' }, jst('2026-12-20T17:00'));
    expect(v.headline).toBe('距離の記録から19日たちました');
    expect(v.url).toBe('ijilog://records/new?kind=odometer&vehicle=v1');
  });

  it('1時間ごとにカードが替わる（出せないカードは飛ばす）', () => {
    const at = (h: string) => auto(base, jst(`2026-12-09T${h}:00`)).headline;
    expect([at('05'), at('06'), at('07'), at('08')]).toEqual(['車検満了まであと12日', '今月の維持費は¥12,340', '車検満了まであと14日', '車検満了まであと12日']);
    expect([at('17'), at('18'), at('19')]).toEqual(['車検満了まであと14日', '車検満了まであと12日', '今月の維持費は¥12,340']);
  });

  it('小サイズ・ロック画面用の表示は、時間で替わらない', () => {
    const at = (h: string) => vehicleView(base, jst(`2026-12-09T${h}:00`));
    for (const h of ['05', '06', '07', '12', '18', '22']) {
      expect(at(h).next.headline).toBe('車検満了まであと12日');
      expect(at(h).look.mood).toBe('nudge');
    }
    expect(vehicleView({ ...base, upcoming: [] }, jst('2026-12-09T22:00')).look.mood).toBe('happy');
    expect(vehicleView({ ...base, upcoming: [] }, jst('2026-12-09T22:00')).auto.mood).toBe('sleepy');
  });

  it('内容を選んだときのカード（維持費・お知らせ）', () => {
    const v = vehicleView(base, jst('2026-12-09T05:00'));
    expect(v.cost.headline).toBe('今月の維持費は¥12,340');
    expect(v.notice?.headline).toBe('車検満了まであと14日');
    expect(vehicleView({ ...base, notifications: [] }, jst('2026-12-09T05:00')).notice).toBeNull();
  });

  it('夜は明日の予定', () => {
    const v = auto({ ...base, asOf: '2026-12-18' }, jst('2026-12-20T22:00'));
    expect(v.headline).toBe('明日は車検満了の日です');
  });
});

describe('期限の近さで表情が変わる', () => {
  const far: WidgetVehicleSnapshot = { ...base, upcoming: [{ kind: 'shaken', label: '車検満了', dueOn: '2027-03-01', estimated: false, deadlineKind: 'shaken' }], lastOdoOn: '2026-12-08' };

  it.each([
    ['2026-12-09T07:00', 'happy'],
    ['2026-12-09T22:00', 'sleepy'],
    ['2027-01-30T07:00', 'nudge'],
    ['2027-02-25T07:00', 'worried'],
    ['2027-03-02T07:00', 'alarm'],
  ])('%s は %s', (at, mood) => {
    expect(auto({ ...far, asOf: jst(at).toISOString().slice(0, 10) }, jst(at)).mood).toBe(mood);
  });

  it('期限を過ぎると、日によって言い回しを変えて強く知らせる', () => {
    const a = auto({ ...far, asOf: '2027-03-02' }, jst('2027-03-02T07:00'));
    const b = auto({ ...far, asOf: '2027-03-03' }, jst('2027-03-03T07:00'));
    expect(a.headline).toBe('車検満了を1日過ぎています');
    expect(a.colors[0]).toBe('#D93A2B');
    expect(a.detail).not.toBe(b.detail);
  });

  it('納車の記念日はお祝い', () => {
    const v = auto({ ...far, asOf: '2027-05-01' }, jst('2027-05-01T07:00'));
    expect(v.mood).toBe('party');
    expect(v.headline).toBe('納車7周年です');
  });

  it('7日以上アプリを開かないと「しばらく会えていません」', () => {
    const v = auto(far, jst('2026-12-16T07:00'));
    expect(v.mood).toBe('lonely');
  });

  it('家族から共有されたクルマは、期限の登録の画面を開かない', () => {
    const v = auto({ ...base, shared: true }, jst('2026-12-09T05:00'));
    expect(v.url).toBe('ijilog://?vehicle=v1');
  });
});

describe('ロック画面', () => {
  it('丸いメーターは期限までの残り（30日で満タン）', () => {
    const v = auto(base, jst('2026-12-09T07:00'));
    expect(v.gauge).toEqual({ value: 12 / 30, label: '12', caption: '車検' });
    expect(v.inline).toBe('車検 あと12日');
  });

  it('予定が無ければ OK', () => {
    const v = auto({ ...base, upcoming: [] }, jst('2026-12-09T07:00'));
    expect(v.gauge.label).toBe('OK');
  });
});

describe('ウィジェットに渡す材料に null を入れない（iPhone で落ちるため）', () => {
  const hasNull = (x: unknown): boolean =>
    x === null || (Array.isArray(x) ? x.some(hasNull) : typeof x === 'object' && x != null && Object.values(x).some(hasNull));

  it('お知らせ・オイルの予測・選んでいるクルマが無くても null を含まない', () => {
    const entries = buildWidgetTimeline([{ ...base, notifications: [], oil: null, lastOdoOn: null, deliveredOn: null }], null, jst('2026-12-09T12:00'));
    for (const e of entries) expect(hasNull(e.props)).toBe(false);
    expect(entries[0].props.v.v1.notice).toBeUndefined();
  });

  it('withoutNulls は入れ子の null も取り除く', () => {
    expect(withoutNulls({ a: null, b: { c: null, d: 1 }, e: [null, { f: null }] })).toEqual({ b: { d: 1 }, e: [{}] });
  });
});

describe('7日ぶんの表示', () => {
  it('全部のクルマを入れ、アプリで選んでいるクルマを既定にする', () => {
    const entries = buildWidgetTimeline([base, { ...base, id: 'v2', name: 'N-BOX' }], 'v2', jst('2026-12-09T12:00'));
    expect(Object.keys(entries[0].props.v)).toEqual(['v1', 'v2']);
    expect(entries[0].props.d).toBe('v2');
    expect(entries.at(-1)!.props.v.v1.auto.mood).toBe('lonely');
  });

  it('選んでいるクルマが無ければ、最初の1台', () => {
    expect(buildWidgetTimeline([base], 'gone', jst('2026-12-09T12:00'))[0].props.d).toBe('v1');
    expect(buildWidgetTimeline([], null, jst('2026-12-09T12:00'))[0].props).toEqual({ v: {} });
  });
});

describe('ウィジェットの見た目の関数', () => {
  // 'widget' の印の関数は文字列にされてウィジェットの中で動くので、ほかのファイルの関数を使っていないか、
  // すべての大きさで落ちずに描けるかを、Expo の Babel の変換を通して確かめる
  const require = createRequire(import.meta.url);
  const babel = require('@babel/core') as {
    transformSync: (code: string, options: Record<string, unknown>) => { code?: string | null } | null;
  };
  const file = new URL('../../src/widgets/ijilog-widget.tsx', import.meta.url).pathname;
  const out = babel.transformSync(readFileSync(file, 'utf8'), {
    filename: file,
    presets: ['babel-preset-expo'],
    caller: { name: 'metro', platform: 'ios', bundler: 'metro' },
  })!.code!;
  const literal = /IjilogWidgetLayout=`((?:\\[\s\S]|[^`\\])*)`/.exec(out)?.[1];

  it('文字列に変換される', () => {
    expect(literal).toBeTruthy();
  });

  const names = ['Gauge', 'HStack', 'Image', 'Link', 'Spacer', 'Text', 'VStack'];
  const modifiers = ['containerBackground', 'font', 'foregroundStyle', 'frame', 'gaugeStyle', 'lineLimit', 'minimumScaleFactor', 'padding', 'privacySensitive', 'widgetURL'];
  const render = (props: unknown, family: string, content = 'auto') => {
    // eslint-disable-next-line no-eval
    const src = eval('`' + literal + '`') as string;
    const el = (type: string) => (p: Record<string, unknown>) => ({ type, p });
    const mod = (type: string) => (...args: unknown[]) => ({ type, args });
    const scope: Record<string, unknown> = { _jsx: (t: unknown, p: unknown) => ({ t, p }), _jsxs: (t: unknown, p: unknown) => ({ t, p }) };
    for (const n of names) scope[n] = el(n);
    for (const m of modifiers) scope[m] = mod(m);
    const fn = new Function(...Object.keys(scope), `return (${src});`)(...Object.values(scope));
    return JSON.stringify(fn(props, { widgetFamily: family, configuration: { vehicle: 'current', content } }));
  };

  const families = ['systemSmall', 'systemMedium', 'systemLarge', 'systemExtraLarge', 'accessoryCircular', 'accessoryRectangular', 'accessoryInline'];
  const contents = ['auto', 'next', 'cost', 'deadlines', 'notice', 'quick'];
  it.each(families.flatMap((f) => contents.map((c) => [f, c])))('%s・%s', (family, content) => {
    const [entry] = buildWidgetTimeline([base], 'v1', jst('2026-12-09T05:00'));
    expect(render(entry.props, family, content).length).toBeGreaterThan(20);
    expect(render({ v: {} }, family, content)).toContain('イジログ');
  });

  it('小サイズは「おまかせ」でも時間で替わらず、中サイズは替わる', () => {
    const entries = buildWidgetTimeline([base], 'v1', jst('2026-12-09T05:00'));
    const at6 = entries.find((e) => e.date.getTime() === jst('2026-12-09T06:00').getTime())!;
    expect(render(entries[0].props, 'systemSmall')).toBe(render(at6.props, 'systemSmall'));
    expect(render(entries[0].props, 'systemMedium')).not.toBe(render(at6.props, 'systemMedium'));
  });
});
