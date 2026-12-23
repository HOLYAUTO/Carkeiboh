import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useVehicleCertificate, useVehicleRole, type VehicleBundle } from '../lib/data';
import { STORAGE_KEYS } from '../lib/storage-keys';
import { spacing } from '../theme';
import { AppText, Button, Card } from './ui';

/**
 * 車検証の型式・車台番号が無いクルマに、車検証を入れるよう一度だけ勧める。
 * 型式・車台番号はリコールの照らし合わせに、排気量・重さなどは自動車税・重量税の計算に使うが、
 * 登録中のクルマのほとんどが入れていなかった（2026-12-23 時点で19台すべて）。「あとで」で、そのクルマでは二度と出さない
 */
export function CertificatePrompt({ data }: { data: VehicleBundle }) {
  const { vehicle } = data;
  const role = useVehicleRole(vehicle);
  const certificate = useVehicleCertificate(vehicle);
  const qc = useQueryClient();
  const key = STORAGE_KEYS.certificatePromptDismissedPrefix + vehicle.id;
  const dismissed = useQuery({
    queryKey: ['certificate-prompt-dismissed', vehicle.id],
    queryFn: async () => (await AsyncStorage.getItem(key).catch(() => null)) === '1',
    staleTime: Infinity,
  });

  const canEdit = role === 'owner' || role === 'editor';
  if (!canEdit || dismissed.data !== false || !certificate.data) return null;
  if (certificate.data.modelCode || certificate.data.chassisNumber) return null;

  const dismiss = async () => {
    await AsyncStorage.setItem(key, '1').catch(() => {});
    qc.setQueryData(['certificate-prompt-dismissed', vehicle.id], true);
  };

  return (
    <Card style={{ gap: spacing.sm }}>
      <AppText variant="heading">車検証を入れませんか</AppText>
      <AppText variant="caption">
        車検証を撮るだけで、このクルマに当てはまるリコールを自動で探し、自動車税・重量税も計算します。あとから「設定 → 車検証」でも入れられます。
      </AppText>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Button title="車検証を入れる" icon="document-text-outline" onPress={() => router.push('/settings/certificate')} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="あとで" variant="secondary" onPress={dismiss} />
        </View>
      </View>
    </Card>
  );
}
