import { router } from 'expo-router';
import { ManualRecordGroups, PhotoRecordCard, PrimaryRecordButtons } from '../../components/RecordMenu';
import { Card, Divider, ListRow, Notice, Screen, ScreenHeader, SectionTitle } from '../../components/ui';
import { useVehicle, useVehicleRole } from '../../lib/data';
import { NotificationsButton } from '../../components/NotificationsButton';

/**
 * 記録の入口。よく使うオイル交換・給油を大きく出し、ほかの維持費は写真で記録する（2026-12-11 の要望で整理）。
 * 手で入れる項目はグループにまとめる。項目を選ぶと入力画面（/records/new）を開き、「戻る」やスワイプでここに戻れる
 */
export default function Record() {
  const vehicle = useVehicle();
  const role = useVehicleRole(vehicle.data);
  const header = <ScreenHeader tag="RECORD" title="記録する" right={<NotificationsButton />} />;
  // 家族から「見るだけ」で共有されたクルマには記録できない（DB の RLS でも止める）
  if (role === 'viewer') {
    return (
      <Screen header={header}>
        <Notice title="このクルマは見るだけで共有されています">
          記録するには、クルマの持ち主に「家族で共有」で「記録もできる」にしてもらってください。
        </Notice>
        <Card style={{ paddingVertical: 4 }}>
          <ListRow title="記録の一覧" onPress={() => router.push('/records')} />
        </Card>
      </Screen>
    );
  }
  return (
    <Screen header={header}>
      <PrimaryRecordButtons />
      <PhotoRecordCard />
      <SectionTitle>手で入力する</SectionTitle>
      <ManualRecordGroups />
      <Card style={{ paddingVertical: 4 }}>
        <ListRow title="掛けカードの明細から給油をまとめて登録" onPress={() => router.push('/records/fuel-statement')} />
        <Divider />
        <ListRow title="記録の一覧・編集" onPress={() => router.push('/records')} />
      </Card>
    </Screen>
  );
}
