import { router } from 'expo-router';
import { View } from 'react-native';
import { AppText, Card, Divider, ListCard, ListRow, QueryFallback, Screen } from '../../components/ui';
import { useVehicleBundle, vehicleUnit } from '../../lib/data';
import { consumableStatus } from '../../lib/consumable-format';

/** 消耗品・空気圧の一覧。車両の変速機・駆動方式・燃料に合う品目だけを出す */
export default function Consumables() {
  const { bundle } = useVehicleBundle();
  if (!bundle.isSuccess) return <QueryFallback queries={[bundle]} />;
  const { vehicle, state } = bundle.data;
  const unit = vehicleUnit(vehicle);
  const missingSpec = vehicle.transmission == null || vehicle.drivetrain == null;
  return (
    <Screen>
      <AppText variant="caption">交換・点検したら記録すると、次の目安を出します</AppText>
      <ListCard>
        {state.consumables.map((c, i) => (
          <View key={c.item}>
            {i > 0 && <Divider />}
            <ListRow title={c.label} detail={consumableStatus(c, unit)} onPress={() => router.push({ pathname: '/consumables/[item]', params: { item: c.item } })} />
          </View>
        ))}
      </ListCard>
      {missingSpec && (
        <Card>
          <AppText variant="caption">「車両情報と周期」で変速機・駆動方式を入れると、クルマに合う品目（ATフルードなど）も出ます</AppText>
        </Card>
      )}
      <AppText variant="caption">タイヤの溝・ブレーキパッドは「記録する」から</AppText>
    </Screen>
  );
}
