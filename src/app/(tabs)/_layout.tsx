import { Ionicons } from '@expo/vector-icons';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAnnouncements } from '../../lib/announcements';
import { registerForPush, useAnnouncementNotificationTaps, useFuelVisitNotificationTaps, useShopApplicationNotificationTaps } from '../../lib/push';
import { fonts, MIN_TAP, spacing, themedStyles, useColors } from '../../theme';

/** タブの定義（01 4章：ホーム／維持費／記録する／通知。整備工場は送客のために追加。「記録する」を真ん中に置く） */
const TABS = [
  { name: 'index', title: 'ホーム', icon: 'home', outline: 'home-outline' },
  { name: 'costs', title: '維持費', icon: 'wallet', outline: 'wallet-outline' },
  { name: 'record', title: '記録する', icon: 'add-circle', outline: 'add-circle-outline' },
  { name: 'shops', title: '整備工場', icon: 'construct', outline: 'construct-outline' },
  { name: 'notifications', title: '通知', icon: 'notifications', outline: 'notifications-outline' },
] as const;

export default function TabsLayout() {
  const colors = useColors();
  useAnnouncementNotificationTaps();
  useFuelVisitNotificationTaps();
  useShopApplicationNotificationTaps();
  // 許可済みなら、起動のたびに端末のトークンを登録し直す（機種変更・再インストールに備える）
  useEffect(() => {
    registerForPush(false).catch(() => {});
  }, []);

  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      {TABS.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title }} />
      ))}
    </Tabs>
  );
}

/** 目に入りやすいよう、大きな丸いボタンにして少し浮かせるタブ */
const PRIMARY_TAB = 'record';
const PRIMARY_SIZE = 60;
/**
 * 丸いボタンが区切り線より上に出る高さ。
 * はみ出させると Android では出た部分を押しても反応しないため、バーの高さに含めて上に余白を取り、区切り線をその下に引く。
 * 値は、ラベルの位置が他のタブとそろう高さ（他のタブの区切り線からラベルまで：重ね -1 + 余白 4 + アイコンの下地 30 + 間 3 = 36 を、ボタンの高さから引いた分）
 */
const OVERHANG = PRIMARY_SIZE - 36;

/**
 * タブバー。等幅に並べ、選んでいるタブはアイコンの後ろの下地（角の丸い帯）とアイコンの塗り・太いラベルで示す。
 * 色だけで伝えないよう、ラベルも必ず出す。「通知」には未読のお知らせの数を出す。
 * 「記録する」だけはアクセント色の大きな丸いボタンにして、区切り線から少し上に出す。選んでいるときはラベルの下に線を出す。
 */
function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const unreadCount = useAnnouncements().unread?.length ?? 0;
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom + spacing.xs }]} accessibilityRole="tablist">
      <View style={styles.divider} pointerEvents="none" />
      {state.routes.map((route, index) => {
        const tab = TABS.find((t) => t.name === route.name);
        if (!tab) return null;
        const focused = state.index === index;
        const onPress = () => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        if (tab.name === PRIMARY_TAB) {
          return (
            <Pressable
              key={route.key}
              style={[styles.item, styles.primaryItem]}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={tab.title}
              onPress={onPress}
            >
              {({ pressed }) => (
                <>
                  <View style={[styles.primaryButton, pressed && styles.primaryButtonPressed]}>
                    <Ionicons name="add" size={36} color={colors.onAccent} />
                  </View>
                  <Text style={[styles.label, styles.primaryLabel]}>{tab.title}</Text>
                  <View style={[styles.primaryIndicator, focused && styles.primaryIndicatorActive]} />
                </>
              )}
            </Pressable>
          );
        }
        const badge = tab.name === 'notifications' && unreadCount > 0 ? (unreadCount > 99 ? '99+' : String(unreadCount)) : null;
        return (
          <Pressable
            key={route.key}
            style={styles.item}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={badge ? `${tab.title}、未読のお知らせ${unreadCount}件` : tab.title}
            onPress={onPress}
          >
            <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
              <Ionicons name={focused ? tab.icon : tab.outline} size={24} color={focused ? colors.accentText : colors.textSecondary} />
              {badge && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{badge}</Text>
                </View>
              )}
            </View>
            <Text style={[styles.label, focused && styles.labelActive]}>{tab.title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      backgroundColor: colors.background,
      paddingTop: OVERHANG,
      paddingHorizontal: spacing.xs,
    },
    // バーの区切り線。丸いボタンの分だけ下げて引く
    divider: { position: 'absolute', left: 0, right: 0, top: OVERHANG, height: 1, backgroundColor: colors.border },
    item: {
      flex: 1,
      minHeight: MIN_TAP + 8,
      alignItems: 'center',
      gap: 3,
      paddingTop: 4,
      marginTop: -1,
    },
    // アイコンの後ろの下地。選んでいるときだけ色を付ける（形は常に置いて、選んだときに位置が変わらないようにする）
    iconWrap: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    iconWrapActive: { backgroundColor: colors.accentSoft },
    // 未読の数。アイコンの右上に重ねる
    badge: {
      position: 'absolute',
      top: -2,
      left: 32,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      paddingHorizontal: 4,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
      borderWidth: 2,
      borderColor: colors.background,
    },
    badgeText: { fontFamily: fonts.numMedium, fontSize: 10, lineHeight: 12, color: colors.onAccent },
    label: { fontFamily: fonts.medium, fontSize: 12, color: colors.textSecondary },
    labelActive: { fontFamily: fonts.semibold, color: colors.text },
    // 丸いボタンのタブは、区切り線より上の余白から始める（押せる範囲もバーの中に収まる）
    primaryItem: { marginTop: -OVERHANG, paddingTop: 0, borderTopWidth: 0, gap: 0 },
    primaryButton: {
      width: PRIMARY_SIZE,
      height: PRIMARY_SIZE,
      borderRadius: PRIMARY_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
      borderWidth: 4,
      borderColor: colors.background,
      shadowColor: '#000000',
      shadowOpacity: 0.3,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 3 },
      elevation: 6,
    },
    primaryButtonPressed: { backgroundColor: colors.accentPressed },
    primaryLabel: { fontFamily: fonts.semibold, color: colors.accentText },
    // 選んでいるときだけ色を付ける（形は常に置いて、選んだときに高さが変わらないようにする）
    primaryIndicator: { width: 20, height: 3, borderRadius: 2, marginTop: 2 },
    primaryIndicatorActive: { backgroundColor: colors.accent },
  }),
);
