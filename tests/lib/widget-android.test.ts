import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';

// 本物は Android の部品を読み込むので、描く部品と木を作る関数だけを使う
vi.mock('react-native-android-widget', async () => ({
  FlexWidget: (await import('react-native-android-widget/src/widgets/FlexWidget')).FlexWidget,
  TextWidget: (await import('react-native-android-widget/src/widgets/TextWidget')).TextWidget,
  IconWidget: (await import('react-native-android-widget/src/widgets/IconWidget')).IconWidget,
}));

const { buildWidgetTree } = await import('react-native-android-widget/src/api/build-widget-tree');
const { IjilogAndroidWidget, ANDROID_WIDGETS } = await import('../../src/widgets/android/IjilogAndroidWidget');
const { vehicleView } = await import('../../src/lib/widget/content');

const snapshot = {
  id: 'v1',
  name: 'ノート',
  unit: 'km' as const,
  asOf: '2026-12-09',
  shared: false,
  upcoming: [{ kind: 'shaken' as const, label: '車検満了', dueOn: '2026-12-21', estimated: false, deadlineKind: 'shaken' as const }],
  oil: null,
  month: { key: '2026-12', totalYen: 12_340, count: 3 },
  notifications: [],
  lastOdoOn: '2026-12-08',
  deliveredOn: null,
};

function texts(tree: unknown): string[] {
  const out: string[] = [];
  const walk = (n: { type: string; props: { text?: string }; children?: unknown[] }) => {
    if (n.type === 'TextWidget' && n.props.text) out.push(n.props.text);
    (n.children ?? []).forEach((c) => walk(c as never));
  };
  walk(tree as never);
  return out;
}

function draw(content: string, width: number, height: number, at = '2026-12-09T05:00') {
  const view = vehicleView(snapshot, new Date(`${at}+09:00`));
  return texts(buildWidgetTree(createElement(IjilogAndroidWidget, { view, content: content as never, width, height })));
}

describe('Android のウィジェット', () => {
  const sizes: [number, number][] = [[110, 110], [250, 110], [320, 320], [250, 50]];
  it.each(Object.entries(ANDROID_WIDGETS).flatMap(([name, content]) => sizes.map(([w, h]) => [name, content, w, h] as const)))('%s（%s）%d×%d', (_n, content, w, h) => {
    expect(draw(content, w, h).length).toBeGreaterThan(0);
  });

  it('クルマが無ければ、アプリを開くよう案内する', () => {
    expect(texts(buildWidgetTree(createElement(IjilogAndroidWidget, { view: null, content: 'auto', width: 110, height: 110 })))).toContain('イジログ');
  });

  it('おまかせは、小さいと時間で替わらず、中サイズは替わる', () => {
    expect(draw('auto', 110, 110, '2026-12-09T05:00')).toEqual(draw('auto', 110, 110, '2026-12-09T06:00'));
    expect(draw('auto', 250, 110, '2026-12-09T05:00')).not.toEqual(draw('auto', 250, 110, '2026-12-09T06:00'));
  });

  it('ワンタップ入力は4つのボタン', () => {
    expect(draw('quick', 250, 50)).toEqual(expect.arrayContaining(['給油', '距離', 'レシート', '駐車']));
  });
});
