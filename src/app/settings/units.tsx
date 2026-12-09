import type { DistanceUnit } from '@domain/units.ts';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { AppText, Button, Card, Divider, QueryFallback, Screen, SectionTitle, Segmented } from '../../components/ui';
import { DISTANCE_UNIT_OPTIONS } from '../../components/VehicleForm';
import { useAuth } from '../../lib/auth';
import { alertError } from '../../lib/alerts';
import { updateVehicle, useInvalidate, useVehicles, vehicleUnit, type VehicleRow } from '../../lib/data';
import { spacing } from '../../theme';

const UNIT_NAMES: Record<DistanceUnit, string> = { km: 'km（キロ）', mile: 'mile（マイル）' };

/**
 * 距離の単位（km / mile）を、すべてのクルマまとめて、またはクルマごとに選ぶ（2026-12-09 の要望）。
 * DB の距離はすべて km のまま。変えるのは画面の入力・表示とお知らせの文の単位だけなので、切り替えても記録は変わらない。
 * 家族から共有されたクルマは、持ち主だけが変えられる（vehicles の更新は持ち主だけ）
 */
export default function UnitSettings() {
  const vehicles = useVehicles();
  const { session } = useAuth();
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState<string | null>(null);

  if (!vehicles.isSuccess) return <QueryFallback queries={[vehicles]} />;
  const owned = vehicles.data.filter((v) => v.user_id === session?.user.id);
  const shared = vehicles.data.filter((v) => v.user_id !== session?.user.id);
  const units = new Set(owned.map(vehicleUnit));
  const allUnit: DistanceUnit | null = units.size === 1 ? [...units][0] : null;

  const apply = async (key: string, targets: VehicleRow[], unit: DistanceUnit) => {
    const changing = targets.filter((v) => vehicleUnit(v) !== unit);
    if (changing.length === 0) return;
    setBusy(key);
    try {
      for (const v of changing) await updateVehicle(v.id, { distance_unit: unit });
      await invalidate();
    } catch (e) {
      alertError('単位を変えられませんでした', e);
    } finally {
      setBusy(null);
    }
  };

  const applyAll = (unit: DistanceUnit) => {
    Alert.alert(`すべてのクルマを${UNIT_NAMES[unit]}にしますか`, '記録はそのままで、表示だけを換算します。クルマごとにあとから変えられます。', [
      { text: 'キャンセル', style: 'cancel' },
      { text: '変える', onPress: () => void apply('all', owned, unit) },
    ]);
  };

  return (
    <Screen>
      <AppText variant="caption">
        走行距離の入力・表示と、お知らせの距離の単位です。記録はそのままで、表示だけを換算します（1mile = 1.609344km）。燃費は km/L で表示します。
      </AppText>

      {owned.length > 1 && (
        <>
          <SectionTitle>すべてのクルマ</SectionTitle>
          <Card>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              {(['km', 'mile'] as const).map((u) => (
                <View key={u} style={{ flex: 1 }}>
                  <Button
                    title={allUnit === u ? `すべて ${u}` : `すべて ${u} にする`}
                    variant={allUnit === u ? 'primary' : 'secondary'}
                    loading={busy === 'all'}
                    disabled={busy != null || allUnit === u}
                    onPress={() => applyAll(u)}
                  />
                </View>
              ))}
            </View>
            {allUnit == null && <AppText variant="caption">いまはクルマごとに単位が違います。</AppText>}
          </Card>
        </>
      )}

      <SectionTitle>クルマごと</SectionTitle>
      <Card>
        {owned.map((v, i) => (
          <View key={v.id} style={{ gap: spacing.sm }}>
            {i > 0 && <Divider />}
            <AppText variant="label">{v.name}</AppText>
            <Segmented
              options={DISTANCE_UNIT_OPTIONS}
              value={vehicleUnit(v)}
              onChange={(u) => {
                if (busy == null) void apply(v.id, [v], u);
              }}
            />
          </View>
        ))}
        {owned.length === 0 && <AppText variant="caption">登録したクルマがありません。</AppText>}
        <AppText variant="caption">新しく登録するクルマは、いま表示しているクルマと同じ単位で始まります（登録の画面でも選べます）。</AppText>
      </Card>

      {shared.length > 0 && (
        <>
          <SectionTitle>家族から共有されたクルマ</SectionTitle>
          <Card>
            {shared.map((v) => (
              <AppText key={v.id}>{`${v.name}：${UNIT_NAMES[vehicleUnit(v)]}`}</AppText>
            ))}
            <AppText variant="caption">共有されたクルマの単位は、持ち主が決めます。</AppText>
          </Card>
        </>
      )}
    </Screen>
  );
}
