import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { FREE_VEHICLE_LIMIT } from '@domain/billing.ts';
import { DEFAULT_FILTER_INTERVAL, DEFAULT_OIL_INTERVAL } from '@domain/service.ts';
import { distanceUnitLabel, toKm, type DistanceUnit } from '@domain/units.ts';
import { USE_PURPOSE_LABELS, USE_PURPOSES, type UsePurpose } from '@shared/db-mapping.ts';
import { EMPTY_CERTIFICATE, type VehicleCertificate } from '@domain/vehicle-certificate.ts';
import type { CertificateDraft } from '@shared/certificate-draft.ts';
import { chooseCertificatePhotoSource, readCertificatePhoto } from '../lib/certificate-photo';
import { createVehicle, saveVehicleCertificate } from '../lib/data';
import { km, number, parseInteger } from '../lib/format';
import { AppText, Button, Card, ChoiceChips, DateField, Disclosure, Field, Notice, Segmented } from './ui';
import { alertError, errorMessage } from '../lib/alerts';
import { describeError } from '../lib/error-codes';

/** 年間走行距離の選択肢（メーターの単位の値）。mile は km の選択肢に近いきりのよい値 */
const ANNUAL_PRESETS: Record<DistanceUnit, { values: number[]; initial: number }> = {
  km: { values: [3000, 5000, 8000, 10000, 15000], initial: 8000 },
  mile: { values: [2000, 3000, 5000, 6000, 9000], initial: 5000 },
};
export const DISTANCE_UNIT_OPTIONS: { value: DistanceUnit; label: string }[] = [
  { value: 'km', label: 'km' },
  { value: 'mile', label: 'mile（マイル）' },
];

/** 読み取れなかった項目を null にして、車検証の形にそろえる */
function withEmptyFields(draft: CertificateDraft): VehicleCertificate {
  const cert = { ...EMPTY_CERTIFICATE } as Record<string, unknown>;
  for (const [k, v] of Object.entries(draft)) if (v != null) cert[k] = v;
  return cert as unknown as VehicleCertificate;
}

/**
 * 車両の登録。初回設定と「車両を追加」で同じものを使う。
 * 1分以内で終わる量に絞る（周期は既定値で始め、あとから設定で変えられる）
 */
export function VehicleForm({
  submitTitle,
  onCreated,
  allowCertificatePhoto = true,
  defaultUnit = 'km',
}: {
  submitTitle: string;
  onCreated: (vehicleId: string) => Promise<void>;
  /** 車検証の写真から入れる欄を出すか（任意の入力。出しても登録の手間は増えない） */
  allowCertificatePhoto?: boolean;
  /** 最初に選んでおく距離の単位（2台目以降は、いま表示しているクルマの単位） */
  defaultUnit?: DistanceUnit;
}) {
  const [name, setName] = useState('');
  const [plate, setPlate] = useState('');
  const [unit, setUnit] = useState<DistanceUnit>(defaultUnit);
  const [odo, setOdo] = useState('');
  const [annual, setAnnual] = useState<number | null>(ANNUAL_PRESETS[defaultUnit].initial);
  const [shaken, setShaken] = useState<string | null>(null);
  const [insurance, setInsurance] = useState<string | null>(null);
  const [usePurpose, setUsePurpose] = useState<UsePurpose | null>(null);
  const [busy, setBusy] = useState(false);
  // 車検証の写真から読み取った内容（任意）。登録したあと、その車両の車検証として保存する
  const [certificate, setCertificate] = useState<CertificateDraft | null>(null);
  const [reading, setReading] = useState(false);
  const [certNotice, setCertNotice] = useState<string | null>(null);

  const odoInput = parseInteger(odo);
  const odoKm = odoInput == null ? null : toKm(odoInput, unit);
  const valid = name.trim().length > 0 && odoKm != null && Number.isFinite(odoKm) && odoKm <= 2_000_000 && annual != null;
  const changeUnit = (u: DistanceUnit) => {
    setUnit(u);
    setAnnual(ANNUAL_PRESETS[u].initial);
  };

  /** 車検証の写真から、ナンバー・車検満了日（と車名が空ならメーカー名）を入れる。ほかの項目は登録のときに保存する */
  const readCertificate = async (source: 'camera' | 'library') => {
    try {
      const d = await readCertificatePhoto(source, () => setReading(true));
      if (!d) return;
      const count = Object.values(d).filter((v) => v != null).length;
      if (count === 0) {
        setCertNotice('読み取れる内容がありませんでした。明るい場所で、車検証の全体が写るように撮り直してください。写真を使わずに、このまま入力しても登録できます。');
        return;
      }
      const filled: string[] = [];
      if (d.registrationNumber && !plate.trim()) {
        setPlate(d.registrationNumber.slice(0, 30));
        filled.push('ナンバー');
      }
      if (d.expiresOn) {
        setShaken(d.expiresOn);
        filled.push('車検満了日');
      }
      if (d.maker && !name.trim()) {
        setName(d.maker.slice(0, 50));
        filled.push('車名（メーカー名。車種名に直せます）');
      }
      setCertificate(d);
      setCertNotice(
        `${count}項目を読み取りました。${filled.length > 0 ? `${filled.join('・')}を入れました。` : ''}車検証と見比べて、違うところを直してください。排気量・重さなどは、登録すると「設定 → 車検証」に入り、自動車税・重量税の計算に使います。`,
      );
    } catch (e) {
      alertError('読み取れませんでした', e);
    } finally {
      setReading(false);
    }
  };

  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      const vehicle = await createVehicle({
        name: name.trim(),
        distanceUnit: unit,
        plateNumber: plate.trim() || null,
        odoKm: odoKm!,
        annualKmEstimate: toKm(annual!, unit),
        shakenDueOn: shaken,
        insuranceDueOn: insurance,
        usePurpose,
        oilIntervalKm: DEFAULT_OIL_INTERVAL.km!,
        oilIntervalMonths: DEFAULT_OIL_INTERVAL.months!,
        filterIntervalKm: DEFAULT_FILTER_INTERVAL.km!,
        filterIntervalMonths: DEFAULT_FILTER_INTERVAL.months!,
      });
      if (certificate) {
        // 車検証は任意。保存できなくても車両の登録は済んでいるので、知らせて先へ進む（あとから「設定 → 車検証」で入れ直せる）
        try {
          await saveVehicleCertificate(
            { id: vehicle.id, plate_number: plate.trim() || null },
            withEmptyFields(certificate),
            shaken,
          );
        } catch (e) {
          alertError('車検証の内容を保存できませんでした', e);
        }
      }
      await onCreated(vehicle.id);
    } catch (e) {
      const message = errorMessage(e);
      if (message.includes('vehicle_limit_reached')) {
        Alert.alert('登録できる台数の上限です', `${FREE_VEHICLE_LIMIT + 1}台目からは複数台プランで登録できます。`, [
          { text: '閉じる', style: 'cancel' },
          { text: 'プランを見る', onPress: () => router.push('/plan') },
        ]);
      } else {
        Alert.alert('登録できませんでした', describeError(e));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {allowCertificatePhoto && (
        <Card>
          <AppText variant="label">車検証の写真から入れる（任意）</AppText>
          <AppText variant="caption">ナンバー・満了日などを入れます（写真なしでも登録できます）</AppText>
          <Button title={certificate ? '車検証を読み取り直す' : '車検証を写真で読み取る'} variant="secondary" loading={reading} onPress={() => chooseCertificatePhotoSource(readCertificate)} />
          {certNotice && <Notice title="読み取った内容を確認してください">{certNotice}</Notice>}
        </Card>
      )}
      <Card>
        <Field label="車名" value={name} onChangeText={setName} placeholder="例：N-BOX" maxLength={50} />
        <Field label="ナンバー（任意）" value={plate} onChangeText={setPlate} placeholder="例：品川 500 あ 12-34" maxLength={30} />
        <Field
          label="現在の走行距離（ODO）"
          value={odo}
          onChangeText={setOdo}
          keyboardType="number-pad"
          suffix={distanceUnitLabel(unit)}
          placeholder="例：41200"
        />
      </Card>
      <Card>
        <DateField label="車検満了日（任意）" value={shaken} onChange={setShaken} optional />
        <DateField label="自動車保険の満期日（任意）" value={insurance} onChange={setInsurance} optional />
      </Card>
      {/* 最初の値のままで困らない項目は畳む（初回の画面を短くするため。社内資料/使い続けてもらう工夫の案_20270101.md 案 3） */}
      <Card>
        <Disclosure title="ほかの項目（任意）" summary={`${distanceUnitLabel(unit)}・年${number(annual ?? ANNUAL_PRESETS[unit].initial)}${distanceUnitLabel(unit)}`}>
          <AppText variant="label">メーターの単位</AppText>
          <Segmented options={DISTANCE_UNIT_OPTIONS} value={unit} onChange={changeUnit} />
          <AppText variant="label">1年間に走る距離の目安</AppText>
          <AppText variant="caption">
            オイル交換の時期の予想に使います。走行距離の記録が2件以上たまると、実際のペースで予想します。エンジンオイル交換の周期は{km(DEFAULT_OIL_INTERVAL.km!, unit)}・{DEFAULT_OIL_INTERVAL.months}か月、オイルフィルターは
            {km(DEFAULT_FILTER_INTERVAL.km!, unit)}・{DEFAULT_FILTER_INTERVAL.months}か月で始めます。設定の「車両情報と周期」で変えられます。
          </AppText>
          <ChoiceChips
            options={ANNUAL_PRESETS[unit].values.map((v) => ({ value: v, label: `${number(v)}${distanceUnitLabel(unit)}` }))}
            value={annual}
            onChange={setAnnual}
          />
          <AppText variant="label">使い方</AppText>
          <ChoiceChips
            options={USE_PURPOSES.map((v) => ({ value: v, label: USE_PURPOSE_LABELS[v] }))}
            value={usePurpose}
            onChange={(v) => setUsePurpose(usePurpose === v ? null : v)}
          />
        </Disclosure>
        <AppText variant="caption">ほかの項目は、あとから設定で入れられます</AppText>
      </Card>
      <Button title={submitTitle} disabled={!valid} loading={busy} onPress={submit} />
    </>
  );
}
