import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { AppText, QueryFallback, Screen } from '../../components/ui';
import { VehicleForm } from '../../components/VehicleForm';
import { selectVehicle, useVehicle, vehicleUnit } from '../../lib/data';
import { useColors } from '../../theme';

/** 2台目以降の登録（無料プランは2台まで、3台目からは複数台プラン）。登録したらその車両に切り替えてホームに戻る */
export default function NewVehicle() {
  const colors = useColors();
  const qc = useQueryClient();
  const current = useVehicle();
  // 単位の初期値を決めるため、いまのクルマを読み込んでからフォームを出す
  if (current.isPending) return <QueryFallback queries={[current]} />;
  return (
    <Screen>
      <AppText style={{ color: colors.textSecondary }}>追加したクルマは、ホームの車名から切り替えられます。記録・通知は1台ずつ分けて管理します。</AppText>
      <VehicleForm
        submitTitle="追加する"
        defaultUnit={current.data ? vehicleUnit(current.data) : 'km'}
        onCreated={async (id) => {
          await selectVehicle(qc, id);
          await qc.invalidateQueries();
          router.dismissTo('/');
        }}
      />
    </Screen>
  );
}
