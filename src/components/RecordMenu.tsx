import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { kindLabel } from '../lib/record-kinds';
import { PRIMARY_KINDS, RECORD_GROUPS, type RecordMenuEntry, type RecordMenuGroup } from '../lib/record-menu';
import { cardShadow, fonts, MIN_TAP, radius, spacing, useColors } from '../theme';
import { Card, Divider, ListRow } from './ui';

type IconName = keyof typeof Ionicons.glyphMap;

function openEntry(entry: RecordMenuEntry) {
  if ('kind' in entry) router.push({ pathname: '/records/new', params: { kind: entry.kind } });
  else router.push(entry.href);
}

/** オイル交換・給油の大きなボタン（よく使う2つ） */
export function PrimaryRecordButtons() {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      {PRIMARY_KINDS.map(({ kind, icon, detail }) => (
        <Pressable
          key={kind}
          accessibilityRole="button"
          accessibilityLabel={`${kindLabel(kind)}を記録する。${detail}`}
          onPress={() => openEntry({ kind })}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 128,
            borderRadius: radius.card,
            backgroundColor: colors.card,
            ...cardShadow,
            padding: spacing.md,
            gap: spacing.sm,
            justifyContent: 'center',
            alignItems: 'center',
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={icon as IconName} size={28} color={colors.accentText} />
          </View>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.text }}>{kindLabel(kind)}</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, textAlign: 'center' }}>{detail}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** そのほかの維持費は、レシート・明細を撮るだけで記録する（項目は読み取って分ける） */
export function PhotoRecordCard() {
  const colors = useColors();
  return (
    <Card style={{ gap: spacing.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="写真で記録する。レシートや整備明細を撮ると、項目を読み取って分けます"
        onPress={() => router.push({ pathname: '/records/receipts', params: { camera: '1' } })}
        style={({ pressed }) => ({
          minHeight: MIN_TAP + 16,
          borderRadius: radius.control,
          backgroundColor: colors.accent,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Ionicons name="camera" size={22} color={colors.onAccent} />
        <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.onAccent }}>写真で記録する</Text>
      </Pressable>
      {/* 説明文の代わりに、撮れるものをアイコンで示す */}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.lg }}>
        {(
          [
            ['receipt-outline', 'レシート'],
            ['construct-outline', '整備明細'],
            ['car-outline', '駐車場'],
          ] as const
        ).map(([icon, label]) => (
          <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons name={icon} size={14} color={colors.textSecondary} />
            <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textSecondary }}>{label}</Text>
          </View>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/records/receipts', params: { album: '1' } })}
        style={({ pressed }) => ({ minHeight: MIN_TAP, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, opacity: pressed ? 0.6 : 1 })}
      >
        <Ionicons name="images-outline" size={18} color={colors.accentText} />
        <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.accentText }}>アルバムから選ぶ（複数可）</Text>
      </Pressable>
    </Card>
  );
}

/** 手で入力する項目。似たものをグループにまとめ、押すと中の項目を開く（1つだけのグループはすぐ入力画面へ） */
export function ManualRecordGroups() {
  const colors = useColors();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = RECORD_GROUPS.find((g) => g.id === openId) ?? null;

  const onGroup = (group: RecordMenuGroup) => {
    if (group.entries.length === 1) {
      openEntry(group.entries[0]);
      return;
    }
    setOpenId((id) => (id === group.id ? null : group.id));
  };

  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {RECORD_GROUPS.map((group) => {
          const selected = group.id === openId;
          const single = group.entries.length === 1;
          return (
            <Pressable
              key={group.id}
              accessibilityRole="button"
              accessibilityLabel={single ? `${group.title}を記録する` : group.title}
              accessibilityState={single ? undefined : { expanded: selected }}
              onPress={() => onGroup(group)}
              style={({ pressed }) => ({
                // 2列。gap の分を引いて半分にする
                width: '48.5%',
                minHeight: 64,
                borderRadius: radius.card,
                backgroundColor: selected ? colors.accentSoft : colors.card,
                ...cardShadow,
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.sm,
                paddingHorizontal: spacing.md,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Ionicons name={group.icon as IconName} size={22} color={colors.accentText} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.text }}>{group.title}</Text>
              {!single && <Ionicons name={selected ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />}
            </Pressable>
          );
        })}
      </View>
      {open && (
        <Card style={{ paddingVertical: 4 }}>
          {open.entries.map((entry, i) => (
            <View key={'kind' in entry ? entry.kind : entry.href}>
              {i > 0 && <Divider />}
              <ListRow title={'kind' in entry ? kindLabel(entry.kind) : entry.title} detail={entry.detail} onPress={() => openEntry(entry)} />
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}
