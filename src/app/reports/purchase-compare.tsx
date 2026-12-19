import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { COST_LINE_LABELS, estimateAnnualCost, type PurchaseCandidate } from '@domain/purchase-compare.ts';
import { POWERTRAIN_LABELS, POWERTRAINS, parseYearMonth, VEHICLE_CLASS_LABELS, VEHICLE_CLASSES, type Powertrain, type VehicleClass } from '@domain/vehicle-tax.ts';
import { vehicleTaxSpec } from '@shared/db-mapping.ts';
import { AppText, Button, Card, ChoiceChips, Disclosure, Divider, Field, Num, Screen, SectionTitle, Segmented } from '../../components/ui';
import { todayJst, useVehicle } from '../../lib/data';
import { parseDecimal, parseInteger, yen } from '../../lib/format';
import { spacing } from '../../theme';

/** 入力欄の文字のまま持つ（途中の入力を消さないため） */
interface Draft {
  name: string;
  vehicleClass: VehicleClass;
  powertrain: Powertrain;
  cc: string;
  weightKg: string;
  firstRegistered: string;
  annualKm: string;
  kmPerLiter: string;
  fuelPrice: string;
  insurance: string;
  parking: string;
  shakenService: string;
  maintenance: string;
}

const MAX_CANDIDATES = 3;

function emptyDraft(n: number, annualKm: number): Draft {
  const today = todayJst();
  return {
    name: `候補${n}`,
    vehicleClass: 'standard',
    powertrain: 'gasoline',
    cc: '',
    weightKg: '',
    firstRegistered: `${today.slice(0, 4)}/${Number(today.slice(5, 7))}`,
    annualKm: String(annualKm),
    kmPerLiter: '',
    fuelPrice: '170',
    insurance: '',
    parking: '',
    shakenService: '',
    maintenance: '',
  };
}

const num = (s: string) => {
  const n = parseDecimal(s, 1);
  return n != null && Number.isFinite(n) ? n : null;
};
const int = (s: string) => {
  const n = parseInteger(s);
  return n != null && Number.isFinite(n) ? n : null;
};

function toCandidate(d: Draft): PurchaseCandidate {
  return {
    name: d.name,
    spec: {
      vehicleClass: d.vehicleClass,
      powertrain: d.powertrain,
      displacementCc: int(d.cc),
      vehicleWeightKg: int(d.weightKg),
      firstRegisteredOn: parseYearMonth(d.firstRegistered),
    },
    annualKm: int(d.annualKm) ?? 0,
    kmPerLiter: num(d.kmPerLiter),
    fuelPriceYen: int(d.fuelPrice) ?? 0,
    insuranceYenPerYear: int(d.insurance),
    parkingYenPerMonth: int(d.parking),
    shakenServiceYen: int(d.shakenService),
    maintenanceYenPerYear: int(d.maintenance),
  };
}

/**
 * 購入前の維持費の比較（開発構想 7章）。候補のクルマの1年あたりの維持費の目安を並べる。
 * 入力は画面の中だけで持ち、保存しない（サーバーにも送らない）
 */
export default function PurchaseCompare() {
  const vehicle = useVehicle();
  const annualKm = vehicle.data?.annual_km_estimate ?? 8000;
  const [drafts, setDrafts] = useState<Draft[]>(() => [emptyDraft(1, annualKm), emptyDraft(2, annualKm)]);
  const [editing, setEditing] = useState(0);
  const today = todayJst();
  const results = useMemo(() => drafts.map((d) => estimateAnnualCost(toCandidate(d), today)), [drafts, today]);
  const d = drafts[editing];
  const set = (patch: Partial<Draft>) => setDrafts((list) => list.map((x, i) => (i === editing ? { ...x, ...patch } : x)));

  const copyCurrent = () => {
    const v = vehicle.data;
    if (!v) return;
    const spec = vehicleTaxSpec(v);
    set({
      name: `${v.name}（今のクルマ）`,
      vehicleClass: spec.vehicleClass ?? 'standard',
      powertrain: spec.powertrain ?? 'gasoline',
      cc: spec.displacementCc != null ? String(spec.displacementCc) : '',
      weightKg: spec.vehicleWeightKg != null ? String(spec.vehicleWeightKg) : '',
      firstRegistered: spec.firstRegisteredOn ? `${spec.firstRegisteredOn.slice(0, 4)}/${Number(spec.firstRegisteredOn.slice(5, 7))}` : d.firstRegistered,
    });
  };

  return (
    <Screen>
      <AppText variant="caption">候補の1年あたりの維持費を比べます（入れた値は保存しません）</AppText>

      <SectionTitle>比べた結果（1年あたり・目安）</SectionTitle>
      <Card>
        {drafts.map((x, i) => (
          <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <AppText style={{ flex: 1 }}>{x.name || `候補${i + 1}`}</AppText>
            <Num size={18}>{yen(results[i].totalYen)}</Num>
          </View>
        ))}
        <AppText variant="caption">入れていない項目は合計に入りません</AppText>
      </Card>

      <Segmented options={drafts.map((x, i) => ({ value: String(i), label: x.name.slice(0, 8) || `候補${i + 1}` }))} value={String(editing)} onChange={(v) => setEditing(Number(v))} />

      <Card style={{ gap: spacing.sm }}>
        {/* 内訳はふだん閉じ、入力欄を先に見せる */}
        <Disclosure heading title="内訳" summary={`合計 ${yen(results[editing].totalYen)}`}>
          {results[editing].lines.map((l) => (
            <View key={l.key} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <AppText variant="caption" style={{ flex: 1 }}>{`${COST_LINE_LABELS[l.key]}${l.assumed ? '（目安の値）' : ''}`}</AppText>
              <Num>{l.yen != null ? yen(l.yen) : '—'}</Num>
            </View>
          ))}
        </Disclosure>
        {results[editing].heavyTax && <AppText variant="caption">13年（ディーゼルは11年）を過ぎた重い税額で計算</AppText>}
        <Divider />
        <Field label="呼び名" value={d.name} onChangeText={(name) => set({ name })} maxLength={20} />
        <ChoiceChips options={VEHICLE_CLASSES.map((value) => ({ value, label: VEHICLE_CLASS_LABELS[value] }))} value={d.vehicleClass} onChange={(vehicleClass) => set({ vehicleClass })} />
        <ChoiceChips options={POWERTRAINS.map((value) => ({ value, label: POWERTRAIN_LABELS[value] }))} value={d.powertrain} onChange={(powertrain) => set({ powertrain })} />
        <Field label="総排気量" value={d.cc} onChangeText={(cc) => set({ cc })} keyboardType="number-pad" suffix="cc" />
        <Field label="車両重量" value={d.weightKg} onChangeText={(weightKg) => set({ weightKg })} keyboardType="number-pad" suffix="kg" />
        <Field label="初度登録年月" value={d.firstRegistered} onChangeText={(firstRegistered) => set({ firstRegistered })} hint={parseYearMonth(d.firstRegistered) ? '新車は今月のまま。中古車は車検証の年月（例：令和2年6月、2020/6）' : '年月を読めません（例：2020/6）'} />
        <Field label="1年に走る距離" value={d.annualKm} onChangeText={(annualKm) => set({ annualKm })} keyboardType="number-pad" suffix="km" />
        <Field label="燃費" value={d.kmPerLiter} onChangeText={(kmPerLiter) => set({ kmPerLiter })} keyboardType="decimal-pad" suffix="km/L" hint="カタログの値より1〜3割悪くなることが多いです" />
        <Field label="燃料の単価" value={d.fuelPrice} onChangeText={(fuelPrice) => set({ fuelPrice })} keyboardType="number-pad" suffix="円/L" />
        <Field label="任意保険（1年）" value={d.insurance} onChangeText={(insurance) => set({ insurance })} keyboardType="number-pad" suffix="円" hint="見積もりの額" />
        <Field label="駐車場（1か月）" value={d.parking} onChangeText={(parking) => set({ parking })} keyboardType="number-pad" suffix="円" />
        <Field label="車検の整備・代行の費用（1回）" value={d.shakenService} onChangeText={(shakenService) => set({ shakenService })} keyboardType="number-pad" suffix="円" hint="空のときは目安の値（普通車5万円・軽4万円）" />
        <Field label="整備（オイル・タイヤなど、1年）" value={d.maintenance} onChangeText={(maintenance) => set({ maintenance })} keyboardType="number-pad" suffix="円" />
        {vehicle.data && <Button title="今のクルマの車検証の項目を写す" variant="plain" onPress={copyCurrent} />}
      </Card>
      {drafts.length < MAX_CANDIDATES && (
        <Button
          title="候補を足す"
          variant="secondary"
          onPress={() => {
            setDrafts((list) => [...list, emptyDraft(list.length + 1, annualKm)]);
            setEditing(drafts.length);
          }}
        />
      )}
      <AppText variant="caption">目安です。購入前に販売店の見積もりで確かめてください。</AppText>
      <Disclosure title="計算について">
        <AppText variant="caption">
          税金は車検証の項目（種別・排気量・車両重量・初度登録・燃料）から計算し、燃料代・保険・駐車場は入れた値で計算します。実際の税額は、エコカー減税・グリーン化特例・お住まいの地域で変わります。自賠責は24か月の保険料の半分で計算しています。
        </AppText>
      </Disclosure>
    </Screen>
  );
}
