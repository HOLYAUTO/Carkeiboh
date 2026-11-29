import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppText, Card, Notice, Screen, ToggleRow } from '../../components/ui';
import { alertError } from '../../lib/alerts';
import { lockAvailability, RELOCK_AFTER_MS, useAppLockEnabled, useSetAppLock, type LockAvailability } from '../../lib/app-lock';

/** アプリのロック。端末の顔・指紋の認証（だめなら端末のパスコード）を使い、アプリ独自の PIN は使わない */
export default function Security() {
  const enabled = useAppLockEnabled();
  const setLock = useSetAppLock();
  const [availability, setAvailability] = useState<LockAvailability | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      lockAvailability().then(setAvailability);
    }, []),
  );

  const change = async (on: boolean) => {
    setBusy(true);
    try {
      await setLock(on);
    } catch (e) {
      alertError(on ? 'ロックを入れられませんでした' : 'ロックを切れませんでした', e, 'IJ-AUTH-002');
    } finally {
      setBusy(false);
    }
  };

  const usable = availability === 'available';
  return (
    <Screen>
      <Card>
        <ToggleRow
          title="顔・指紋でロックする"
          description={`アプリを開いたときと、${Math.round(RELOCK_AFTER_MS / 60000)}分以上ほかのアプリを使ってから戻ったときに、端末の Face ID・Touch ID・指紋・顔認証で本人確認します。うまくいかないときは端末のパスコードで解除できます。`}
          value={enabled.data === true}
          onChange={busy || (!usable && enabled.data !== true) ? undefined : change}
          disabled={busy || (!usable && enabled.data !== true)}
        />
      </Card>
      {availability === 'not_enrolled' && <Notice>この端末には顔・指紋もパスコードも設定されていません。端末の設定で設定すると使えます。</Notice>}
      {availability === 'no_hardware' && <Notice>この端末では、端末の本人確認を使えません。</Notice>}
      <AppText variant="caption">
        この設定は端末ごとです。機種を変えたときは、新しい端末でもう一度入れてください。記録はアカウントに保存されているので、ログインすれば新しい端末でもそのまま使えます。
      </AppText>
    </Screen>
  );
}
