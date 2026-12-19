import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { EXPENSE_CATEGORY_LABELS, costRanking } from '@domain/costs.ts';
import { fuelEconomySegments, fuelEconomyTrend } from '@domain/fuel.ts';
import { HEALTH_AREA_LABELS, HEALTH_LEVEL_LABELS, vehicleHealthReport, type HealthLevel } from '@domain/health.ts';
import { effectiveOdo } from '@domain/odo.ts';
import { toMeterReplacements } from '@shared/db-mapping.ts';
import { RecallMatches } from '../../components/RecallMatches';
import { AppText, Badge, Button, Card, Disclosure, Divider, Num, QueryFallback, Screen, SectionTitle, ToggleRow } from '../../components/ui';
import { alertError } from '../../lib/alerts';
import type { Status } from '../../lib/status';
import { fuelFills, useVehicleBundle, useVehicleCertificate, useVehicleRole, vehicleUnit, type VehicleBundle } from '../../lib/data';
import { fullDate, yen } from '../../lib/format';
import { maintenanceHistory, maintenanceHistoryHtml } from '../../lib/maintenance-history';
import { openUrl } from '../../lib/maps';
import { MLIT_RECALL_SEARCH, findMakerRecallLink, orderedMakerRecallLinks } from '../../lib/recall-links';
import { sharePdf } from '../../lib/share-pdf';
import { spacing, useColors } from '../../theme';

/** 確かめて＝赤、もうすぐ＝黄、問題なし＝緑 */
const LEVEL_TONE: Record<HealthLevel, 'neutral' | Status> = {
  attention: 'danger',
  soon: 'caution',
  ok: 'good',
  unknown: 'neutral',
};

/**
 * 愛車の健康診断レポート・支出ランキング・整備履歴の PDF（開発構想 7章）。
 * 記録から見た「気をつけたいこと」をまとめる。クルマを見て確かめたものではないので、断定しない。
 */
export default function HealthReport() {
  const { bundle } = useVehicleBundle();
  if (!bundle.isSuccess) return <QueryFallback queries={[bundle]} />;
  return <Report data={bundle.data} />;
}

function Report({ data }: { data: VehicleBundle }) {
  const colors = useColors();
  const [includeAmounts, setIncludeAmounts] = useState(false);
  const [busy, setBusy] = useState(false);
  const { vehicle, state, today } = data;

  const report = useMemo(() => {
    const meters = toMeterReplacements(data.meterReplacements);
    const segments = fuelEconomySegments(fuelFills(data.expenses), meters);
    return vehicleHealthReport({
      today,
      deadlines: data.deadlines.filter((d) => d.status === 'active').map((d) => ({ kind: d.kind, dueOn: d.due_on })),
      oil: state.oil,
      filter: state.filter,
      consumables: state.consumables,
      wearChecks: data.wearChecks.map((w) => ({
        id: w.id,
        kind: w.kind,
        date: w.performed_on,
        replaced: w.replaced,
        remainingMm: w.remaining_mm != null ? Number(w.remaining_mm) : null,
        odoKm: w.odo_km != null ? effectiveOdo({ date: w.performed_on, odoKm: w.odo_km }, meters) : null,
      })),
      fuelTrend: fuelEconomyTrend(segments),
      wearPace: { readings: state.readings, annualKmEstimate: vehicle.annual_km_estimate, distanceUnit: vehicleUnit(vehicle) },
    });
  }, [data, state, today, vehicle]);

  const needsLook = report.items.filter((i) => i.level === 'attention' || i.level === 'soon');
  const others = report.items.filter((i) => i.level !== 'attention' && i.level !== 'soon');

  const ranking = useMemo(
    () => costRanking(data.expenses.map((e) => ({ date: e.spent_on, amountYen: e.amount_yen, category: e.category })), today),
    [data.expenses, today],
  );
  const history = useMemo(() => maintenanceHistory(data), [data]);
  const certificate = useVehicleCertificate(vehicle);
  const maker = findMakerRecallLink(certificate.data?.maker, vehicle.name);
  const makerLinks = orderedMakerRecallLinks(maker);
  const role = useVehicleRole(vehicle);
  const identity = certificate.data ? { modelCode: certificate.data.modelCode ?? null, chassisNumber: certificate.data.chassisNumber ?? null } : null;

  const share = async () => {
    setBusy(true);
    try {
      const html = maintenanceHistoryHtml({ vehicleName: vehicle.name, unit: vehicleUnit(vehicle), entries: history, createdOn: today, includeAmounts });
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
        <AppText variant="heading">愛車の健康診断</AppText>
        <AppText>{report.summary}</AppText>
        <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
          <Badge label={`確かめて ${report.counts.attention}`} tone={report.counts.attention > 0 ? 'danger' : 'neutral'} />
          <Badge label={`もうすぐ ${report.counts.soon}`} tone={report.counts.soon > 0 ? 'caution' : 'neutral'} />
          <Badge label={`問題なし ${report.counts.ok}`} tone={report.counts.ok > 0 ? 'good' : 'neutral'} />
          <Badge label={`記録なし ${report.counts.unknown}`} tone="neutral" />
        </View>
        <AppText variant="caption">記録から計算した目安です。気になるときは整備工場で点検を。</AppText>
      </Card>

      {/* 確かめたい・もうすぐの項目だけ開いて出し、問題なし・記録なしはまとめて畳む */}
      {needsLook.map((item) => (
        <HealthItemCard key={`${item.area}-${item.label}`} item={item} />
      ))}
      {others.length > 0 && (
        <Card>
          <Disclosure title="問題なし・記録なし" summary={`${others.length}件`}>
            {others.map((item, i) => (
              <View key={`${item.area}-${item.label}`} style={{ gap: 4 }}>
                {i > 0 && <Divider />}
                <HealthItemBody item={item} />
              </View>
            ))}
          </Disclosure>
        </Card>
      )}
      <Button title="記録する" variant="secondary" onPress={() => router.push('/records/new')} />

      <SectionTitle>このクルマのリコール・改善対策</SectionTitle>
      <Card>
        <RecallMatches vehicleId={vehicle.id} identity={identity} canEdit={role === 'owner' || role === 'editor'} />
      </Card>

      <SectionTitle>リコール・改善対策を調べる</SectionTitle>
      <Card>
        <AppText variant="caption">車台番号を入れて対象か調べられます（イジログからは送りません）</AppText>
        {/* このクルマのメーカーが分かればそれだけを出し、ほかのメーカーはふだん閉じる */}
        {maker && makerLinks[0] && (
          <Button title={`${makerLinks[0].label}で調べる`} icon="open-outline" variant="primary" onPress={() => openUrl(makerLinks[0].url)} />
        )}
        <Button title={MLIT_RECALL_SEARCH.label} icon="open-outline" variant="secondary" onPress={() => openUrl(MLIT_RECALL_SEARCH.url)} />
        <Divider />
        <Disclosure title={maker ? 'ほかのメーカーで調べる' : 'メーカーのサイトで調べる'} summary={`${makerLinks.length - (maker ? 1 : 0)}社`}>
          {makerLinks.slice(maker ? 1 : 0).map((m) => (
            <Button key={m.label} title={`${m.label}で調べる`} icon="open-outline" variant="secondary" onPress={() => openUrl(m.url)} />
          ))}
        </Disclosure>
      </Card>

      <SectionTitle>支出ランキング（直近12か月）</SectionTitle>
      <Card>
        {ranking.items.length === 0 ? (
          <AppText variant="caption">直近12か月の支出はまだありません。</AppText>
        ) : (
          <Disclosure
            title={`1位 ${EXPENSE_CATEGORY_LABELS[ranking.items[0].category]}`}
            summary={`合計 ${yen(ranking.totalYen)}`}
          >
            <AppText variant="caption">{`${fullDate(ranking.from)} 〜 ${fullDate(ranking.to)}`}</AppText>
            {ranking.items.map((r) => (
              <View key={r.category} style={{ gap: 4 }}>
                <Divider />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <Num size={18} style={{ width: 28 }}>{`${r.rank}`}</Num>
                  <View style={{ flex: 1 }}>
                    <AppText>{EXPENSE_CATEGORY_LABELS[r.category]}</AppText>
                    <AppText variant="caption">
                      {`${r.count}件・${Math.round(r.ratio * 100)}%`}
                      {r.previousYen != null ? `・前の12か月 ${yen(r.previousYen)}` : ''}
                    </AppText>
                  </View>
                  <Num>{yen(r.totalYen)}</Num>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.track, marginLeft: 28 + spacing.sm }}>
                  <View style={{ width: `${Math.round(r.ratio * 100)}%`, height: 6, borderRadius: 3, backgroundColor: colors.accent }} />
                </View>
              </View>
            ))}
          </Disclosure>
        )}
      </Card>

      <SectionTitle>整備履歴を PDF で共有</SectionTitle>
      <Card>
        <AppText variant="caption">{`整備の記録 ${history.length}件を PDF に。ナンバー・名義は入れず、端末の中で作ります。`}</AppText>
        <ToggleRow title="金額を入れる" value={includeAmounts} onChange={setIncludeAmounts} />
        <Button title="PDF を作って共有する" onPress={share} loading={busy} disabled={busy} />
      </Card>
    </Screen>
  );
}

type HealthItem = ReturnType<typeof vehicleHealthReport>['items'][number];

function HealthItemBody({ item }: { item: HealthItem }) {
  return (
    <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <AppText variant="label">{HEALTH_AREA_LABELS[item.area]}</AppText>
          <AppText variant="heading">{item.label}</AppText>
        </View>
        <Badge label={HEALTH_LEVEL_LABELS[item.level]} tone={LEVEL_TONE[item.level]} />
      </View>
      <AppText variant="caption">
        {item.message}
        {item.dueOn ? `（${fullDate(item.dueOn)}）` : ''}
      </AppText>
    </>
  );
}

function HealthItemCard({ item }: { item: HealthItem }) {
  return (
    <Card style={{ gap: 4 }}>
      <HealthItemBody item={item} />
    </Card>
  );
}
