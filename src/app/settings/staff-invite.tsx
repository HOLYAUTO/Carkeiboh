import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { AppText, Button, Card, Field, Screen } from '../../components/ui';
import { alertError } from '../../lib/alerts';
import { redeemStaffInvite, STAFF_ORG_LABELS, useStaff } from '../../lib/staff';
import { isInviteCodeShape } from '../../lib/staff-invite';

/** 運営スタッフの招待コードを入れる。正しいコードなら、その会社の運営スタッフになり、設定に「運営メニュー」が出る */
export default function StaffInvite() {
  const qc = useQueryClient();
  const staff = useStaff();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!isInviteCodeShape(code)) {
      Alert.alert('入力を確認してください', '招待コードは、英字と数字の8文字です（例：K7M2-Q9XA）。');
      return;
    }
    setBusy(true);
    try {
      const org = await redeemStaffInvite(code);
      await qc.invalidateQueries({ queryKey: ['staff'] });
      Alert.alert('運営スタッフになりました', `${STAFF_ORG_LABELS[org]}の運営スタッフとして登録しました。設定の「運営メニュー」から使えます。`);
      router.back();
    } catch (e) {
      alertError('登録できませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        {staff.data ? (
          <AppText>すでに{STAFF_ORG_LABELS[staff.data.org]}の運営スタッフです。設定の「運営メニュー」を使ってください。</AppText>
        ) : (
          <>
            <AppText>
              株式会社HOLY・株式会社たにぐち自動車のスタッフの方は、受け取った招待コードを入れてください。運営メニュー（お知らせ・広告・掲載店の管理）が使えるようになります。
            </AppText>
            <Field
              label="招待コード"
              value={code}
              onChangeText={setCode}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              maxLength={12}
              placeholder="K7M2-Q9XA"
              hint="招待コードは7日間、1回だけ使えます。使えないときは、コードをくれたスタッフに新しいコードを作ってもらってください。"
            />
            <Button title="登録する" loading={busy} onPress={submit} />
          </>
        )}
      </Card>
    </Screen>
  );
}
