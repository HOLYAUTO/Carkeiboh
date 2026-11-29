import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { EXPENSE_CATEGORY_LABELS, forecastNext12Months, ownershipCost, summarizeCosts, type CostPeriod } from '@domain/costs.ts';
import { monthKey } from '@domain/dates.ts';
import { formatKmPerLiter, fuelEconomySegments, fuelEconomyTrend, summarizeFuel } from '@domain/fuel.ts';
import { distanceUnitLabel, KM_PER_MILE } from '@domain/units.ts';
import { toMeterReplacements } from '@shared/db-mapping.ts';
import { MonthlyBarChart } from '../../components/BarChart';
import { SponsorSlot } from '../../components/SponsorSlot';
import { AppText, Button, Card, Divider, ErrorView, IconButton, Num, Screen, ScreenHeader, Segmented, Skeleton } from '../../components/ui';
import { fuelFills, useRecurringExpenses, useVehicleBundle, vehicleUnit } from '../../lib/data';
import { ruleOf } from '../../lib/recurring';
import { fullDate, km, yen } from '../../lib/format';
import { spacing, useColors } from '../../theme';

const PERIODS: { value: CostPeriod; label: string }[] = [
  { value: 'month', label: '今月' },
  { value: 'year', label: '今年' },
  { value: 'all', label: 'すべて' },
];

export default function Costs() {
  const colors = useColors();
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

  const header = <ScreenHeader tag="COST" title="維持費" right={<IconButton icon="settings-outline" label="設定" onPress={() => router.push('/settings')} />} />;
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

  return (
    <Screen header={header}>
      <Segmented options={PERIODS} value={period} onChange={setPeriod} />
      <Card>
        <AppText variant="label">登録済みの合計</AppText>
        <Num size={36}>{yen(summary.totalYen)}</Num>
        <AppText variant="caption">
          {fullDate(summary.from)} 〜 {fullDate(summary.to)}。記録した支出だけの合計です（記録漏れがあると実際より少なくなります）。
        </AppText>
        <Divider />
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="label">月平均</AppText>
            <Num size={18}>{yen(summary.monthlyAverageYen)}</Num>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="label">{`1${distanceUnitLabel(unit)}あたり`}</AppText>
            <Num size={18}>{perUnitYen != null ? `¥${perUnitYen.toLocaleString('ja-JP')}` : '—'}</Num>
            <AppText variant="caption">
              {summary.distanceKm != null ? `期間の走行 ${km(summary.distanceKm, unit)}` : '走行距離の記録が足りません'}
            </AppText>
          </View>
        </View>
      </Card>

      {outlook?.forecast && (
        <Card>
          <AppText variant="heading">今後12か月の見込み</AppText>
          <Num size={28}>{yen(outlook.forecast.totalYen)}</Num>
          <AppText variant="caption">
            {`推計です。直近${outlook.forecast.basisMonths}か月の登録済みの支出から、12か月分に直しました（保険・自動車税は直近1年の支払いをそのまま見込みます）。`}
            {outlook.forecast.recurringYen > 0 ? `「決まった支出」に登録した分（${yen(outlook.forecast.recurringYen)}）は、登録の金額と回数で入れています。` : ''}
            {outlook.forecast.excludedRepairYen > 0 ? `修理（直近12か月で${yen(outlook.forecast.excludedRepairYen)}）は、たまにしか無いため入れていません。` : ''}
            {outlook.forecast.shaken === 'included' ? '車検の満了が12か月以内にあるため、前回の車検の金額を入れています。' : ''}
            {outlook.forecast.shaken === 'due_amount_unknown' ? '車検の満了が12か月以内にありますが、前回の車検の金額の記録が無いため入れていません。' : ''}
          </AppText>
          <Divider />
          {outlook.forecast.byCategory.map((c) => (
            <View key={c.category} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <AppText>{EXPENSE_CATEGORY_LABELS[c.category]}</AppText>
              <Num>{yen(c.totalYen)}</Num>
            </View>
          ))}
        </Card>
      )}

      <Card>
        <AppText variant="heading">トータルコスト</AppText>
        {outlook?.ownership ? (
          <>
            <Num size={28}>{yen(outlook.ownership.totalYen)}</Num>
            <AppText variant="caption">購入額＋登録済みの維持費（すべての期間）{outlook.ownership.saleYen > 0 ? '−売却額' : ''}です。</AppText>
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
          </>
        ) : (
          <AppText variant="caption">「車両情報と周期」で購入額を入れると、購入から今までにかかったお金の合計を出します。</AppText>
        )}
        <Button title="購入額・売却額を入れる" variant="plain" onPress={() => router.push('/settings/vehicle')} />
      </Card>

      {fuel && (
        <Card>
          <AppText variant="heading">給油・燃費</AppText>
          <AppText variant="label">平均燃費</AppText>
          <Num size={28}>{fuel.averageKmPerLiter != null ? formatKmPerLiter(fuel.averageKmPerLiter) : '—'}</Num>
          <AppText variant="caption">
            {fuel.averageKmPerLiter != null
              ? `この期間に満タンにした給油から計算（満タン法：走った距離 ${km(fuel.distanceKm, unit)} ÷ 給油量）。`
              : '満タンの給油を、走行距離と給油量つきで2回以上記録すると計算します。'}
          </AppText>
          <Divider />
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
              <AppText variant="label">燃費の推移（満タンの区間ごと・新しい順）</AppText>
              {[...fuel.recent].reverse().map((s) => {
                const max = Math.max(...fuel.recent.map((x) => x.kmPerLiter));
                return (
                  <View key={`${s.from}-${s.to}-${s.toId ?? ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <AppText variant="caption" style={{ width: 84 }}>{fullDate(s.to)}</AppText>
                    <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.track }}>
                      <View style={{ width: `${Math.round((s.kmPerLiter / max) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: colors.accent }} />
                    </View>
                    <Num style={{ width: 72, textAlign: 'right' }}>{formatKmPerLiter(s.kmPerLiter)}</Num>
                  </View>
                );
              })}
            </>
          )}
          {fuel.trend && (
            <>
              <Divider />
              <AppText variant="label">
                {fuel.trend.trend === 'worse'
                  ? `前回の燃費が、その前の平均より${Math.abs(fuel.trend.changePercent)}%悪くなっています`
                  : fuel.trend.trend === 'better'
                    ? `前回の燃費は、その前の平均より${fuel.trend.changePercent}%よくなっています`
                    : '燃費は、その前の平均とほぼ同じです'}
              </AppText>
              {fuel.trend.tips.map((tip) => (
                <AppText key={tip} variant="caption">・{tip}</AppText>
              ))}
              <AppText variant="caption">燃費は季節・渋滞・乗り方でも変わります。原因を決めつけるものではありません。</AppText>
            </>
          )}
        </Card>
      )}

      <Card>
        <AppText variant="heading">月ごとの推移</AppText>
        <MonthlyBarChart data={summary.byMonth} currentMonth={monthKey(summary.to)} />
      </Card>

      <Card>
        <AppText variant="heading">項目別の内訳</AppText>
        {summary.byCategory.length === 0 ? (
          <AppText variant="caption">この期間の支出はまだありません。「記録する」から登録できます。</AppText>
        ) : (
          summary.byCategory.map((c) => (
            <View key={c.category} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <AppText>{EXPENSE_CATEGORY_LABELS[c.category]}</AppText>
                <AppText>
                  <Num>{yen(c.totalYen)}</Num>
                  <AppText variant="caption">{`  ${Math.round(c.ratio * 100)}%`}</AppText>
                </AppText>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.track }}>
                <View style={{ width: `${Math.round(c.ratio * 100)}%`, height: 6, borderRadius: 3, backgroundColor: colors.accent }} />
              </View>
            </View>
          ))
        )}
      </Card>
      <AppText variant="caption" style={{ marginHorizontal: spacing.xs }}>
        オイル交換の金額は、オイル交換の記録に入力した分だけを数えます（整備・点検や修理と二重に数えません）。
      </AppText>

      <Button title="確定申告用のまとめ" variant="secondary" onPress={() => router.push('/settings/tax-report')} />

      <SponsorSlot placement="costs" />
    </Screen>
  );
}
