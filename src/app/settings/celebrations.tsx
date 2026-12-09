import { useState } from 'react';
import { Alert } from 'react-native';
import { isValidMonthDay } from '@domain/celebrations.ts';
import { AppText, Button, Card, ChoiceChips, DateField, Field, QueryFallback, Screen, SectionTitle, ToggleRow } from '../../components/ui';
import { alertError } from '../../lib/alerts';
import { useAuth } from '../../lib/auth';
import { saveCelebrationSettings, updateVehicle, useCelebrationSettings, useInvalidate, useVehicle, type CelebrationSettings, type VehicleRow } from '../../lib/data';
import { parseInteger } from '../../lib/format';

const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `${i + 1}月` }));

/** お祝い・記念日。誕生日（月日だけ）と納車日は任意。お祝いの通知はオン・オフできる */
export default function Celebrations() {
  const settings = useCelebrationSettings();
  const vehicle = useVehicle();
  if (!settings.isSuccess || !vehicle.data) return <QueryFallback queries={[settings]} />;
  return <Form settings={settings.data} vehicle={vehicle.data} />;
}

function Form({ settings, vehicle }: { settings: CelebrationSettings; vehicle: VehicleRow }) {
  const { session } = useAuth();
  const invalidate = useInvalidate();
  const [month, setMonth] = useState<number | null>(settings.birthday_md ? Number(settings.birthday_md.slice(0, 2)) : null);
  const [dayText, setDayText] = useState(settings.birthday_md ? String(Number(settings.birthday_md.slice(3))) : '');
  const [notify, setNotify] = useState(settings.notify);
  const [deliveredOn, setDeliveredOn] = useState<string | null>(vehicle.delivered_on ?? null);
  const [busy, setBusy] = useState(false);

  const day = parseInteger(dayText);
  const md = month != null && day != null ? `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : null;
  const birthdayEmpty = month == null && dayText.trim() === '';
  const birthdayValid = birthdayEmpty || (md != null && isValidMonthDay(md));

  const save = async () => {
    if (!birthdayValid || !session) return;
    setBusy(true);
    try {
      await saveCelebrationSettings(session.user.id, { birthday_md: birthdayEmpty ? null : md, notify });
      if ((vehicle.delivered_on ?? null) !== deliveredOn) await updateVehicle(vehicle.id, { delivered_on: deliveredOn });
      await invalidate();
      Alert.alert('保存しました');
    } catch (e) {
      alertError('保存できませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <AppText variant="caption">
        誕生日・納車記念日・走行距離の節目（メーターの単位で1万ごと。1万km・1万mile など）に、ホームに花束のカードを出してお祝いします。登録はどれも任意です。
      </AppText>
      <Card>
        <ToggleRow title="お祝いの通知" description="その日の朝に通知でもお知らせします" value={notify} onChange={setNotify} />
      </Card>

      <SectionTitle>あなたの誕生日（任意）</SectionTitle>
      <Card>
        <AppText variant="caption">月と日だけを保存します（生まれた年は聞きません）。消すときは月を選び直して日を空にしてください。</AppText>
        <ChoiceChips options={MONTHS} value={month} onChange={(v) => setMonth(v === month ? null : v)} />
        <Field label="日" value={dayText} onChangeText={setDayText} keyboardType="number-pad" suffix="日" maxLength={2} hint={birthdayValid ? undefined : '月と日を正しく入れてください'} />
      </Card>

      <SectionTitle>{`納車日（${vehicle.name}・任意）`}</SectionTitle>
      <Card>
        <DateField label="納車した日" value={deliveredOn} onChange={setDeliveredOn} optional />
        <AppText variant="caption">{`未入力のときは、「車両情報と周期」の購入した日${vehicle.purchased_on ? `（${vehicle.purchased_on}）` : ''}を使います。`}</AppText>
      </Card>

      <Button title="保存する" onPress={save} disabled={!birthdayValid || busy} loading={busy} />
    </Screen>
  );
}
