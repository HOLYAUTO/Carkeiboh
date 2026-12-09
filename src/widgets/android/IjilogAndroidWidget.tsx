/**
 * Android のホーム画面ウィジェット（react-native-android-widget）。
 * iPhone（src/widgets/ijilog-widget.tsx）と同じ表示（src/lib/widget/content.ts）を、Android の部品で描く。
 * Android はウィジェットを置くときに「出す内容」ごとに別のウィジェットを選ぶ（ANDROID_WIDGETS）。大きさは置いたあとで変えられる。
 */
import type React from 'react';
import { FlexWidget, IconWidget, TextWidget } from 'react-native-android-widget';
import type { WidgetCardView, WidgetMood, WidgetVehicleView } from '../../lib/widget/content';

export type AndroidWidgetContent = 'auto' | 'next' | 'cost' | 'deadlines' | 'notice' | 'quick';

/** app.json の react-native-android-widget の設定の name と同じにする */
export const ANDROID_WIDGETS: Record<string, AndroidWidgetContent> = {
  IjilogAuto: 'auto',
  IjilogNext: 'next',
  IjilogCost: 'cost',
  IjilogDeadlines: 'deadlines',
  IjilogNotice: 'notice',
  IjilogQuick: 'quick',
};

/** アイコンの字（Material Community Icons。app.json の fonts でアプリに入れる） */
const FONT = 'MaterialCommunityIcons';
const GLYPHS: Record<string, number> = {
  alert: 983078,
  'clock-alert': 985429,
  'bell-ring': 983198,
  car: 983307,
  'weather-night': 984468,
  gift: 986692,
  'car-off': 986652,
  'gas-station': 983704,
  speedometer: 984261,
  camera: 983296,
  parking: 984035,
};
const MOOD_ICONS: Record<WidgetMood, string> = {
  alarm: 'alert',
  worried: 'clock-alert',
  nudge: 'bell-ring',
  happy: 'car',
  sleepy: 'weather-night',
  party: 'gift',
  lonely: 'car-off',
};
const ACTION_ICONS: Record<string, string> = { 給油: 'gas-station', 距離: 'speedometer', レシート: 'camera', 駐車: 'parking' };

const WHITE = '#FFFFFF';
const SOFT = '#FFFFFFCC';

function glyph(name: string): string {
  return String.fromCodePoint(GLYPHS[name] ?? GLYPHS.car);
}

function Icon({ name, size }: { name: string; size: number }) {
  return <IconWidget font={FONT} icon={glyph(name)} size={size} style={{ color: WHITE }} />;
}

function Label({ text, size, color = SOFT, bold = false, lines = 1 }: { text: string; size: number; color?: `#${string}`; bold?: boolean; lines?: number }) {
  return <TextWidget text={text} maxLines={lines} truncate="END" style={{ fontSize: size, color, fontWeight: bold ? 'bold' : 'normal' }} />;
}

function open(url: string) {
  return { clickAction: 'OPEN_URI', clickActionData: { uri: url } } as const;
}

/** 背景（表情の色のグラデーション）。押すと url を開く */
function Shell({ url, colors, children }: { url: string; colors: [string, string]; children?: React.ReactNode }) {
  return (
    <FlexWidget
      {...open(url)}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundGradient: { from: colors[0] as `#${string}`, to: colors[1] as `#${string}`, orientation: 'TL_BR' },
        borderRadius: 20,
        padding: 12,
        flexDirection: 'column',
        flexGap: 4,
      }}
    >
      {children}
    </FlexWidget>
  );
}

export interface AndroidWidgetProps {
  view: WidgetVehicleView | null;
  content: AndroidWidgetContent;
  /** 置いている大きさ（dp） */
  width: number;
  height: number;
}

export function IjilogAndroidWidget({ view: v, content, width, height }: AndroidWidgetProps) {
  if (!v) {
    return (
      <FlexWidget
        {...open('ijilog://')}
        style={{ height: 'match_parent', width: 'match_parent', backgroundColor: '#2E9E6A', borderRadius: 20, padding: 12, flexDirection: 'column', justifyContent: 'center' }}
      >
        <Icon name="car" size={24} />
        <Label text="イジログ" size={15} color={WHITE} bold />
        <Label text="アプリを開くと、次にやることをここに出します" size={12} lines={3} />
      </FlexWidget>
    );
  }

  const small = width < 200 || height < 100;
  const large = height >= 250;
  // 時間で替わるのは「おまかせ」の中・大サイズだけ（小さいウィジェットがコロコロ変わらないように）
  const rotating = content === 'auto' && !small;
  const look = rotating ? v.auto : v.look;
  const emptyNotice: WidgetCardView = { headline: '新しいお知らせはありません', detail: '期限が近づくと、ここにお知らせが出ます', focus: v.next.focus, url: v.next.url };
  const card = content === 'cost' ? v.cost : content === 'notice' ? (v.notice ?? emptyNotice) : rotating ? v.auto : v.next;
  const icon = MOOD_ICONS[look.mood];

  const buttons = (iconSize: number, textSize: number) => (
    <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between' }}>
      {v.actions.map((a) => (
        <FlexWidget
          key={a.label}
          {...open(a.url)}
          accessibilityLabel={`${a.label}を記録`}
          style={{ flex: 1, flexDirection: 'column', alignItems: 'center', paddingVertical: 4, borderRadius: 12, backgroundColor: '#FFFFFF26', marginHorizontal: 2 }}
        >
          <Icon name={ACTION_ICONS[a.label] ?? 'car'} size={iconSize} />
          <Label text={a.label} size={textSize} color={WHITE} bold />
        </FlexWidget>
      ))}
    </FlexWidget>
  );

  const list = (count: number, size: number) =>
    v.upcoming.length === 0 ? (
      <Label text="90日以内の期限はありません" size={size} />
    ) : (
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'column', flexGap: 2 }}>
        {v.upcoming.slice(0, count).map((u) => (
          <FlexWidget key={u.label} style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between' }}>
            <TextWidget text={u.label} maxLines={1} truncate="END" style={{ fontSize: size, color: WHITE }} />
            <TextWidget text={u.when} style={{ fontSize: size, color: WHITE, fontWeight: u.alert ? 'bold' : 'normal' }} />
          </FlexWidget>
        ))}
      </FlexWidget>
    );

  if (content === 'quick') {
    return (
      <Shell url={v.next.url} colors={look.colors}>
        {height >= 110 ? <Label text={`${v.name}・ワンタップで記録`} size={12} color={WHITE} bold /> : null}
        {buttons(small ? 18 : 24, small ? 10 : 12)}
      </Shell>
    );
  }

  if (content === 'deadlines') {
    return (
      <Shell url={v.next.url} colors={look.colors}>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: 4 }}>
          <Icon name={icon} size={16} />
          <Label text={small ? 'もうすぐの期限' : `${v.name}・もうすぐの期限`} size={12} color={WHITE} bold />
        </FlexWidget>
        {list(large ? 5 : 3, small ? 12 : 13)}
      </Shell>
    );
  }

  if (small) {
    return (
      <Shell url={card.url} colors={look.colors}>
        <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Icon name={icon} size={20} />
          <Label text={v.name} size={11} />
        </FlexWidget>
        <FlexWidget style={{ flex: 1 }} />
        <Label text={card.focus.caption} size={11} />
        <TextWidget text={card.focus.value} maxLines={1} style={{ fontSize: 26, color: WHITE, fontWeight: '900', adjustsFontSizeToFit: true }} />
        <Label text={card.headline} size={12} color={WHITE} bold lines={2} />
      </Shell>
    );
  }

  return (
    <Shell url={card.url} colors={look.colors}>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', flexGap: 8 }}>
        <Icon name={icon} size={large ? 30 : 26} />
        <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
          <Label text={rotating ? `${v.greeting}・${v.name}` : v.name} size={11} />
          <Label text={card.headline} size={large ? 17 : 15} color={WHITE} bold lines={large ? 2 : 1} />
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
          <TextWidget text={card.focus.value} maxLines={1} style={{ fontSize: large ? 24 : 20, color: WHITE, fontWeight: '900' }} />
          <Label text={card.focus.caption} size={10} />
        </FlexWidget>
      </FlexWidget>
      <Label text={card.detail} size={12} lines={large ? 3 : 1} />
      {large ? list(5, 14) : null}
      <FlexWidget style={{ flex: 1 }} />
      {buttons(large ? 22 : 16, large ? 12 : 10)}
    </Shell>
  );
}
