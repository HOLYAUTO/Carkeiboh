import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { AppText, Button, Card, Field, Screen } from '../../components/ui';
import { alertError } from '../../lib/alerts';
import { acceptVehicleInvite, selectVehicle } from '../../lib/data';
import { isInviteCodeShape } from '../../lib/staff-invite';

/** 家族から受け取った招待コードを入れて、そのクルマを共有してもらう */
export default function JoinFamily() {
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = isInviteCodeShape(code);

  const join = async () => {
    setBusy(true);
    try {
      const vehicleId = await acceptVehicleInvite(code);
      await qc.invalidateQueries();
      await selectVehicle(qc, vehicleId);
      router.replace('/');
    } catch (e) {
      alertError('参加できませんでした', e, 'IJ-FAM-001');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <AppText variant="caption">
          家族のクルマの持ち主が「設定 → 家族で共有」で作った8文字の招待コードを入れてください。参加すると、そのクルマが「クルマの切り替え」に出ます。共有されたクルマは、あなたの台数に数えません。
        </AppText>
      </Card>
      <Field label="招待コード" value={code} onChangeText={setCode} placeholder="ABCD-EFGH" autoCapitalize="characters" autoCorrect={false} maxLength={12} />
      <Button title="参加する" onPress={join} loading={busy} disabled={!valid || busy} />
    </Screen>
  );
}
