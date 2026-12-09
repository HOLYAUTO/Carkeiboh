import { Ionicons } from '@expo/vector-icons';
import { FREE_VEHICLE_LIMIT } from '@domain/billing.ts';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { AppText, Badge, Card, Divider, ListCard, ListRow, QueryFallback, Screen, SectionTitle } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { selectVehicle, usePlan, useVehicle, useVehicles } from '../../lib/data';
import { useColors } from '../../theme';

/** 車両の切り替えと追加。無料プランは2台まで、3台目からは複数台プラン（有料）で登録できる */
export default function Vehicles() {
  const colors = useColors();
  const qc = useQueryClient();
  const vehicles = useVehicles();
  const current = useVehicle();
  const plan = usePlan();
  const { session } = useAuth();

  if (!vehicles.isSuccess || !plan.isSuccess) return <QueryFallback queries={[vehicles, plan]} />;
  const list = vehicles.data;
  // 家族から共有されたクルマは、自分の台数に数えない
  const owned = list.filter((v) => v.user_id === session?.user.id);
  const { plan: planName, vehicleLimit } = plan.data;
  const canAdd = vehicleLimit == null || owned.length < vehicleLimit;

  return (
    <Screen>
      <SectionTitle>登録したクルマ</SectionTitle>
      <ListCard>
        {list.map((v) => {
          const selected = v.id === current.data?.id;
          return (
            <ListRow
              key={v.id}
              title={v.name}
              detail={v.user_id === session?.user.id ? (v.plate_number ?? undefined) : '家族から共有'}
              right={selected ? <Ionicons name="checkmark-circle" size={22} color={colors.accentText} accessibilityLabel="表示中" /> : undefined}
              onPress={async () => {
                await selectVehicle(qc, v.id);
                router.back();
              }}
            />
          );
        })}
      </ListCard>

      <ListCard>
        <ListRow title="過去に所有したクルマ" detail="手放したクルマの記録を見返す" onPress={() => router.push('/vehicles/past')} />
        <Divider />
        <ListRow title="招待コードで参加する" detail="家族のクルマを共有してもらう" onPress={() => router.push('/family/join')} />
      </ListCard>

      <SectionTitle>クルマを追加</SectionTitle>
      <Card>
        <Badge label={planName === 'plus' ? vehicleLimit == null ? '複数台プラン・台数の上限なし' : `複数台プラン・${vehicleLimit}台まで` : `無料プラン・${vehicleLimit}台まで`} tone={planName === 'plus' ? 'accent' : 'neutral'} />
        <AppText variant="caption">
          {canAdd
            ? `${vehicleLimit == null ? '台数の上限なく' : `あと${vehicleLimit - owned.length}台`}登録できます。家族のクルマもまとめて、1台ずつ記録・通知を管理できます。`
            : planName === 'plus'
              ? `登録できるのは${vehicleLimit}台までです。手放したクルマは「車両情報と周期」の「このクルマを手放す」から外せます。`
              : `${(vehicleLimit ?? FREE_VEHICLE_LIMIT) + 1}台目からは複数台プラン（有料）で登録できます。`}
        </AppText>
        {plan.data.suspendedRestorable + plan.data.suspendedNeedsFee > 0 && (
          <AppText variant="caption">
            休止中のクルマが{plan.data.suspendedRestorable + plan.data.suspendedNeedsFee}台あります（データは残っています）。表示を戻すには「複数台プラン」をご覧ください{canAdd && planName === 'free' ? '（無料プランの枠でも戻せます）' : ''}。
          </AppText>
        )}
        <ListRow
          title={canAdd ? 'クルマを追加する' : planName === 'plus' ? '上限に達しています' : '複数台プランを見る'}
          onPress={canAdd ? () => router.push('/vehicles/new') : planName === 'plus' ? undefined : () => router.push('/plan')}
        />
        {/* 上の行が「複数台プランを見る」でないときも、休止中のクルマの表示の戻し・契約の確認のために開けるようにする */}
        {(canAdd || planName === 'plus') && <ListRow title="複数台プランを見る" onPress={() => router.push('/plan')} />}
      </Card>
    </Screen>
  );
}
