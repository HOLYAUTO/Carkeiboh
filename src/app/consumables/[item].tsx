import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { CONSUMABLE_NOTES, DEFAULT_CONSUMABLE_INTERVALS, isConsumableItem, type ConsumableAction, type ConsumableState, type IntervalSource } from '@domain/consumables.ts';
import { distanceUnitLabel, fromKm, toKm, type DistanceUnit } from '@domain/units.ts';
import { AppText, Button, Card, DateField, Disclosure, Divider, ErrorView, Field, QueryFallback, Screen, SectionTitle, Segmented, ToggleRow } from '../../components/ui';
import {
  deleteConsumableRecord,
  saveConsumableRecord,
  saveConsumableSetting,
  todayJst,
  useInvalidate,
  useVehicleBundle,
  vehicleUnit,
  type ConsumableRecordRow,
  type VehicleRow,
} from '../../lib/data';
import { alertError, confirmDestructive } from '../../lib/alerts';
import { consumableStatus, INTERVAL_SOURCE_LABELS, intervalText } from '../../lib/consumable-format';
import { fullDate, km, parseInteger } from '../../lib/format';
import { spacing } from '../../theme';

const ACTION_OPTIONS: { value: ConsumableAction; label: string }[] = [
  { value: 'replaced', label: '交換した' },
  { value: 'checked', label: '点検・補充した' },
];
const SOURCE_OPTIONS: { value: IntervalSource; label: string }[] = [
  { value: 'maker', label: INTERVAL_SOURCE_LABELS.maker },
  { value: 'user', label: INTERVAL_SOURCE_LABELS.user },
];

export default function ConsumableDetail() {
  const { item } = useLocalSearchParams<{ item: string }>();
  const { bundle } = useVehicleBundle();
  if (!bundle.isSuccess) return <QueryFallback queries={[bundle]} />;
  const state = isConsumableItem(item) ? bundle.data.state.consumables.find((c) => c.item === item) : undefined;
  if (!state) return <ErrorView message="この品目は見つかりませんでした。一覧から開き直してください。" code="IJ-NAV-001" />;
  const records = bundle.data.consumableRecords.filter((r) => r.item === state.item);
  return <ConsumableDetailBody key={state.item} state={state} vehicle={bundle.data.vehicle} records={records} />;
}

function ConsumableDetailBody({ state, vehicle, records }: { state: ConsumableState; vehicle: VehicleRow; records: ConsumableRecordRow[] }) {
  const unit = vehicleUnit(vehicle);
  return (
    <Screen>
      <Card>
        <AppText variant="heading">{state.label}</AppText>
        <AppText>{consumableStatus(state, unit)}</AppText>
        <AppText variant="caption">{intervalText(state.interval, state.source, unit)}</AppText>
        {/* 予定距離・推定の注意・品目ごとの補足は、ふだん閉じておく */}
        <Disclosure title="くわしく">
          {state.forecast?.dueOdoKm != null && (
            <AppText variant="caption">予定距離 {km(state.forecast.dueOdoKm, unit)}（推定の現在値 {km(state.forecast.estimatedOdoKm, unit)}）</AppText>
          )}
          <AppText variant="caption">推定は記録と走行ペースからの見込みで、実際の状態を測ったものではありません。</AppText>
          {CONSUMABLE_NOTES[state.item] && <AppText variant="caption">{CONSUMABLE_NOTES[state.item]}</AppText>}
        </Disclosure>
      </Card>
      <RecordCard state={state} vehicle={vehicle} unit={unit} />
      <SettingCard state={state} vehicle={vehicle} unit={unit} />
      {records.length > 0 && <History records={records} unit={unit} />}
    </Screen>
  );
}

function RecordCard({ state, vehicle, unit }: { state: ConsumableState; vehicle: VehicleRow; unit: DistanceUnit }) {
  const invalidate = useInvalidate();
  const isTire = state.item === 'tire_pressure';
  const [action, setAction] = useState<ConsumableAction>(isTire ? 'checked' : 'replaced');
  const [date, setDate] = useState<string | null>(todayJst());
  const [odo, setOdo] = useState('');
  const [front, setFront] = useState('');
  const [rear, setRear] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const odoN = parseInteger(odo);
  const frontN = parseInteger(front);
  const rearN = parseInteger(rear);
  const kpaOk = (v: number | null) => v == null || (Number.isFinite(v) && v >= 0 && v <= 900);
  const valid = !!date && (odoN == null || Number.isFinite(odoN)) && kpaOk(frontN) && kpaOk(rearN);

  const save = async () => {
    if (!date) return;
    setBusy(true);
    try {
      await saveConsumableRecord({
        vehicleId: vehicle.id,
        item: state.item,
        performedOn: date,
        odoKm: odoN == null ? null : toKm(odoN, unit),
        action: isTire ? 'checked' : action,
        measuredFrontKpa: isTire ? frontN : null,
        measuredRearKpa: isTire ? rearN : null,
        note: note.trim() || null,
      });
      await invalidate();
      setOdo('');
      setFront('');
      setRear('');
      setNote('');
    } catch (e) {
      alertError('記録できませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SectionTitle>記録する</SectionTitle>
      <Card>
        {!isTire && <Segmented options={ACTION_OPTIONS} value={action} onChange={setAction} />}
        <DateField label="日付" value={date} onChange={setDate} />
        <Field label="走行距離（任意）" value={odo} onChangeText={setOdo} keyboardType="number-pad" suffix={distanceUnitLabel(unit)} />
        {isTire && (
          <>
            <AppText variant="caption">
              {vehicle.tire_pressure_front_kpa != null || vehicle.tire_pressure_rear_kpa != null
                ? `指定空気圧：前 ${vehicle.tire_pressure_front_kpa ?? '—'}kPa・後 ${vehicle.tire_pressure_rear_kpa ?? '—'}kPa`
                : '指定空気圧は運転席のドアの開口部のラベルにあります'}
            </AppText>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Field label="測った値・前（任意）" value={front} onChangeText={setFront} keyboardType="number-pad" suffix="kPa" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="測った値・後（任意）" value={rear} onChangeText={setRear} keyboardType="number-pad" suffix="kPa" />
              </View>
            </View>
          </>
        )}
        <Field label="メモ（任意）" value={note} onChangeText={setNote} maxLength={200} />
        <Button title="記録する" disabled={!valid} loading={busy} onPress={save} />
      </Card>
    </>
  );
}

function SettingCard({ state, vehicle, unit }: { state: ConsumableState; vehicle: VehicleRow; unit: DistanceUnit }) {
  const invalidate = useInvalidate();
  const shown = (v: number | null) => (v != null ? String(fromKm(v, unit)) : '');
  const [intervalKm, setIntervalKm] = useState(shown(state.interval.km));
  const [months, setMonths] = useState(state.interval.months != null ? String(state.interval.months) : '');
  const [source, setSource] = useState<IntervalSource>(state.source ?? 'user');
  const [notify, setNotify] = useState(state.notify);
  const [reservedOn, setReservedOn] = useState<string | null>(state.reservedOn);
  const [busy, setBusy] = useState(false);

  const kmN = parseInteger(intervalKm);
  const monthsN = parseInteger(months);
  const kmInKm = kmN == null ? null : toKm(kmN, unit);
  const valid =
    (kmInKm == null || (Number.isFinite(kmInKm) && kmInKm >= 100 && kmInKm <= 300000)) &&
    (monthsN == null || (Number.isFinite(monthsN) && monthsN >= 1 && monthsN <= 120)) &&
    (kmInKm != null || monthsN != null);
  const defaults = DEFAULT_CONSUMABLE_INTERVALS[state.item];

  const save = async () => {
    setBusy(true);
    try {
      await saveConsumableSetting({
        vehicleId: vehicle.id,
        item: state.item,
        intervalKm: kmInKm,
        intervalMonths: monthsN,
        source,
        notify,
        reservedOn,
      });
      await invalidate();
    } catch (e) {
      alertError('保存できませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* 周期・お知らせ・予約の設定は、ふだん閉じておく */}
      <Card>
        <Disclosure heading title="周期・お知らせ・予約" summary={`${INTERVAL_SOURCE_LABELS[state.source ?? 'user']}・お知らせ${state.notify ? 'オン' : 'オフ'}`}>
          <Segmented options={SOURCE_OPTIONS} value={source} onChange={setSource} />
          <AppText variant="caption">{`既定は${intervalText(defaults, null, unit)}（車種ごとの指定ではありません）。メーカー指定は取扱説明書で確かめてください。`}</AppText>
          <Field label="距離（任意）" value={intervalKm} onChangeText={setIntervalKm} keyboardType="number-pad" suffix={distanceUnitLabel(unit)} />
          <Field label="期間（任意）" value={months} onChangeText={setMonths} keyboardType="number-pad" suffix="か月" hint="距離と期間の早い方を次の目安にします。" />
          <ToggleRow title="この品目のお知らせ" value={notify} onChange={setNotify} />
          <DateField label="整備工場に予約した日（任意）" value={reservedOn} onChange={setReservedOn} optional />
          <AppText variant="caption">予約した日まではお知らせを止めます</AppText>
          <Button title="保存する" variant="secondary" disabled={!valid} loading={busy} onPress={save} />
        </Disclosure>
      </Card>
    </>
  );
}

function History({ records, unit }: { records: ConsumableRecordRow[]; unit: DistanceUnit }) {
  const invalidate = useInvalidate();
  const remove = (r: ConsumableRecordRow) =>
    confirmDestructive({
      title: 'この記録を削除しますか',
      message: `${fullDate(r.performed_on)} の記録を削除します。`,
      confirmText: '削除する',
      errorTitle: '削除できませんでした',
      action: async () => {
        await deleteConsumableRecord(r.id);
        await invalidate();
      },
    });
  return (
    <>
      <Card>
        <Disclosure heading title="これまでの記録" summary={`${records.length}件・最新 ${fullDate(records[0].performed_on)}`}>
          {records.map((r, i) => (
            <View key={r.id} style={{ gap: spacing.xs }}>
              {i > 0 && <Divider />}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <AppText>
                    {fullDate(r.performed_on)}・{r.action === 'replaced' ? '交換' : '点検'}
                    {r.odo_km != null ? `・${km(r.odo_km, unit)}` : ''}
                  </AppText>
                  {(r.measured_front_kpa != null || r.measured_rear_kpa != null) && (
                    <AppText variant="caption">測った値：前 {r.measured_front_kpa ?? '—'}kPa・後 {r.measured_rear_kpa ?? '—'}kPa</AppText>
                  )}
                  {r.note && <AppText variant="caption">{r.note}</AppText>}
                </View>
                <Button title="削除" variant="plain" onPress={() => remove(r)} />
              </View>
            </View>
          ))}
        </Disclosure>
      </Card>
    </>
  );
}
