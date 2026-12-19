import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { EXPENSE_CATEGORY_LABELS, forecastNext12Months, type ExpenseCategory, ownershipCost, summarizeCosts, type CostPeriod } from '@domain/costs.ts';
import { monthKey } from '@domain/dates.ts';
import { formatKmPerLiter, fuelEconomySegments, fuelEconomyTrend, summarizeFuel } from '@domain/fuel.ts';
import { distanceUnitLabel, KM_PER_MILE } from '@domain/units.ts';
import { toMeterReplacements } from '@shared/db-mapping.ts';
import { MonthlyBarChart } from '../../components/BarChart';
import { SponsorSlot } from '../../components/SponsorSlot';
import { Ionicons } from '@expo/vector-icons';
import { AppText, Badge, Button, Card, Disclosure, Divider, ErrorView, ListRow, Num, Screen, ScreenHeader, Segmented, Skeleton } from '../../components/ui';
import { fuelFills, useRecurringExpenses, useVehicleBundle, vehicleUnit } from '../../lib/data';
import { ruleOf } from '../../lib/recurring';
import { CATEGORY_ICONS } from '../../lib/category-icons';
import { fullDate, km, yen } from '../../lib/format';
import { spacing, useColors } from '../../theme';
import { NotificationsButton } from '../../components/NotificationsButton';

const PERIODS: { value: CostPeriod; label: string }[] = [
  { value: 'month', label: '今月' },
  { value: 'year', label: '今年' },
  { value: 'all', label: 'すべて' },
];

export default function Costs() {
  const { bundle } = useVehicleBundle();
  const recurring = useRecurringExpenses(bundle.data?.vehicle);
  const [period, setPeriod] = useState<CostPeriod>('month');
  const summary = useMemo(() => {
    if (!bundle.data) return null;
    const { expenses, state, today } = bundle.data;
    return summarizeCosts(
      expenses.map((e) => ({ date: e.spent_on, amountYen: e.amount_yen, category: e.category })),
      state.readings,
      period,
      today,
    );
  }, [bundle.data, period]);
  const fuel = useMemo(() => {
    if (!bundle.data || !summary) return null;
    const fills = fuelFills(bundle.data.expenses);
    if (fills.length === 0) return null;
    const replacements = toMeterReplacements(bundle.data.meterReplacements);
    const segments = fuelEconomySegments(fills, replacements);
    return { ...summarizeFuel(fills, summary.from, summary.to, replacements), recent: segments.slice(-6), trend: fuelEconomyTrend(segments) };
  }, [bundle.data, summary]);
  // 今後12か月の見込みとトータルコスト（期間の切り替えに関係なく、すべての記録から出す）
  const outlook = useMemo(() => {
    if (!bundle.data) return null;
    const { expenses, deadlines, vehicle, today } = bundle.data;
    const all = expenses.map((e) => ({ id: e.id, date: e.spent_on, amountYen: e.amount_yen, category: e.category }));
    const shaken = deadlines.find((d) => d.kind === 'shaken' && d.status === 'active')?.due_on ?? null;
    // 決まった支出は読み込めたときだけ使う（読み込めなくても、実績だけで見込みを出す）
    const rules = (recurring.data?.rules ?? []).map((r) => ({
      rule: ruleOf(r),
      category: r.category,
      amountYen: r.amount_yen,
      recordedExpenseIds: recurring.data?.recordedExpenses.get(r.id) ?? new Set<string>(),
    }));
    return {
      forecast: forecastNext12Months(all, today, shaken, rules),
      ownership: ownershipCost(vehicle.purchase_price_yen ?? null, vehicle.sale_price_yen ?? null, all),
    };
  }, [bundle.data, recurring.data]);

  const header = <ScreenHeader tag="COST" title="維持費" right={<NotificationsButton />} />;
  if (bundle.isPending) {
    return (
      <Screen header={header}>
        <Skeleton height={200} />
        <Skeleton height={160} />
      </Screen>
    );
  }
  if (bundle.isError || !summary) return <ErrorView message="読み込めませんでした。" error={bundle.error} code="IJ-DB-009" onRetry={() => bundle.refetch()} />;
  const unit = vehicleUnit(bundle.data.vehicle);
  // 1kmあたりの維持費を、mile の車両は1mileあたりに直す
  const perUnitYen = summary.perKmYen != null ? Math.round(summary.perKmYen * (unit === 'mile' ? KM_PER_MILE : 1) * 10) / 10 : null;

  const monthly = (
    <Card>
      <AppText variant="heading">月ごとの推移</AppText>
      <MonthlyBarChart data={summary.byMonth} currentMonth={monthKey(summary.to)} />
    </Card>
  );
  const breakdown = (
    <Card>
      {summary.byCategory.length === 0 ? (
        <>
          <AppText variant="heading">内訳</AppText>
          <AppText variant="caption">この期間の支出なし</AppText>
        </>
      ) : (
        // ふだんは閉じて、いちばん多い項目だけを見せる
        <Disclosure
          heading
          title="内訳"
          summary={`${EXPENSE_CATEGORY_LABELS[summary.byCategory[0].category]} ${Math.round(summary.byCategory[0].ratio * 100)}% ほか`}
        >
          {summary.byCategory.map((c) => (
            <View key={c.category} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <CategoryLabel category={c.category} />
                <AppText>
                  <Num>{yen(c.totalYen)}</Num>
                  <AppText variant="caption">{`  ${Math.round(c.ratio * 100)}%`}</AppText>
                </AppText>
              </View>
              <Bar ratio={c.ratio} />
            </View>
          ))}
        </Disclosure>
      )}
    </Card>
  );

  return (
    <Screen header={header}>
      <Segmented options={PERIODS} value={period} onChange={setPeriod} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
          <AppText variant="label">登録済みの合計</AppText>
          <AppText variant="caption">{`${fullDate(summary.from)}〜${fullDate(summary.to)}`}</AppText>
        </View>
        <Num size={36} accessibilityLabel={`${yen(summary.totalYen)}。記録した支出だけの合計です`}>{yen(summary.totalYen)}</Num>
        <Divider />
        <Disclosure title={`月平均・1${distanceUnitLabel(unit)}あたり`} summary={`月 ${yen(summary.monthlyAverageYen)}`}>
          <View style={{ flexDirection: 'row' }}>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label">月平均</AppText>
              <Num size={18}>{yen(summary.monthlyAverageYen)}</Num>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label">{`1${distanceUnitLabel(unit)}あたり`}</AppText>
              <Num size={18}>{perUnitYen != null ? `¥${perUnitYen.toLocaleString('ja-JP')}` : '—'}</Num>
              <AppText variant="caption">{summary.distanceKm != null ? `${km(summary.distanceKm, unit)} 走行` : '距離の記録が不足'}</AppText>
            </View>
          </View>
        </Disclosure>
      </Card>

      {monthly}
      {breakdown}

      {outlook?.forecast && <ForecastCard forecast={outlook.forecast} />}

      {fuel && (
        <Card>
          <AppText variant="heading">給油・燃費</AppText>
          <AppText variant="label">平均燃費（満タン法）</AppText>
          <Num size={28}>{fuel.averageKmPerLiter != null ? formatKmPerLiter(fuel.averageKmPerLiter) : '—'}</Num>
          {fuel.averageKmPerLiter == null && <AppText variant="caption">満タンの給油が2回たまると計算します</AppText>}
          {fuel.trend && <FuelTrend trend={fuel.trend} />}
          <Divider />
          {/* 細かい数字と推移は、ふだん閉じておく */}
          <Disclosure title="給油の詳細・燃費の推移" summary={`${fuel.count}回・${yen(fuel.amountYen)}`}>
            <View style={{ flexDirection: 'row' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="label">前回の燃費</AppText>
                <Num size={16}>{fuel.latest ? formatKmPerLiter(fuel.latest.kmPerLiter) : '—'}</Num>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="label">給油量</AppText>
                <Num size={16}>{`${fuel.liters.toLocaleString('ja-JP')}L`}</Num>
                <AppText variant="caption">{`${fuel.count}回・${yen(fuel.amountYen)}`}</AppText>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="label">平均単価</AppText>
                <Num size={16}>{fuel.averageUnitPriceYen != null ? `¥${fuel.averageUnitPriceYen.toLocaleString('ja-JP')}/L` : '—'}</Num>
              </View>
            </View>
            {fuel.recent.length >= 2 && (
              <>
                <Divider />
                <AppText variant="label">燃費の推移</AppText>
                {[...fuel.recent].reverse().map((s) => {
                  const max = Math.max(...fuel.recent.map((x) => x.kmPerLiter));
                  return (
                    <View key={`${s.from}-${s.to}-${s.toId ?? ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                      <AppText variant="caption" style={{ width: 84 }}>{fullDate(s.to)}</AppText>
                      <View style={{ flex: 1 }}>
                        <Bar ratio={s.kmPerLiter / max} />
                      </View>
                      <Num style={{ width: 72, textAlign: 'right' }}>{formatKmPerLiter(s.kmPerLiter)}</Num>
                    </View>
                  );
                })}
              </>
            )}
          </Disclosure>
        </Card>
      )}

      {outlook?.ownership ? (
        <Card>
          <AppText variant="heading">トータルコスト</AppText>
          <Num size={28}>{yen(outlook.ownership.totalYen)}</Num>
          <AppText variant="caption">{`購入額＋維持費${outlook.ownership.saleYen > 0 ? '−売却額' : ''}`}</AppText>
          <Divider />
          <View style={{ flexDirection: 'row' }}>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label">購入額</AppText>
              <Num size={16}>{yen(outlook.ownership.purchaseYen)}</Num>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label">維持費</AppText>
              <Num size={16}>{yen(outlook.ownership.runningYen)}</Num>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label">売却額</AppText>
              <Num size={16}>{outlook.ownership.saleYen > 0 ? yen(outlook.ownership.saleYen) : '—'}</Num>
            </View>
          </View>
          <Button title="購入額・売却額を直す" variant="plain" onPress={() => router.push('/settings/vehicle')} />
        </Card>
      ) : (
        <Card style={{ paddingVertical: 4 }}>
          <ListRow title="トータルコスト" detail="購入額を入れると出ます" onPress={() => router.push('/settings/vehicle')} />
        </Card>
      )}

      <Button title="確定申告用のまとめ" variant="secondary" onPress={() => router.push('/settings/tax-report')} />

      <SponsorSlot placement="costs" />
    </Screen>
  );
}

/** 項目名の前に、その項目のアイコンを付ける */
function CategoryLabel({ category }: { category: ExpenseCategory }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 }}>
      <Ionicons name={CATEGORY_ICONS[category] as keyof typeof Ionicons.glyphMap} size={16} color={colors.accentText} />
      <AppText>{EXPENSE_CATEGORY_LABELS[category]}</AppText>
    </View>
  );
}

/** 割合の横棒（0〜1） */
function Bar({ ratio }: { ratio: number }) {
  const colors = useColors();
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.track }}>
      <View style={{ width: `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: colors.accent }} />
    </View>
  );
}

type Forecast = NonNullable<ReturnType<typeof forecastNext12Months>>;

/** 今後12か月の見込み。計算の前提は文章ではなくチップで示し、項目ごとの額は押したときだけ開く */
function ForecastCard({ forecast }: { forecast: Forecast }) {
  const notes: { text: string; caution?: boolean }[] = [
    { text: `直近${forecast.basisMonths}か月から` },
    ...(forecast.recurringYen > 0 ? [{ text: '決まった支出 込み' }] : []),
    ...(forecast.excludedRepairYen > 0 ? [{ text: '修理は除く' }] : []),
    ...(forecast.shaken === 'included' ? [{ text: '車検 込み' }] : []),
    ...(forecast.shaken === 'due_amount_unknown' ? [{ text: '車検 未計上（前回の額なし）', caution: true }] : []),
  ];
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <AppText variant="heading">今後12か月の見込み</AppText>
        <Badge label="推計" tone="neutral" />
      </View>
      <Num size={28}>{yen(forecast.totalYen)}</Num>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
        {notes.map((n) => (
          <Badge key={n.text} label={n.text} tone={n.caution ? 'caution' : 'neutral'} />
        ))}
      </View>
      <Divider />
      <Disclosure title="項目ごとの額">
        {forecast.byCategory.map((c) => (
          <View key={c.category} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <CategoryLabel category={c.category} />
            <Num>{yen(c.totalYen)}</Num>
          </View>
        ))}
      </Disclosure>
    </Card>
  );
}

type Trend = NonNullable<ReturnType<typeof fuelEconomyTrend>>;

/** 燃費の変化を矢印と%で出す。悪くなったときだけ、気をつけることを添える */
function FuelTrend({ trend }: { trend: Trend }) {
  const colors = useColors();
  const worse = trend.trend === 'worse';
  const icon = worse ? 'trending-down' : trend.trend === 'better' ? 'trending-up' : 'remove';
  const better = trend.trend === 'better';
  // 良くなった＝緑、悪くなった＝黄、ほぼ同じ＝色なし
  const color = worse ? colors.caution : better ? colors.good : colors.textSecondary;
  const background = worse ? colors.cautionBackground : better ? colors.goodBackground : colors.surfaceVariant;
  const stable = trend.trend === 'stable';
  const text = stable ? 'ほぼ同じ' : `${trend.changePercent > 0 ? '+' : ''}${trend.changePercent}%`;
  return (
    <View style={{ gap: 4 }}>
      <View
        accessible
        accessibilityLabel={`前回の燃費は、その前の平均と比べて${stable ? 'ほぼ同じ' : `${Math.abs(trend.changePercent)}%${worse ? '悪い' : 'よい'}`}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: background, borderRadius: 10, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}
      >
        <Ionicons name={icon} size={20} color={color} />
        <AppText variant="label" style={{ color }}>前回 vs それまでの平均</AppText>
        <Num size={16} style={{ marginLeft: 'auto', color }}>{text}</Num>
      </View>
      {worse && trend.tips.map((tip) => <AppText key={tip} variant="caption">・{tip}</AppText>)}
      {worse && <AppText variant="caption">季節・渋滞でも変わります</AppText>}
    </View>
  );
}

