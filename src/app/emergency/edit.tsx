import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { AppText, Button, ChoiceChips, Field, QueryFallback, Screen } from '../../components/ui';
import { alertError, confirmDestructive } from '../../lib/alerts';
import {
  deleteEmergencyContact,
  EMERGENCY_KIND_LABELS,
  saveEmergencyContact,
  useEmergencyContacts,
  useInvalidate,
  useVehicles,
  type EmergencyContactKind,
  type EmergencyContactRow,
  type VehicleRow,
} from '../../lib/data';
import { isValidPhone, normalizePhone } from '../../lib/emergency';

const KINDS = (Object.keys(EMERGENCY_KIND_LABELS) as EmergencyContactKind[]).map((value) => ({ value, label: EMERGENCY_KIND_LABELS[value] }));

/** 緊急時の連絡先の登録・編集 */
export default function EditEmergencyContact() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const contacts = useEmergencyContacts();
  const vehicles = useVehicles();
  if (!contacts.isSuccess || !vehicles.isSuccess) return <QueryFallback queries={[contacts, vehicles]} />;
  return <Form row={id ? contacts.data.find((c) => c.id === id) : undefined} vehicles={vehicles.data} />;
}

function Form({ row, vehicles }: { row: EmergencyContactRow | undefined; vehicles: VehicleRow[] }) {
  const invalidate = useInvalidate();
  const [kind, setKind] = useState<EmergencyContactKind>(row?.kind ?? 'insurance');
  const [name, setName] = useState(row?.name ?? '');
  const [phone, setPhone] = useState(row?.phone ?? '');
  const [note, setNote] = useState(row?.note ?? '');
  const [vehicleId, setVehicleId] = useState<string>(row?.vehicle_id ?? '');
  const [busy, setBusy] = useState(false);

  const normalized = normalizePhone(phone);
  const valid = name.trim().length > 0 && isValidPhone(normalized);
  const vehicleOptions = [{ value: '', label: 'すべてのクルマ' }, ...vehicles.map((v) => ({ value: v.id, label: v.name }))];

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      await saveEmergencyContact({ kind, name: name.trim(), phone: normalized, note: note.trim() || null, vehicle_id: vehicleId || null }, row?.id);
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
      title: 'この連絡先を削除しますか',
      message: '削除すると元に戻せません。',
      confirmText: '削除する',
      errorTitle: '削除できませんでした',
      setBusy,
      action: async () => {
        await deleteEmergencyContact(row!.id);
        await invalidate();
        router.back();
      },
    });

  return (
    <Screen>
      <AppText variant="label">種類</AppText>
      <ChoiceChips options={KINDS} value={kind} onChange={setKind} />
      <Field label="名前" value={name} onChangeText={setName} placeholder="例：○○損保 事故受付、JAF" maxLength={60} />
      <Field
        label="電話番号"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        placeholder="例：0120-000-000、#8139"
        hint={phone.trim() === '' || isValidPhone(normalized) ? '保険証券・会員証に書かれた番号を、そのまま入れてください' : '数字と + # * - だけで入れてください'}
      />
      <Field label="メモ（任意）" value={note} onChangeText={setNote} placeholder="証券番号・会員番号など" maxLength={200} multiline />
      {vehicles.length > 1 && (
        <>
          <AppText variant="label">どのクルマの連絡先か</AppText>
          <ChoiceChips options={vehicleOptions} value={vehicleId} onChange={setVehicleId} />
        </>
      )}
      <AppText variant="caption">医療の情報（血液型・持病など）は、ここには入れないでください。端末のメディカル ID・緊急情報をお使いください。</AppText>
      <Button title="保存する" onPress={save} disabled={!valid || busy} loading={busy} />
      {row && <Button title="削除する" variant="destructive" onPress={remove} disabled={busy} />}
    </Screen>
  );
}
