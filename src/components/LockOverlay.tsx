import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { alertError } from '../lib/alerts';
import { signOut } from '../lib/auth';
import { fonts, spacing, useColors } from '../theme';
import { AppText, Button } from './ui';

/** ロック中に画面全体を覆う。開いたときに一度だけ自動で本人確認を出す */
export function LockOverlay({ onUnlock }: { onUnlock: () => Promise<void> }) {
  const colors = useColors();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      await onUnlock();
    } catch (e) {
      alertError('ロックを解除できませんでした', e, 'IJ-AUTH-002');
    } finally {
      setBusy(false);
    }
  };

  // 開いたときに一度だけ自動で本人確認を出す。ここでの失敗は知らせず、ボタンから試し直してもらう
  useEffect(() => {
    onUnlock().catch(() => {});
    // 開いたときだけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl, gap: spacing.lg }]}>
      <Ionicons name="lock-closed-outline" size={48} color={colors.accentText} />
      <AppText style={{ fontFamily: fonts.semibold, fontSize: 20 }}>イジログはロックされています</AppText>
      <AppText variant="caption" style={{ textAlign: 'center' }}>端末の顔・指紋の認証か、端末のパスコードで解除します。</AppText>
      <View style={{ alignSelf: 'stretch', gap: spacing.sm }}>
        <Button title="ロックを解除する" icon="finger-print-outline" loading={busy} onPress={run} />
        <Button title="ログアウトする" variant="plain" disabled={busy} onPress={() => signOut()} />
      </View>
    </View>
  );
}
