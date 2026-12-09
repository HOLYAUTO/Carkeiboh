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

export type IjilogWidgetConfiguration = { vehicle?: string };

function IjilogWidgetLayout(props: WidgetProps, environment: WidgetEnvironment<IjilogWidgetConfiguration>) {
  'widget';
  const chosen = environment.configuration && environment.configuration.vehicle;
  const id = chosen && chosen !== 'current' && props.v && props.v[chosen] ? chosen : props.d;
  const v = id && props.v ? props.v[id] : null;
  const family = environment.widgetFamily || 'systemSmall';
  const white = '#FFFFFF';
  const soft = '#FFFFFFCC';

  if (!v) {
    if (family === 'accessoryInline') return <Text>イジログを開いてください</Text>;
    return (
      <VStack alignment="leading" spacing={4} modifiers={[widgetURL('ijilog://'), containerBackground('#2E9E6A', 'widget')]}>
        <Image systemName="car.fill" size={22} color={white} />
        <Text modifiers={[font({ weight: 'bold', size: 15 }), foregroundStyle(white)]}>イジログ</Text>
        <Text modifiers={[font({ size: 12 }), foregroundStyle(soft), lineLimit(3)]}>アプリを開くと、次にやることをここに出します</Text>
      </VStack>
    );
  }

  const symbol = v.symbol as SFSymbol;
  const background = { type: 'linearGradient' as const, colors: v.colors, startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } };

  // ロック画面（色は端末が決める）
  if (family === 'accessoryInline') {
    return <Text modifiers={[widgetURL(v.url)]}>{v.inline}</Text>;
  }
  if (family === 'accessoryCircular') {
    return (
      <Gauge
        value={v.gauge.value}
        modifiers={[gaugeStyle('circular'), widgetURL(v.url), containerBackground('clear', 'widget')]}
        currentValueLabel={<Text modifiers={[font({ weight: 'bold', size: 15 }), minimumScaleFactor(0.5)]}>{v.gauge.label}</Text>}
      >
        <Text modifiers={[font({ size: 9 })]}>{v.gauge.caption}</Text>
      </Gauge>
    );
  }
  if (family === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL(v.url), containerBackground('clear', 'widget')]}>
        <HStack spacing={4}>
          <Image systemName={symbol} size={12} />
          <Text modifiers={[font({ weight: 'semibold', size: 13 }), lineLimit(1)]}>{v.focus.sensitive ? v.inline : v.focus.value}</Text>
        </HStack>
        <Text modifiers={[font({ size: 12 }), lineLimit(2)]}>{v.headline}</Text>
      </VStack>
    );
  }

  const fill = frame({ maxWidth: 2000, maxHeight: 2000, alignment: 'topLeading' });

  // 小サイズ：表情・一言・大きな数字。押すといまやることの画面を開く
  if (family === 'systemSmall') {
    return (
      <VStack alignment="leading" spacing={2} modifiers={[fill, widgetURL(v.url), containerBackground(background, 'widget')]}>
        <HStack spacing={4}>
          <Image systemName={symbol} size={20} color={white} />
          <Spacer />
          <Text modifiers={[font({ size: 11 }), foregroundStyle(soft), lineLimit(1)]}>{v.name}</Text>
        </HStack>
        <Spacer />
        <Text modifiers={[font({ size: 11 }), foregroundStyle(soft), lineLimit(1)]}>{v.focus.caption}</Text>
        <Text
          modifiers={[
            font({ weight: 'heavy', size: 26, design: 'rounded' }),
            foregroundStyle(white),
            minimumScaleFactor(0.5),
            lineLimit(1),
            privacySensitive(v.focus.sensitive),
          ]}
        >
          {v.focus.value}
        </Text>
        <Text modifiers={[font({ weight: 'semibold', size: 12 }), foregroundStyle(white), lineLimit(2)]}>{v.headline}</Text>
      </VStack>
    );
  }

  // 中・大サイズ：一言＋この先の予定＋ワンタップ入力
  return (
    <VStack alignment="leading" spacing={6} modifiers={[fill, widgetURL(v.url), containerBackground(background, 'widget')]}>
      <HStack spacing={8}>
        <Image systemName={symbol} size={26} color={white} />
        <VStack alignment="leading" spacing={1}>
          <Text modifiers={[font({ size: 11 }), foregroundStyle(soft), lineLimit(1)]}>{`${v.greeting}・${v.name}`}</Text>
          <Text modifiers={[font({ weight: 'bold', size: 15 }), foregroundStyle(white), lineLimit(1), minimumScaleFactor(0.7)]}>{v.headline}</Text>
        </VStack>
        <Spacer />
        <VStack alignment="trailing" spacing={0}>
          <Text
            modifiers={[font({ weight: 'heavy', size: 20, design: 'rounded' }), foregroundStyle(white), lineLimit(1), minimumScaleFactor(0.5), privacySensitive(v.focus.sensitive)]}
          >
            {v.focus.value}
          </Text>
          <Text modifiers={[font({ size: 10 }), foregroundStyle(soft), lineLimit(1)]}>{v.focus.caption}</Text>
        </VStack>
      </HStack>
      <Text modifiers={[font({ size: 12 }), foregroundStyle(soft), lineLimit(family === 'systemMedium' ? 1 : 3)]}>{v.detail}</Text>
      {family === 'systemMedium' ? null : (
        <VStack alignment="leading" spacing={3}>
          {v.upcoming.map((u) => (
            <HStack key={u.label} spacing={6}>
              <Text modifiers={[font({ size: 13 }), foregroundStyle(white), lineLimit(1)]}>{u.label}</Text>
              <Spacer />
              <Text modifiers={[font({ weight: u.alert ? 'bold' : 'regular', size: 13 }), foregroundStyle(white)]}>{u.when}</Text>
            </HStack>
          ))}
        </VStack>
      )}
      <Spacer />
      <HStack spacing={6}>
        {v.actions.map((a) => (
          <Link key={a.label} destination={a.url}>
            <VStack spacing={2} modifiers={[frame({ maxWidth: 2000 }), padding({ vertical: 5 })]}>
              <Image systemName={a.symbol as SFSymbol} size={16} color={white} />
              <Text modifiers={[font({ size: 10, weight: 'semibold' }), foregroundStyle(white), lineLimit(1)]}>{a.label}</Text>
            </VStack>
          </Link>
        ))}
      </HStack>
    </VStack>
  );
}

export const ijilogWidget = createWidget<WidgetProps, IjilogWidgetConfiguration>(IJILOG_WIDGET_NAME, IjilogWidgetLayout, { v: {}, d: null });
