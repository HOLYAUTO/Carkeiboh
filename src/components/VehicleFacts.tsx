import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { diffDays, formatDaysLeft } from '@domain/dates.ts';
import { formatKmPerLiter, fuelEconomySegments } from '@domain/fuel.ts';
import { toMeterReplacements } from '@shared/db-mapping.ts';
import { AppText, Card, Num, statusColors } from './ui';
import { fuelFills, type VehicleBundle } from '../lib/data';
import { fullDate } from '../lib/format';
import { statusOfDays } from '../lib/status';
import { spacing, useColors } from '../theme';

/**
 * ホームの車の画像のすぐ下に出す「車検日」と「今回の燃費」。
 * 車検日は登録済みの車検の満了日、燃費は最後の満タン区間（満タン法）。どちらも無ければ、何をすれば出るかを書く。
 */
export function VehicleFacts({ data, owner }: { data: VehicleBundle; owner: boolean }) {
  const colors = useColors();
  const { deadlines, expenses, meterReplacements, today } = data;
  const shakenOn = deadlines.find((d) => d.kind === 'shaken' && d.status === 'active')?.due_on ?? null;
  const economy = useMemo(() => {
    const segments = fuelEconomySegments(fuelFills(expenses), toMeterReplacements(meterReplacements));
    return { latest: segments.at(-1) ?? null, previous: segments.at(-2) ?? null };
  }, [expenses, meterReplacements]);

  const daysLeft = shakenOn ? diffDays(today, shakenOn) : null;
  const shakenColor = daysLeft != null ? statusColors(colors, statusOfDays(daysLeft)).fg : undefined;
  const fuelDiff = economy.latest && economy.previous ? economy.latest.kmPerLiter - economy.previous.kmPerLiter : null;
  const fuelColor = fuelDiff == null || fuelDiff === 0 ? colors.textSecondary : fuelDiff > 0 ? colors.good : colors.caution;
  const shakenPress = owner ? () => router.push('/settings/deadlines') : undefined;

  return (
    <Card style={{ flexDirection: 'row', paddingVertical: spacing.md }}>
      <Pressable
        accessibilityRole={shakenPress ? 'button' : undefined}
        accessibilityLabel={
          shakenOn ? `車検日 ${fullDate(shakenOn)}、${formatDaysLeft(daysLeft ?? 0)}` : '車検日 未登録'
        }
        onPress={shakenPress}
        disabled={!shakenPress}
        style={({ pressed }) => [{ flex: 1, gap: 2 }, pressed && { opacity: 0.7 }]}
      >
        <AppText variant="label">車検まで</AppText>
        {/* 判断に使うのは「あと何日か」なので、日数を大きく、日付を小さくする。31日以上＝緑、30日以内＝黄、超過＝赤 */}
        <Num size={22} style={shakenColor ? { color: shakenColor } : undefined}>
          {daysLeft != null ? (daysLeft >= 0 ? `あと${daysLeft}日` : `${-daysLeft}日超過`) : '未登録'}
        </Num>
        <AppText variant="caption">{shakenOn ? fullDate(shakenOn) : owner ? '満了日を登録する' : '持ち主が登録すると表示'}</AppText>
      </Pressable>
      <View style={{ width: 1, backgroundColor: colors.border, marginHorizontal: spacing.md }} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          economy.latest
            ? `今回の燃費 ${formatKmPerLiter(economy.latest.kmPerLiter)}${economy.previous ? `、前回 ${formatKmPerLiter(economy.previous.kmPerLiter)}` : ''}。給油・燃費を見る`
             : '今回の燃費 まだ計算できません'
        }
        onPress={() => router.push('/costs')}
        style={({ pressed }) => [{ flex: 1, gap: 2 }, pressed && { opacity: 0.7 }]}
      >
        <AppText variant="label">今回の燃費</AppText>
        <Num size={22}>{economy.latest ? formatKmPerLiter(economy.latest.kmPerLiter) : '—'}</Num>
        {fuelDiff != null && economy.previous ? (
          // 前回との差を矢印で（良くなった＝緑、悪くなった＝黄）
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Ionicons
              name={fuelDiff < 0 ? 'arrow-down' : fuelDiff > 0 ? 'arrow-up' : 'remove'}
              size={12}
              color={fuelColor}
            />
            <AppText variant="caption" style={{ color: fuelColor }}>
              {`前回より ${fuelDiff > 0 ? '+' : ''}${fuelDiff.toFixed(1)}km/L`}
            </AppText>
          </View>
        ) : (
          <AppText variant="caption">{economy.latest ? `${fullDate(economy.latest.to)} の満タン給油` : '満タン給油を2回記録すると表示'}</AppText>
        )}
      </Pressable>
    </Card>
  );
}
