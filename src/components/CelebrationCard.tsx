import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import { View } from 'react-native';
import { todaysCelebrations } from '@domain/celebrations.ts';
import { useCelebrationSettings, vehicleUnit, type VehicleBundle } from '../lib/data';
import { spacing, useColors } from '../theme';
import { AppText, Card } from './ui';

/** 誕生日・納車記念日・走行距離の節目に、ホームの上に出す花束のカード（お祝いの通知を切っていても出す） */
export function CelebrationCard({ data }: { data: VehicleBundle }) {
  const colors = useColors();
  const settings = useCelebrationSettings();
  const list = useMemo(
    () =>
      todaysCelebrations(settings.data?.birthday_md ?? null, {
        vehicleName: data.vehicle.name,
        today: data.today,
        deliveredOn: data.vehicle.delivered_on ?? data.vehicle.purchased_on ?? null,
        readings: data.state.readings,
        unit: vehicleUnit(data.vehicle),
      }),
    [settings.data, data],
  );
  if (list.length === 0) return null;
  return (
    <>
      {list.map((c) => (
        <Card key={c.key} style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
          <Ionicons name="flower-outline" size={36} color={colors.accentText} accessibilityLabel="花束" />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="heading">{c.title}</AppText>
            <AppText variant="caption">{c.body}</AppText>
          </View>
        </Card>
      ))}
    </>
  );
}
