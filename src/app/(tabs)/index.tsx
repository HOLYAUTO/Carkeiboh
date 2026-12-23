import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatDaysLeft } from '@domain/dates.ts';
import { summarizeCosts } from '@domain/costs.ts';
import { SERVICE_REMAINING_KM_ALERT, type UpcomingItem } from '@domain/reminders.ts';
import type { ServiceForecast } from '@domain/service.ts';
import { distanceUnitLabel, fromKm, type DistanceUnit } from '@domain/units.ts';
import {
  AppText,
  Badge,
  Card,
  Disclosure,
  ListRow,
  NextActionCard,
  Num,
  ProgressRing,
  QueryFallback,
  Screen,
  ScreenHeader,
  SectionTitle,
  ShortcutTiles,
  Skeleton,
  statusColors,
  Tachometer,
} from '../../components/ui';
import { FuelStationPrompt } from '../../components/FuelStationPrompt';
import { RecurringPrompt } from '../../components/RecurringPrompt';
import { CertificatePrompt } from '../../components/CertificatePrompt';
import { HomeNotices } from '../../components/HomeNotices';
import { CelebrationCard } from '../../components/CelebrationCard';
import { SponsorSlot } from '../../components/SponsorSlot';
import { VehiclePhoto } from '../../components/VehiclePhoto';
import { NotificationsButton } from '../../components/NotificationsButton';
import { VehicleFacts } from '../../components/VehicleFacts';
import { useAuth } from '../../lib/auth';
import { statusOfForecast, type Status } from '../../lib/status';
import { useVehicleBundle, vehicleUnit, type VehicleBundle } from '../../lib/data';
import { fullDate, km, longDate, monthDay, weekday, yen } from '../../lib/format';
import { cardShadow, fonts, radius, spacing, themedStyles, useColors } from '../../theme';

const notificationsButton = <NotificationsButton />;

export default function Home() {
  const { bundle } = useVehicleBundle();
  if (bundle.isPending) {
    return (
      <Screen header={<ScreenHeader tag="GARAGE LOG" title="" right={notificationsButton} />}>
        <Skeleton height={220} />
        <Skeleton height={88} />
        <Skeleton height={160} />
      </Screen>
    );
  }
  if (!bundle.isSuccess) return <QueryFallback queries={[bundle]} />;
  return <HomeContent data={bundle.data} refreshing={bundle.isRefetching} onRefresh={() => bundle.refetch()} />;
}

function nearDue(f: ServiceForecast): boolean {
  return (f.remainingKm != null && f.remainingKm <= SERVICE_REMAINING_KM_ALERT) || (f.remainingDays != null && f.remainingDays <= 14);
}

/** いま一番やるべきことを1つだけ選ぶ（車検切れ → オイル未記録 → オイル交換が近い の順） */
function NextAction({ data }: { data: VehicleBundle }) {
  const unit = vehicleUnit(data.vehicle);
  const { state } = data;
  const overdueShaken = state.upcoming.find((u) => u.kind === 'shaken' && u.level === 'overdue');
  if (overdueShaken) {
    return (
      <NextActionCard
        tone="danger"
        title="車検の更新を登録する"
        reason={`満了日 ${fullDate(overdueShaken.dueOn)}（${-overdueShaken.remainingDays}日超過）`}
        cta="満了日を登録する"
        onPress={() => router.push('/settings/deadlines')}
      />
    );
  }
  // 自賠責が切れたクルマは公道を走れないため、車検と同じく更新を登録するまで出し続ける
  const overdueCompulsory = state.upcoming.find((u) => u.deadlineKind === 'compulsory_insurance' && u.level === 'overdue');
  if (overdueCompulsory) {
    return (
      <NextActionCard
        tone="danger"
        title="自賠責保険の更新を登録する"
        reason={`満期 ${fullDate(overdueCompulsory.dueOn)}（${-overdueCompulsory.remainingDays}日超過）。切れたままでは公道を走れません`}
        cta="満期日を登録する"
        onPress={() => router.push('/settings/deadlines')}
      />
    );
  }
  const oil = state.oil?.forecast;
  if (!oil) {
    return (
      <NextActionCard
        title="前回のオイル交換を記録する"
        reason="次の交換まであと何kmかが出ます"
        cta="オイル交換を記録する"
        onPress={() => router.push({ pathname: '/records/new', params: { kind: 'oil_change' } })}
      />
    );
  }
  if (nearDue(oil)) {
    const overdue = (oil.remainingKm != null && oil.remainingKm <= 0) || (oil.remainingDays != null && oil.remainingDays < 0);
    const parts = [
      oil.remainingKm != null && (oil.remainingKm > 0 ? `推定であと${km(oil.remainingKm, unit)}` : `推定で${km(-oil.remainingKm, unit)}超過`),
      oil.remainingDays != null &&
        (oil.remainingDays >= 0 ? `目安日まで${formatDaysLeft(oil.remainingDays)}` : `目安日を${-oil.remainingDays}日過ぎています`),
    ].filter(Boolean);
    return (
      <NextActionCard
        tone={overdue ? 'danger' : 'caution'}
        title={overdue ? 'オイル交換の目安を過ぎています' : 'オイル交換の時期です'}
        reason={parts.join('・')}
        cta="オイル交換を記録する"
        onPress={() => router.push({ pathname: '/records/new', params: { kind: 'oil_change' } })}
      />
    );
  }
  return null;
}

function HomeContent({ data, refreshing, onRefresh }: { data: VehicleBundle; refreshing: boolean; onRefresh: () => void }) {
  const colors = useColors();
  const { session } = useAuth();
  const { vehicle, state, today, expenses } = data;
  // 家族から共有されたクルマ：期限の登録は持ち主だけ
  const owner = vehicle.user_id === session?.user.id;
  const costs = useMemo(() => {
    const items = expenses.map((e) => ({ date: e.spent_on, amountYen: e.amount_yen, category: e.category }));
    return {
      month: summarizeCosts(items, state.readings, 'month', today).totalYen,
      year: summarizeCosts(items, state.readings, 'year', today).totalYen,
    };
  }, [expenses, state.readings, today]);

  return (
    <Screen
      header={
        <ScreenHeader
          tag="GARAGE LOG"
          overline={longDate(today)}
          title={vehicle.name}
          plate={vehicle.plate_number ?? undefined}
          right={notificationsButton}
          onTitlePress={() => router.push('/vehicles')}
          titlePressLabel={`${vehicle.name}。クルマを切り替える・追加する`}
        />
      }
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
    >
      <FuelStationPrompt data={data} />
      <RecurringPrompt data={data} />
      <HomeNotices />
      <CertificatePrompt data={data} />
      <CelebrationCard data={data} />
      <VehiclePhoto vehicle={vehicle} />
      <VehicleFacts data={data} owner={owner} />
      <NextAction data={data} />
      {/* オイル交換・車検が近いときだけ、近くの整備工場への導線を出す */}
      {((state.oil && nearDue(state.oil.forecast)) || state.upcoming.some((u) => u.kind === 'shaken' || u.kind === 'inspection')) && (
        <Card style={{ paddingVertical: 4 }}>
          <ListRow title="近くの整備工場を探す" onPress={() => router.push('/shops')} />
        </Card>
      )}
      {state.oil && <OilCard forecast={state.oil.forecast} unit={vehicleUnit(data.vehicle)} />}
      {state.filter && <FilterRow forecast={state.filter.forecast} unit={vehicleUnit(data.vehicle)} />}
      <ShortcutTiles
        items={[
          { icon: 'pulse-outline', label: '健康診断', a11y: '愛車の健康診断', onPress: () => router.push('/reports/health') },
          { icon: 'call-outline', label: '緊急連絡', a11y: '緊急時の連絡先', onPress: () => router.push('/emergency') },
          { icon: 'location-outline', label: '駐車位置', a11y: '駐車位置のメモ', onPress: () => router.push('/parking') },
          { icon: 'cafe-outline', label: '休憩', a11y: '休憩の案内（2時間ごとに通知）', onPress: () => router.push('/drive') },
        ]}
      />

      <Pressable accessibilityRole="button" accessibilityLabel="維持費を見る" onPress={() => router.push('/costs')}>
        <Card style={{ flexDirection: 'row', gap: spacing.lg }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="label">今月の維持費</AppText>
            <Num size={22}>{yen(costs.month)}</Num>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="label">今年の維持費</AppText>
            <Num size={22}>{yen(costs.year)}</Num>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} style={{ alignSelf: 'center' }} />
        </Card>
      </Pressable>

      <SectionTitle action={owner ? { label: '期限を登録', onPress: () => router.push('/settings/deadlines') } : undefined}>もうすぐの期限</SectionTitle>
      {state.upcoming.length === 0 ? (
        <Card>
          <AppText variant="caption">90日以内の期限なし</AppText>
        </Card>
      ) : (
        <View style={{ gap: spacing.sm }}>
          {state.upcoming.map((item) => (
            <UpcomingRow key={`${item.kind}-${item.label}-${item.dueOn}`} item={item} />
          ))}
        </View>
      )}

      <SponsorSlot placement="home" />
    </Screen>
  );
}

function OilCard({ forecast, unit }: { forecast: ServiceForecast; unit: DistanceUnit }) {
  const colors = useColors();
  const styles = useStyles();
  const remaining = forecast.remainingKm;
  const status = statusOfForecast(forecast, nearDue(forecast));
  const { fg } = statusColors(colors, status);
  return (
    <Card>
      <View style={styles.titleRow}>
        <AppText variant="label" style={{ flexShrink: 1 }}>次回のオイル交換まで</AppText>
        <Badge label="推定" tone="neutral" />
      </View>
      <Tachometer value={forecast.progress} label="前回の交換から交換時期までの進み具合">
        {remaining != null ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, maxWidth: '100%' }}>
              <Num
                size={48}
                style={{ color: fg, lineHeight: 56 }}
                accessibilityLabel={
                  remaining > 0
                    ? `推定であと${fromKm(remaining, unit)}${unit === 'mile' ? 'マイル' : 'キロ'}`
                    : `推定で${fromKm(-remaining, unit)}${unit === 'mile' ? 'マイル' : 'キロ'}超過`
                }
              >
                {fromKm(Math.abs(remaining), unit).toLocaleString('ja-JP')}
              </Num>
              <Num size={18} style={{ color: colors.textSecondary, flexShrink: 0 }}>{distanceUnitLabel(unit)}</Num>
            </View>
            <AppText variant="caption" style={{ color: fg }}>
              {remaining > 0 ? '次の交換まで' : '目安を超過'}
            </AppText>
          </>
        ) : (
          <Num size={32}>{forecast.remainingDays != null ? formatDaysLeft(forecast.remainingDays) : '—'}</Num>
        )}
      </Tachometer>

      {/* 数字は「目安日（あと何日）」と「交換の距離」の2つ。目安日は距離と期間の早い方。ふだんは閉じておく */}
      <Disclosure title="目安日・交換の距離" summary={forecast.dueDate ? `目安日 ${monthDay(forecast.dueDate)}${forecast.remainingDays != null ? `（${formatDaysLeft(forecast.remainingDays)}）` : ''}` : undefined}>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Stat
            icon="calendar-outline"
            label="目安日"
            value={forecast.dueDate ? monthDay(forecast.dueDate) : '—'}
            sub={forecast.remainingDays != null ? formatDaysLeft(forecast.remainingDays) : undefined}
            status={status}
          />
          <Stat
            icon="speedometer-outline"
            label="交換の距離"
            value={forecast.dueOdoKm != null ? km(forecast.dueOdoKm, unit) : '—'}
            sub={`前回 ${km(forecast.baseline.odoKm, unit)}`}
          />
        </View>
      </Disclosure>
    </Card>
  );
}

/** 小さな数値のかたまり（ラベル＋値）。3つ並べて使う */
function Stat({
  icon,
  label,
  value,
  sub,
  status,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  sub?: string;
  /** 緑・黄・赤で状態を見せる。なければ色を付けない */
  status?: Status;
}) {
  const colors = useColors();
  const styles = useStyles();
  const tint = status ? statusColors(colors, status) : null;
  return (
    <View style={[styles.stat, tint && { backgroundColor: tint.bg }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Ionicons name={icon} size={12} color={tint ? tint.fg : colors.textSecondary} />
        <Text style={[styles.statLabel, tint && { color: tint.fg }]}>{label}</Text>
      </View>
      <Num size={18} style={tint ? { color: tint.fg } : undefined}>{value}</Num>
      {sub && <Text style={[styles.statSub, tint && { color: tint.fg }]}>{sub}</Text>}
    </View>
  );
}

function FilterRow({ forecast, unit }: { forecast: ServiceForecast; unit: DistanceUnit }) {
  const colors = useColors();
  const styles = useStyles();
  const remaining = forecast.remainingKm;
  const status = statusOfForecast(forecast, nearDue(forecast));
  const { fg } = statusColors(colors, status);
  return (
    <View style={styles.row}>
      <ProgressRing value={forecast.progress} size={44} strokeWidth={4} tone={status} label="フィルター交換からの進み具合" />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.titleRow}>
          <AppText variant="label" style={{ flexShrink: 1 }}>フィルター交換まで</AppText>
          <Badge label="推定" tone="neutral" />
        </View>
        <Num size={16} style={{ color: fg }}>
          {remaining != null ? (remaining > 0 ? `あと ${km(remaining, unit)}` : `${km(-remaining, unit)} 超過`) : '—'}
        </Num>
      </View>
      {forecast.dueDate && forecast.remainingDays != null && (
        <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
          <AppText variant="caption">目安日 {monthDay(forecast.dueDate)}</AppText>
          <AppText variant="caption" style={{ color: fg }}>{formatDaysLeft(forecast.remainingDays)}</AppText>
        </View>
      )}
    </View>
  );
}

/** 期限切れ＝赤、もうすぐ＝黄、それより先＝緑 */
const LEVEL_STATUS: Record<UpcomingItem['level'], Status> = { overdue: 'danger', soon: 'caution', normal: 'good' };
const LEVEL_LABEL: Record<UpcomingItem['level'], string> = { overdue: '期限切れ', soon: 'もうすぐ', normal: '予定' };

/** 推定の目安（オイル・フィルター・消耗品）は「期限切れ」ではなく「目安超過」と書く */
function levelLabel(item: UpcomingItem): string {
  return item.level === 'overdue' && item.estimated ? '目安超過' : LEVEL_LABEL[item.level];
}

function UpcomingRow({ item }: { item: UpcomingItem }) {
  const colors = useColors();
  const styles = useStyles();
  const status = LEVEL_STATUS[item.level];
  const tint = statusColors(colors, status);
  const caution = item.level !== 'normal';
  const onPress = () =>
    item.kind === 'oil' || item.kind === 'filter'
      ? router.push({ pathname: '/records/new', params: { kind: 'oil_change' } })
      : item.kind === 'consumable'
        ? router.push('/consumables')
        : router.push('/settings/deadlines');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.label} ${fullDate(item.dueOn)} ${formatDaysLeft(item.remainingDays)}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, caution && { backgroundColor: tint.bg }, pressed && { opacity: 0.7 }]}
    >
      {/* 判断に使う「あと何日」を左に大きく置き、日付は小さく添える */}
      <View style={styles.dateBlock}>
        <Text style={[styles.dateWeekday, { color: tint.fg }]}>{item.remainingDays >= 0 ? 'あと' : '超過'}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <Num size={22} style={{ color: tint.fg }}>{Math.abs(item.remainingDays)}</Num>
          <Text style={[styles.dateWeekday, { color: tint.fg }]}>日</Text>
        </View>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText numberOfLines={2} style={{ fontFamily: fonts.semibold }}>{item.label}</AppText>
        <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textSecondary }}>
          {`${monthDay(item.dueOn)}（${weekday(item.dueOn)}）`}
          {item.estimated ? '・推定' : ''}
        </Text>
      </View>
      {caution && <Badge label={levelLabel(item)} tone={status} />}
      <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    stat: { flex: 1, gap: 2, borderRadius: radius.chip, paddingVertical: spacing.sm, paddingHorizontal: spacing.sm, backgroundColor: colors.background },
    /** 見出しと「推定」バッジ。入りきらないときはバッジを次の行に送る（重ねない） */
    titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: spacing.xs },
    statLabel: { fontFamily: fonts.medium, fontSize: 11, color: colors.textSecondary },
    statSub: { fontFamily: fonts.medium, fontSize: 11, color: colors.textSecondary },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 64,
      backgroundColor: colors.card,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      ...cardShadow,
    },
    dateBlock: { width: 64, alignItems: 'center', paddingRight: spacing.md, borderRightWidth: 1, borderRightColor: colors.border },
    dateWeekday: { fontFamily: fonts.medium, fontSize: 11, color: colors.textSecondary },
  }),
);
