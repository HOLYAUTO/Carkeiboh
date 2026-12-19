import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { pastVehicleAccess } from '@domain/billing.ts';
import { EXPENSE_CATEGORY_LABELS, ownershipCost } from '@domain/costs.ts';
import { AppText, Button, Card, Disclosure, Divider, ErrorView, ListRow, Num, QueryFallback, Screen, ToggleRow } from '../../../components/ui';
import { alertError } from '../../../lib/alerts';
import { todayJst, usePastVehicleRecords, usePastVehicles, usePlan, vehicleUnit } from '../../../lib/data';
import { fullDate, km, yen } from '../../../lib/format';
import { maintenanceHistory, maintenanceHistoryHtml } from '../../../lib/maintenance-history';
import { sharePdf } from '../../../lib/share-pdf';
import { spacing } from '../../../theme';

/** 手放したクルマの記録を見返す（見るだけ）。整備履歴は PDF にもできる */
export default function PastVehicle() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const past = usePastVehicles();
  const plan = usePlan();
  const vehicle = past.data?.find((v) => v.id === id);
  const access =
    past.data && plan.data && vehicle
      ? pastVehicleAccess(plan.data.plan, past.data.map((v) => ({ id: v.id, releasedOn: v.released_on ?? null })), todayJst()).get(vehicle.id)
      : undefined;
  const records = usePastVehicleRecords(vehicle?.id, access === 'open');
  const [includeAmounts, setIncludeAmounts] = useState(false);
  const [busy, setBusy] = useState(false);

  const summary = useMemo(() => {
    if (!records.data || !vehicle) return null;
    const all = records.data.expenses.map((e) => ({ date: e.spent_on, amountYen: e.amount_yen, category: e.category }));
    const byCategory = new Map<string, number>();
    for (const e of all) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amountYen);
    return {
      runningYen: all.reduce((s, e) => s + e.amountYen, 0),
      ownership: ownershipCost(vehicle.purchase_price_yen ?? null, vehicle.sale_price_yen ?? null, all),
      byCategory: [...byCategory.entries()].sort((a, b) => b[1] - a[1]),
      history: maintenanceHistory(records.data),
      lastOdo: records.data.oilChanges[0]?.odo_km ?? null,
    };
  }, [records.data, vehicle]);

  if (!past.isSuccess || !plan.isSuccess) return <QueryFallback queries={[past, plan]} />;
  if (!vehicle) return <ErrorView message="このクルマが見つかりませんでした。一覧から開き直してください。" code="IJ-DB-004" />;
  if (access === 'needs_plus') {
    return (
      <Screen>
        <Card>
          <AppText variant="heading">{vehicle.name}</AppText>
          <AppText variant="caption">
            記録は消さずに保管しています。無料プランの範囲を超えているため、複数台プランで見返せます
          </AppText>
          <ListRow title="複数台プランを見る" onPress={() => router.push('/plan')} />
        </Card>
      </Screen>
    );
  }
  if (!records.isSuccess || !summary) return <QueryFallback queries={[records]} />;
  const unit = vehicleUnit(vehicle);

  const share = async () => {
    setBusy(true);
    try {
      const html = maintenanceHistoryHtml({ vehicleName: vehicle.name, unit, entries: summary.history, createdOn: todayJst(), includeAmounts });
      await sharePdf(html, `整備履歴（${vehicle.name}）`);
    } catch (e) {
      alertError('PDF を共有できませんでした', e, 'IJ-PDF-001');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <AppText variant="heading">{vehicle.name}</AppText>
        <AppText variant="caption">
          {`${vehicle.status === 'scrapped' ? '廃車' : '乗り換え・売却'}${vehicle.released_on ? `（${fullDate(vehicle.released_on)}）` : ''}。見るだけ（書き足し・修正はできません）`}
        </AppText>
        <Divider />
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="label">登録済みの維持費</AppText>
            <Num size={18}>{yen(summary.runningYen)}</Num>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="label">トータルコスト</AppText>
            <Num size={18}>{summary.ownership ? yen(summary.ownership.totalYen) : '—'}</Num>
          </View>
        </View>
        {summary.lastOdo != null && <AppText variant="caption">{`最後のオイル交換の走行距離 ${km(summary.lastOdo, unit)}`}</AppText>}
      </Card>

      {/* 内訳と履歴は、ふだん閉じる（閉じた行に、いちばん多い項目・最新の整備を出す） */}
      {summary.byCategory.length > 0 && (
        <Card>
          <Disclosure
            heading
            title="項目別の維持費"
            summary={`${EXPENSE_CATEGORY_LABELS[summary.byCategory[0][0] as keyof typeof EXPENSE_CATEGORY_LABELS]} ほか`}
          >
            {summary.byCategory.map(([c, yenTotal]) => (
              <View key={c} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <AppText>{EXPENSE_CATEGORY_LABELS[c as keyof typeof EXPENSE_CATEGORY_LABELS]}</AppText>
                <Num>{yen(yenTotal)}</Num>
              </View>
            ))}
          </Disclosure>
        </Card>
      )}

      <Card>
        {summary.history.length > 0 ? (
          <Disclosure
            heading
            title={`整備履歴（${summary.history.length}件）`}
            summary={`${fullDate(summary.history[0].date)} ${summary.history[0].title}`}
          >
            {summary.history.slice(0, 50).map((h, i) => (
              <View key={`${h.date}-${h.title}-${i}`}>
                {i > 0 && <Divider />}
                <ListRow
                  title={`${fullDate(h.date)}　${h.title}`}
                  detail={[h.odoKm != null ? km(h.odoKm, unit) : null, h.detail || null, h.shop].filter(Boolean).join('・') || undefined}
                />
              </View>
            ))}
          </Disclosure>
        ) : (
          <AppText variant="heading">整備履歴（0件）</AppText>
        )}
      </Card>
      <Card style={{ gap: spacing.sm }}>
        <AppText variant="caption">整備履歴を PDF で共有（端末の中で作り、サーバーには送りません）</AppText>
        <ToggleRow title="金額を入れる" value={includeAmounts} onChange={setIncludeAmounts} />
        <Button title="PDF を作って共有する" onPress={share} loading={busy} disabled={busy} />
      </Card>
    </Screen>
  );
}
