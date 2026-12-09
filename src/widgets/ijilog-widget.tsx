/**
 * イジログのウィジェット（iPhone のホーム画面・ロック画面）。
 *
 * 下の関数は 'widget' の印により文字列にされ、ウィジェットの中で動く（Expo Widgets）。
 * そのため、関数の中から使えるのは Expo UI の部品と props・environment だけ。
 * ほかのファイルの関数や定数を使わないこと（文字はすべて src/lib/widget/content.ts で作って props で渡す）。
 */
import { Gauge, HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  lineLimit,
  minimumScaleFactor,
  padding,
  privacySensitive,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { SFSymbol } from 'sf-symbols-typescript';
import type { WidgetProps } from '../lib/widget/content';

/** app.json の expo-widgets の設定の name と同じにする */
export const IJILOG_WIDGET_NAME = 'IjilogWidget';

/**
 * ウィジェットの「編集」で選ぶもの。vehicle：表示するクルマ（current＝アプリで選んでいるクルマ）。
 * content：出す内容（auto＝おまかせ。中・大サイズは1時間ごとに替わり、小サイズとロック画面は「次にやること」のまま替えない）
 */
export type IjilogWidgetConfiguration = {
  vehicle?: string;
  content?: 'auto' | 'next' | 'cost' | 'deadlines' | 'notice' | 'quick';
};

function IjilogWidgetLayout(props: WidgetProps, environment: WidgetEnvironment<IjilogWidgetConfiguration>) {
  'widget';
  const conf = environment.configuration || {};
  const chosen = conf.vehicle;
  const id = chosen && chosen !== 'current' && props.v && props.v[chosen] ? chosen : props.d;
  const v = id && props.v ? props.v[id] : null;
  const family = environment.widgetFamily || 'systemSmall';
  const content = conf.content || 'auto';
  const white = '#FFFFFF';
  const soft = '#FFFFFFCC';
  const fill = frame({ maxWidth: 2000, maxHeight: 2000, alignment: 'topLeading' });

  if (!v) {
    if (family === 'accessoryInline') return <Text>イジログを開いてください</Text>;
    return (
      <VStack alignment="leading" spacing={4} modifiers={[fill, widgetURL('ijilog://'), containerBackground('#2E9E6A', 'widget')]}>
        <Image systemName="car.fill" size={22} color={white} />
        <Text modifiers={[font({ weight: 'bold', size: 15 }), foregroundStyle(white)]}>イジログ</Text>
        <Text modifiers={[font({ size: 12 }), foregroundStyle(soft), lineLimit(3)]}>アプリを開くと、次にやることをここに出します</Text>
      </VStack>
    );
  }

  const big = family === 'systemLarge' || family === 'systemExtraLarge';
  // 時間で替わるのは「おまかせ」の中・大サイズだけ（小さいウィジェットやロック画面がコロコロ変わらないように）
  const rotating = content === 'auto' && (family === 'systemMedium' || big);
  const look = rotating ? v.auto : v.look;
  const emptyNotice = { headline: '新しいお知らせはありません', detail: '期限が近づくと、ここにお知らせが出ます', focus: v.next.focus, url: v.next.url };
  const card = content === 'cost' ? v.cost : content === 'notice' ? v.notice || emptyNotice : rotating ? v.auto : v.next;
  const symbol = look.symbol as SFSymbol;
  const background = { type: 'linearGradient' as const, colors: look.colors, startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } };
  const shell = (url: string) => [fill, widgetURL(url), containerBackground(background, 'widget')];

  // ロック画面（色は端末が決める）
  if (family === 'accessoryInline') {
    return <Text modifiers={[widgetURL(card.url)]}>{content === 'cost' ? `今月 ${v.cost.focus.value}` : v.inline}</Text>;
  }
  if (family === 'accessoryCircular') {
    return (
      <Gauge
        value={v.gauge.value}
        modifiers={[gaugeStyle('circular'), widgetURL(v.next.url), containerBackground('clear', 'widget')]}
        currentValueLabel={<Text modifiers={[font({ weight: 'bold', size: 15 }), minimumScaleFactor(0.5)]}>{v.gauge.label}</Text>}
      >
        <Text modifiers={[font({ size: 9 })]}>{v.gauge.caption}</Text>
      </Gauge>
    );
  }
  if (family === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL(card.url), containerBackground('clear', 'widget')]}>
        <HStack spacing={4}>
          <Image systemName={symbol} size={12} />
          <Text modifiers={[font({ weight: 'semibold', size: 13 }), lineLimit(1), privacySensitive(card.focus.sensitive)]}>{card.focus.value}</Text>
        </HStack>
        <Text modifiers={[font({ size: 12 }), lineLimit(2), privacySensitive(card.focus.sensitive)]}>{card.headline}</Text>
      </VStack>
    );
  }

  const label = (text: string, size: number, color: string, lines: number) => (
    <Text modifiers={[font({ size }), foregroundStyle(color), lineLimit(lines)]}>{text}</Text>
  );
  const bigNumber = (size: number) => (
    <Text
      modifiers={[font({ weight: 'heavy', size, design: 'rounded' }), foregroundStyle(white), minimumScaleFactor(0.5), lineLimit(1), privacySensitive(card.focus.sensitive)]}
    >
      {card.focus.value}
    </Text>
  );
  const list = (count: number, size: number) => (
    <VStack alignment="leading" spacing={3}>
      {v.upcoming.length === 0
        ? label('90日以内の期限はありません', size, soft, 1)
        : v.upcoming.slice(0, count).map((u) => (
            <HStack key={u.label} spacing={6}>
              <Text modifiers={[font({ size }), foregroundStyle(white), lineLimit(1)]}>{u.label}</Text>
              <Spacer />
              <Text modifiers={[font({ weight: u.alert ? 'bold' : 'regular', size }), foregroundStyle(white)]}>{u.when}</Text>
            </HStack>
          ))}
    </VStack>
  );
  const buttons = (iconSize: number, textSize: number, vertical: number) => (
    <HStack spacing={6}>
      {v.actions.map((a) => (
        <Link key={a.label} destination={a.url}>
          <VStack spacing={2} modifiers={[frame({ maxWidth: 2000 }), padding({ vertical })]}>
            <Image systemName={a.symbol as SFSymbol} size={iconSize} color={white} />
            <Text modifiers={[font({ size: textSize, weight: 'semibold' }), foregroundStyle(white), lineLimit(1)]}>{a.label}</Text>
          </VStack>
        </Link>
      ))}
    </HStack>
  );
  const header = (
    <HStack spacing={8}>
      <Image systemName={symbol} size={big ? 30 : 26} color={white} />
      <VStack alignment="leading" spacing={1}>
        {label(rotating ? `${v.greeting}・${v.name}` : v.name, 11, soft, 1)}
        <Text modifiers={[font({ weight: 'bold', size: big ? 17 : 15 }), foregroundStyle(white), lineLimit(big ? 2 : 1), minimumScaleFactor(0.7)]}>
          {card.headline}
        </Text>
      </VStack>
      <Spacer />
      <VStack alignment="trailing" spacing={0}>
        {bigNumber(big ? 24 : 20)}
        {label(card.focus.caption, 10, soft, 1)}
      </VStack>
    </HStack>
  );

  // 小サイズ：押すとその画面を開く（ボタンは1つだけ置ける）
  if (family === 'systemSmall') {
    if (content === 'quick') {
      const fuel = v.actions[0];
      return (
        <VStack alignment="leading" spacing={4} modifiers={shell(fuel.url)}>
          {label(v.name, 11, soft, 1)}
          <Spacer />
          <Image systemName={fuel.symbol as SFSymbol} size={34} color={white} />
          <Text modifiers={[font({ weight: 'bold', size: 16 }), foregroundStyle(white)]}>給油を記録</Text>
          {label('タップで入力画面を開きます', 11, soft, 2)}
        </VStack>
      );
    }
    if (content === 'deadlines') {
      return (
        <VStack alignment="leading" spacing={6} modifiers={shell(v.next.url)}>
          <HStack spacing={4}>
            <Image systemName={symbol} size={16} color={white} />
            {label('もうすぐの期限', 12, white, 1)}
          </HStack>
          {list(3, 12)}
          <Spacer />
        </VStack>
      );
    }
    return (
      <VStack alignment="leading" spacing={2} modifiers={shell(card.url)}>
        <HStack spacing={4}>
          <Image systemName={symbol} size={20} color={white} />
          <Spacer />
          {label(v.name, 11, soft, 1)}
        </HStack>
        <Spacer />
        {label(card.focus.caption, 11, soft, 1)}
        {bigNumber(26)}
        <Text modifiers={[font({ weight: 'semibold', size: 12 }), foregroundStyle(white), lineLimit(2)]}>{card.headline}</Text>
      </VStack>
    );
  }

  // 中サイズ
  if (family === 'systemMedium') {
    if (content === 'quick') {
      return (
        <VStack alignment="leading" spacing={6} modifiers={shell(v.next.url)}>
          <HStack spacing={6}>
            <Image systemName={symbol} size={18} color={white} />
            {label(`${v.name}・ワンタップで記録`, 12, white, 1)}
          </HStack>
          <Spacer />
          {buttons(26, 12, 8)}
        </VStack>
      );
    }
    if (content === 'deadlines') {
      return (
        <VStack alignment="leading" spacing={6} modifiers={shell(v.next.url)}>
          <HStack spacing={6}>
            <Image systemName={symbol} size={18} color={white} />
            {label(`${v.name}・もうすぐの期限`, 12, white, 1)}
          </HStack>
          {list(3, 13)}
          <Spacer />
        </VStack>
      );
    }
    return (
      <VStack alignment="leading" spacing={6} modifiers={shell(card.url)}>
        {header}
        {label(card.detail, 12, soft, 1)}
        <Spacer />
        {buttons(16, 10, 5)}
      </VStack>
    );
  }

  // 大サイズ（iPad の特大も同じ）：一言＋この先の予定＋ワンタップ入力
  return (
    <VStack alignment="leading" spacing={8} modifiers={shell(card.url)}>
      {header}
      {content === 'deadlines' ? null : label(card.detail, 13, soft, 3)}
      {content === 'quick' ? null : list(5, 14)}
      <Spacer />
      {buttons(content === 'quick' ? 30 : 18, content === 'quick' ? 13 : 11, content === 'quick' ? 14 : 6)}
    </VStack>
  );
}

export const ijilogWidget = createWidget<WidgetProps, IjilogWidgetConfiguration>(IJILOG_WIDGET_NAME, IjilogWidgetLayout, { v: {}, d: null });
