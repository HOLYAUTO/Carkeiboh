import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import type { Drivetrain, IntervalSource, Transmission } from '@domain/consumables.ts';
import { DEFAULT_FILTER_INTERVAL, OIL_INTERVAL_KM_CHOICES, OIL_INTERVAL_MONTH_CHOICES } from '@domain/service.ts';
import {
  ACQUISITION_TYPE_LABELS,
  ACQUISITION_TYPES,
  USE_PURPOSE_LABELS,
  USE_PURPOSES,
  type AcquisitionType,
  type UsePurpose,
} from '@shared/db-mapping.ts';
import { distanceUnitLabel, fromKm, toKm, type DistanceUnit } from '@domain/units.ts';
import { AppText, Button, Card, ChoiceChips, DateField, Disclosure, Field, QueryFallback, Screen, SectionTitle, Segmented } from '../../components/ui';
import { INTERVAL_SOURCE_LABELS } from '../../lib/consumable-format';
import { DISTANCE_UNIT_OPTIONS } from '../../components/VehicleForm';
import { updateVehicle, useInvalidate, useVehicleBundle, vehicleUnit, type VehicleRow } from '../../lib/data';
import { km, number, parseDecimal, parseInteger } from '../../lib/format';
import { alertError } from '../../lib/alerts';
import { withCode } from '../../lib/error-codes';
import { pickPhotos } from '../../lib/photo';
import { parseTirePressureLabel } from '../../lib/tire-label';
import { recognizeTextOnDevice } from '../../../modules/ijilog-ocr';

const USE_PURPOSE_OPTIONS = USE_PURPOSES.map((v) => ({ value: v, label: USE_PURPOSE_LABELS[v] }));
const ACQUISITION_OPTIONS = ACQUISITION_TYPES.map((v) => ({ value: v, label: ACQUISITION_TYPE_LABELS[v] }));
const TRANSMISSION_OPTIONS: { value: Transmission; label: string }[] = [
  { value: 'at', label: 'AT' },
  { value: 'cvt', label: 'CVT' },
  { value: 'mt', label: 'MT' },
  { value: 'other', label: 'その他' },
];
const DRIVETRAIN_OPTIONS: { value: Drivetrain; label: string }[] = [
  { value: '2wd', label: '2WD' },
  { value: '4wd', label: '4WD' },
];
const SOURCE_OPTIONS: { value: IntervalSource; label: string }[] = [
  { value: 'maker', label: INTERVAL_SOURCE_LABELS.maker },
  { value: 'user', label: INTERVAL_SOURCE_LABELS.user },
];

/** 選んでいるものをもう一度押したら選択を外す（任意の項目のため） */
function toggle<T>(current: T | null, next: T): T | null {
  return current === next ? null : next;
}

export default function VehicleSettings() {
  const { bundle } = useVehicleBundle();
  if (!bundle.isSuccess) return <QueryFallback queries={[bundle]} />;
  return <VehicleSettingsForm vehicle={bundle.data.vehicle} />;
}

function VehicleSettingsForm({ vehicle }: { vehicle: VehicleRow }) {
  const invalidate = useInvalidate();
  const [name, setName] = useState(vehicle.name);
  const [plate, setPlate] = useState(vehicle.plate_number ?? '');
  // 距離の入力欄はメーターの単位で見せ、保存するときに km に直す
  const [unit, setUnit] = useState<DistanceUnit>(vehicleUnit(vehicle));
  const shown = (value: number | null) => (value != null ? String(fromKm(value, unit)) : '');
  const [annual, setAnnual] = useState(shown(vehicle.annual_km_estimate));
  const [oilKm, setOilKm] = useState(shown(vehicle.oil_interval_km));
  const [oilMonths, setOilMonths] = useState<number | null>(vehicle.oil_interval_months);
  const [filterKm, setFilterKm] = useState(shown(vehicle.filter_interval_km));
  const [filterMonths, setFilterMonths] = useState(vehicle.filter_interval_months != null ? String(vehicle.filter_interval_months) : '');
  // 使い方・契約・仕様（すべて任意）
  const [usePurpose, setUsePurpose] = useState<UsePurpose | null>(vehicle.use_purpose ?? null);
  const [acquisition, setAcquisition] = useState<AcquisitionType | null>(vehicle.acquisition_type ?? null);
  const [depreciation, setDepreciation] = useState(vehicle.depreciation_note ?? '');
  const [transmission, setTransmission] = useState<Transmission | null>(vehicle.transmission ?? null);
  const [drivetrain, setDrivetrain] = useState<Drivetrain | null>(vehicle.drivetrain ?? null);
  const [pressureFront, setPressureFront] = useState(vehicle.tire_pressure_front_kpa != null ? String(vehicle.tire_pressure_front_kpa) : '');
  const [pressureRear, setPressureRear] = useState(vehicle.tire_pressure_rear_kpa != null ? String(vehicle.tire_pressure_rear_kpa) : '');
  const [oilSpec, setOilSpec] = useState(vehicle.oil_spec ?? '');
  const [oilViscosity, setOilViscosity] = useState(vehicle.oil_viscosity ?? '');
  const [oilCapacity, setOilCapacity] = useState(vehicle.oil_capacity_l != null ? String(Number(vehicle.oil_capacity_l)) : '');
  const [oilSource, setOilSource] = useState<IntervalSource | null>(vehicle.oil_interval_source ?? null);
  const [filterSource, setFilterSource] = useState<IntervalSource | null>(vehicle.filter_interval_source ?? null);
  const [purchasedOn, setPurchasedOn] = useState<string | null>(vehicle.purchased_on ?? null);
  const [purchasePrice, setPurchasePrice] = useState(vehicle.purchase_price_yen != null ? String(vehicle.purchase_price_yen) : '');
  const [soldOn, setSoldOn] = useState<string | null>(vehicle.sold_on ?? null);
  const [salePrice, setSalePrice] = useState(vehicle.sale_price_yen != null ? String(vehicle.sale_price_yen) : '');
  const [busy, setBusy] = useState(false);
  const [readingLabel, setReadingLabel] = useState(false);

  /** 指定空気圧のラベルを撮り、端末の中だけで文字を読む（写真はサーバーに送らず、保存もしない） */
  const readLabel = async () => {
    const [photo] = await pickPhotos('camera', { maxSide: 2000 });
    if (!photo) return;
    setReadingLabel(true);
    try {
      const lines = await recognizeTextOnDevice(photo.uri);
      const label = lines ? parseTirePressureLabel(lines) : null;
      if (!label) {
        Alert.alert(
          '読み取れませんでした',
          withCode('明るいところで、ラベル全体がまっすぐ写るように撮り直してください。読めないときは数字を入れてください。', 'IJ-OCR-001'),
        );
        return;
      }
      setPressureFront(String(label.frontKpa));
      setPressureRear(String(label.rearKpa));
      Alert.alert('読み取りました', `前輪 ${label.frontKpa}kPa・後輪 ${label.rearKpa}kPa を入れました。ラベルと同じか確かめてから保存してください。`);
    } finally {
      setReadingLabel(false);
    }
  };

  const inKm = (text: string) => {
    const n = parseInteger(text);
    return n == null ? null : toKm(n, unit);
  };
  const annualKm = inKm(annual);
  const oilKmN = inKm(oilKm);
  const filterKmN = inKm(filterKm);
  /** 単位を切り替えたら、入力中の値も新しい単位に直す（同じ距離のまま） */
  const changeUnit = (next: DistanceUnit) => {
    const convert = (text: string) => {
      const n = parseInteger(text);
      return n == null || !Number.isFinite(n) ? text : String(fromKm(toKm(n, unit), next));
    };
    setAnnual(convert(annual));
    setOilKm(convert(oilKm));
    setFilterKm(convert(filterKm));
    setUnit(next);
  };
  const unitLabel = distanceUnitLabel(unit);
  const filterMonthsN = parseInteger(filterMonths);
  const inRange = (v: number | null, min: number, max: number) => v == null || (Number.isFinite(v) && v >= min && v <= max);
  const frontN = parseInteger(pressureFront);
  const rearN = parseInteger(pressureRear);
  const capacityN = oilCapacity.trim() ? parseDecimal(oilCapacity, 1) : null;
  const purchaseN = parseInteger(purchasePrice);
  const saleN = parseInteger(salePrice);
  // 閉じた欄に誤りがあると保存できない理由が見えないので、欄ごとに確かめ、誤りのある欄は開いたままにする
  const pressureOk = inRange(frontN, 100, 900) && inRange(rearN, 100, 900);
  const capacityOk = oilCapacity.trim() === '' || (capacityN != null && capacityN > 0 && capacityN <= 50);
  const moneyOk = inRange(purchaseN, 0, 999999999) && inRange(saleN, 0, 999999999);
  const filterOk = inRange(filterKmN, 500, 100000) && inRange(filterMonthsN, 1, 60) && (filterKmN != null || filterMonthsN != null);
  const profileValid = pressureOk && capacityOk && moneyOk;
  const valid =
    profileValid &&
    name.trim().length > 0 &&
    annualKm != null && inRange(annualKm, 0, 200000) &&
    inRange(oilKmN, 500, 50000) && (oilKmN != null || oilMonths != null) &&
    filterOk;

  const save = async () => {
    setBusy(true);
    try {
      await updateVehicle(vehicle.id, {
        name: name.trim(),
        plate_number: plate.trim() || null,
        distance_unit: unit,
        annual_km_estimate: annualKm!,
        oil_interval_km: oilKmN,
        oil_interval_months: oilMonths,
        filter_interval_km: filterKmN,
        filter_interval_months: filterMonthsN,
        use_purpose: usePurpose,
        acquisition_type: acquisition,
        depreciation_note: depreciation.trim() || null,
        transmission,
        drivetrain,
        tire_pressure_front_kpa: frontN,
        tire_pressure_rear_kpa: rearN,
        oil_spec: oilSpec.trim() || null,
        oil_viscosity: oilViscosity.trim() || null,
        oil_capacity_l: capacityN,
        oil_interval_source: oilSource,
        filter_interval_source: filterSource,
        purchased_on: purchasedOn,
        purchase_price_yen: purchaseN,
        sold_on: soldOn,
        sale_price_yen: saleN,
      });
      await invalidate();
      router.back();
    } catch (e) {
      alertError('保存できませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Field label="車名" value={name} onChangeText={setName} maxLength={50} />
        <Field label="ナンバー（任意）" value={plate} onChangeText={setPlate} maxLength={30} />
        <Field label="年間走行距離の目安" value={annual} onChangeText={setAnnual} keyboardType="number-pad" suffix={unitLabel} hint="走行距離の記録が2件以上たまるまで、ペースの計算に使います。" />
      </Card>

      <SectionTitle>メーターの単位</SectionTitle>
      <Card>
        <Segmented options={DISTANCE_UNIT_OPTIONS} value={unit} onChange={changeUnit} />
        <AppText variant="caption">これまでの記録は換算して表示します（燃費は km/L のまま）</AppText>
      </Card>

      <SectionTitle>オイルの周期</SectionTitle>
      <Card>
        <AppText variant="label">距離</AppText>
        {/* 選択肢は km のきりのよい値なので、mile のときは入力欄だけにする */}
        {unit === 'km' && <ChoiceChips options={OIL_INTERVAL_KM_CHOICES.map((v) => ({ value: v, label: `${number(v)}km` }))} value={oilKmN} onChange={(v) => setOilKm(String(v))} />}
        <Field label={unit === 'km' ? '距離を入力（任意の値）' : '距離'} value={oilKm} onChangeText={setOilKm} keyboardType="number-pad" suffix={unitLabel} />
        <AppText variant="label">期間</AppText>
        <ChoiceChips options={OIL_INTERVAL_MONTH_CHOICES.map((v) => ({ value: v, label: `${v}か月` }))} value={oilMonths} onChange={setOilMonths} />
        <AppText variant="caption">距離と期間の早い方を次回の目安にします。</AppText>
        <AppText variant="label">この周期は</AppText>
        <ChoiceChips options={SOURCE_OPTIONS} value={oilSource} onChange={(v) => setOilSource(toggle(oilSource, v))} />
      </Card>

      {/* ここから下の任意の欄は、ふだん閉じる（入力した値は画面が持つので、閉じても消えない） */}
      <Card>
        <Disclosure heading title="オイルの適合" forceOpen={!capacityOk} summary={[oilViscosity.trim(), oilCapacity.trim() && `${oilCapacity.trim()}L`].filter(Boolean).join('・') || '未入力'}>
          <AppText variant="caption">取扱説明書か整備工場で確かめた値を（アプリは推測しません）</AppText>
          <Field label="規格（任意）" value={oilSpec} onChangeText={setOilSpec} maxLength={60} placeholder="例：API SP / ILSAC GF-6A、ACEA C3、メーカー規格" />
          <Field label="粘度（SAE、任意）" value={oilViscosity} onChangeText={setOilViscosity} maxLength={20} placeholder="例：0W-20" />
          <Field label="交換量（任意）" value={oilCapacity} onChangeText={setOilCapacity} keyboardType="decimal-pad" suffix="L" hint="フィルターも交換するときの量か、しないときの量かも確かめてください。" />
        </Disclosure>
      </Card>

      <Card>
        <Disclosure heading title="オイルフィルターの周期" forceOpen={!filterOk} summary={filterKm.trim() ? `${filterKm.trim()}${unitLabel}` : undefined}>
          <Field label="距離" value={filterKm} onChangeText={setFilterKm} keyboardType="number-pad" suffix={unitLabel} hint={`既定は ${km(DEFAULT_FILTER_INTERVAL.km!, unit)} です。`} />
          <Field label="期間（任意）" value={filterMonths} onChangeText={setFilterMonths} keyboardType="number-pad" suffix="か月" />
          <AppText variant="label">この周期は</AppText>
          <ChoiceChips options={SOURCE_OPTIONS} value={filterSource} onChange={(v) => setFilterSource(toggle(filterSource, v))} />
        </Disclosure>
      </Card>

      <Card>
        <Disclosure heading title="使い方と契約">
          <AppText variant="label">使用用途（任意）</AppText>
          <ChoiceChips options={USE_PURPOSE_OPTIONS} value={usePurpose} onChange={(v) => setUsePurpose(toggle(usePurpose, v))} />
          <AppText variant="caption">ふだんの使い方（車検証の用途とは別）</AppText>
          <AppText variant="label">取得・契約の形（任意）</AppText>
          <ChoiceChips options={ACQUISITION_OPTIONS} value={acquisition} onChange={(v) => setAcquisition(toggle(acquisition, v))} />
          <Field label="減価償却の状態（任意）" value={depreciation} onChangeText={setDepreciation} maxLength={100} placeholder="例：2028年まで償却中" />
        </Disclosure>
      </Card>

      <Card>
        <Disclosure heading title="購入と売却" forceOpen={!moneyOk} summary={purchasePrice.trim() ? `購入 ${purchasePrice.trim()}円` : '未入力'}>
          <DateField label="購入した日（任意）" value={purchasedOn} onChange={setPurchasedOn} optional />
          <Field label="購入額（任意）" value={purchasePrice} onChangeText={setPurchasePrice} keyboardType="number-pad" suffix="円" hint="諸費用込みの支払総額など。トータルコストに使います。" />
          <DateField label="売却した日（任意）" value={soldOn} onChange={setSoldOn} optional />
          <Field label="売却額（任意）" value={salePrice} onChangeText={setSalePrice} keyboardType="number-pad" suffix="円" />
        </Disclosure>
      </Card>

      <Card>
        <Disclosure heading title="クルマの仕様" forceOpen={!pressureOk} summary={[pressureFront.trim() && `前 ${pressureFront.trim()}kPa`, pressureRear.trim() && `後 ${pressureRear.trim()}kPa`].filter(Boolean).join('・') || undefined}>
          <AppText variant="label">変速機（任意）</AppText>
          <ChoiceChips options={TRANSMISSION_OPTIONS} value={transmission} onChange={(v) => setTransmission(toggle(transmission, v))} />
          <AppText variant="label">駆動方式（任意）</AppText>
          <ChoiceChips options={DRIVETRAIN_OPTIONS} value={drivetrain} onChange={(v) => setDrivetrain(toggle(drivetrain, v))} />
          <AppText variant="caption">消耗品の一覧に、クルマに合う品目を出すのに使います</AppText>
          <Button title="ラベルを撮って読み取る" variant="secondary" icon="camera-outline" loading={readingLabel} onPress={readLabel} />
          <Field label="指定空気圧・前輪（任意）" value={pressureFront} onChangeText={setPressureFront} keyboardType="number-pad" suffix="kPa" />
          <Field label="指定空気圧・後輪（任意）" value={pressureRear} onChangeText={setPressureRear} keyboardType="number-pad" suffix="kPa" hint="運転席のドアの開口部のラベルの値です。測った値は「消耗品・空気圧」に記録します。" />
        </Disclosure>
      </Card>

      <SectionTitle>車検証</SectionTitle>
      <Card>
        <AppText variant="caption">入れると自動車税・重量税を自動で計算します（写真で読み取れます）</AppText>
        <Button title="車検証の内容を見る・入れる" variant="secondary" onPress={() => router.push('/settings/certificate')} />
      </Card>

      <Button title="保存する" disabled={!valid} loading={busy} onPress={save} />
      <Button title="このクルマを手放す（乗り換え・廃車）" variant="destructive" disabled={busy} onPress={() => router.push('/vehicles/release')} />
    </Screen>
  );
}
