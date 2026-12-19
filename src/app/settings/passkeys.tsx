import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, Card, Disclosure, Divider, ListRow, Notice, QueryFallback, Screen } from '../../components/ui';
import { StaffOnly } from '../../components/StaffOnly';
import { alertError, confirmDestructive } from '../../lib/alerts';
import { fullDate } from '../../lib/format';
import { deletePasskey, forgetPasskeyOnDevice, isPasskeyCancel, isPasskeySupported, listPasskeys, registerPasskey } from '../../lib/passkey';
import { spacing } from '../../theme';

/** パスキー（試験中・運営スタッフだけ）。登録・一覧・削除。設計は docs/passkey-design.md */
export default function Passkeys() {
  return <StaffOnly>{() => <PasskeysContent />}</StaffOnly>;
}

function PasskeysContent() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['passkeys'], queryFn: listPasskeys });
  const [supported, setSupported] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    isPasskeySupported().then(setSupported).catch(() => setSupported(false));
  }, []);

  const add = async () => {
    setBusy(true);
    try {
      await registerPasskey();
      await qc.invalidateQueries({ queryKey: ['passkeys'] });
    } catch (e) {
      if (!isPasskeyCancel(e)) alertError('パスキーを登録できませんでした', e, 'IJ-AUTH-006');
    } finally {
      setBusy(false);
    }
  };

  const remove = (id: string, name: string) =>
    confirmDestructive({
      title: `「${name}」を削除しますか？`,
      message: 'このパスキーではログインできなくなります。端末のパスワード管理（iCloud キーチェーンなど）に残ったパスキーは、端末の設定から削除してください。',
      confirmText: '削除する',
      errorTitle: 'パスキーを削除できませんでした',
      setBusy,
      action: async () => {
        await deletePasskey(id);
        const rest = await qc.fetchQuery({ queryKey: ['passkeys'], queryFn: listPasskeys });
        if (rest.length === 0) await forgetPasskeyOnDevice();
      },
    });

  return (
    <Screen>
      <Notice title="試験中（運営スタッフだけ）">
        Face ID・指紋でログインできるようにします（確認コードなし）。
      </Notice>
      {supported === false && <Notice>この端末ではパスキーを使えません（iOS 16・Android 9 以降と、端末のパスワード管理が要ります）。</Notice>}
      <Card>
        <Button title="この端末のパスキーを登録する" icon="key-outline" loading={busy} disabled={supported !== true} onPress={add} />
        <Disclosure title="くわしく">
          <AppText variant="caption">
            登録すると、ログインの画面に「パスキーでログイン」が出ます。パスキーは iCloud キーチェーン・Google パスワードマネージャーで同期されるので、同じアカウントのほかの端末でも使えます。
          </AppText>
        </Disclosure>
      </Card>
      {!list.isSuccess ? (
        <QueryFallback queries={[list]} />
      ) : list.data.length === 0 ? (
        <AppText variant="caption">登録なし</AppText>
      ) : (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {list.data.map((p, i) => (
            <View key={p.id}>
              {i > 0 && <Divider />}
              <ListRow
                title={p.name}
                detail={`登録 ${fullDate(p.createdAt.slice(0, 10))}${p.lastUsedAt ? `・最後に使った日 ${fullDate(p.lastUsedAt.slice(0, 10))}` : ''}`}
                onPress={busy ? undefined : () => remove(p.id, p.name)}
              />
            </View>
          ))}
        </Card>
      )}
      {list.isSuccess && list.data.length > 0 && <AppText variant="caption" style={{ marginTop: -spacing.sm }}>押すと削除できます。</AppText>}
    </Screen>
  );
}
