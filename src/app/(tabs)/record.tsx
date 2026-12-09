import { router } from 'expo-router';
import { KindPicker } from '../../components/KindPicker';
import { AppText, Card, Divider, IconButton, ListRow, Notice, Screen, ScreenHeader } from '../../components/ui';
import { useVehicle, useVehicleRole } from '../../lib/data';

/** 項目を選ぶと入力画面（/records/new）を開く。入力画面からは「戻る」やスワイプでここに戻れる */
export default function Record() {
  const vehicle = useVehicle();
  const role = useVehicleRole(vehicle.data);
  const header = <ScreenHeader tag="RECORD" title="記録する" right={<IconButton icon="settings-outline" label="設定" onPress={() => router.push('/settings')} />} />;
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
      <AppText variant="label">何を記録しますか</AppText>
      <AppText variant="caption">入力画面では、写真（レシート・メーター）や音声からも入力できます。</AppText>
      <KindPicker onSelect={(kind) => router.push({ pathname: '/records/new', params: { kind } })} />
      <Card style={{ paddingVertical: 4 }}>
        <ListRow title="消耗品・空気圧" detail="ワイパー・バッテリー・エアコンフィルターなどの交換と、空気圧の点検" onPress={() => router.push('/consumables')} />
        <Divider />
        <ListRow title="レシートをまとめて取り込む" detail="アルバムから何枚か選んで一度に登録" onPress={() => router.push('/records/receipts')} />
        <Divider />
        <ListRow title="掛けカードの明細から給油をまとめて登録" detail="月の明細の写真を読み取ります" onPress={() => router.push('/records/fuel-statement')} />
        <Divider />
        <ListRow title="記録の一覧" detail="編集・削除はこちらから" onPress={() => router.push('/records')} />
      </Card>
    </Screen>
  );
}
