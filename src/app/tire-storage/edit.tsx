import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Button, ChoiceChips, DateField, Field, QueryFallback, Screen, AppText } from '../../components/ui';
import { alertError, confirmDestructive } from '../../lib/alerts';
import {
  deleteTireStorage,
  saveTireStorage,
  TIRE_SEASON_LABELS,
  todayJst,
  useInvalidate,
  useTireStorages,
  useVehicle,
  type TireSeason,
  type TireStorageRow,
} from '../../lib/data';
import { parseInteger, parseMillimeters } from '../../lib/format';

const SEASONS = (Object.keys(TIRE_SEASON_LABELS) as TireSeason[]).map((value) => ({ value, label: TIRE_SEASON_LABELS[value] }));
const COUNTS = [2, 4, 5, 6].map((value) => ({ value, label: `${value}本` }));

/** タイヤの保管の記録・編集 */
export default function EditTireStorage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const vehicle = useVehicle();
  const list = useTireStorages(vehicle.data?.id);
  if (!vehicle.data || !list.isSuccess) return <QueryFallback queries={[list]} />;
  const row = id ? list.data.find((t) => t.id === id) : undefined;
  return <Form vehicleId={vehicle.data.id} row={row} />;
}

function Form({ vehicleId, row }: { vehicleId: string; row: TireStorageRow | undefined }) {
  const invalidate = useInvalidate();
  const [season, setSeason] = useState<TireSeason>(row?.season ?? 'winter');
  const [place, setPlace] = useState(row?.storage_place ?? '');
  const [storedOn, setStoredOn] = useState<string | null>(row?.stored_on ?? todayJst());
  const [returnedOn, setReturnedOn] = useState<string | null>(row?.returned_on ?? null);
  const [countText, setCountText] = useState(String(row?.tire_count ?? 4));
  const [treadText, setTreadText] = useState(row?.tread_mm != null ? String(Number(row.tread_mm)) : '');
  const [size, setSize] = useState(row?.tire_size ?? '');
  const [note, setNote] = useState(row?.note ?? '');
  const [busy, setBusy] = useState(false);

  const count = parseInteger(countText);
  const tread = parseMillimeters(treadText);
  const countValid = count != null && Number.isInteger(count) && count >= 1 && count <= 8;
  const treadValid = tread == null || (Number.isFinite(tread) && tread >= 0 && tread <= 20);
  const datesValid = !!storedOn && (!returnedOn || returnedOn >= storedOn);
  const valid = place.trim().length > 0 && place.trim().length <= 80 && countValid && treadValid && datesValid;

  const save = async () => {
    if (!valid || !storedOn) return;
    setBusy(true);
    try {
      await saveTireStorage(
        {
          vehicle_id: vehicleId,
          season,
          storage_place: place.trim(),
          stored_on: storedOn,
          returned_on: returnedOn,
          tire_count: count!,
          tread_mm: tread,
          tire_size: size.trim() || null,
          note: note.trim() || null,
        },
        row?.id,
      );
      await invalidate();
      router.back();
    } catch (e) {
      alertError('保存できませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    confirmDestructive({
      title: 'この記録を削除しますか',
      message: '削除すると元に戻せません。',
      confirmText: '削除する',
      errorTitle: '削除できませんでした',
      setBusy,
      action: async () => {
        await deleteTireStorage(row!.id);
        await invalidate();
        router.back();
      },
    });

  return (
    <Screen>
      <AppText variant="label">タイヤの種類</AppText>
      <ChoiceChips options={SEASONS} value={season} onChange={setSeason} />
      <Field label="預け先" value={place} onChangeText={setPlace} placeholder="例：たにぐち自動車、自宅の物置" maxLength={80} />
      <DateField label="預けた日" value={storedOn} onChange={setStoredOn} />
      <DateField label="引き取った日" value={returnedOn} onChange={setReturnedOn} optional />
      {!datesValid && storedOn && <AppText variant="caption">引き取った日は、預けた日より後にしてください。</AppText>}
      <AppText variant="label">本数</AppText>
      <ChoiceChips options={COUNTS} value={count ?? null} onChange={(v) => setCountText(String(v))} />
      <Field label="本数（そのほか）" value={countText} onChangeText={setCountText} keyboardType="number-pad" suffix="本" hint="1〜8本" />
      <Field
        label="溝の残り（いちばん浅いところ）"
        value={treadText}
        onChangeText={setTreadText}
        keyboardType="decimal-pad"
        suffix="mm"
        hint={treadValid ? '任意。預けるときに測ってもらった値。新品は 8mm 前後、1.6mm が使用限度です' : '0〜20mm で入れてください'}
      />
      <Field label="サイズ・製造年など" value={size} onChangeText={setSize} placeholder="例：195/65R15・2023年製" maxLength={40} />
      <Field label="メモ" value={note} onChangeText={setNote} placeholder="保管料・預かり番号など" maxLength={200} multiline />
      <Button title="保存する" onPress={save} disabled={!valid || busy} loading={busy} />
      {row && <Button title="削除する" variant="destructive" onPress={remove} disabled={busy} />}
    </Screen>
  );
}
