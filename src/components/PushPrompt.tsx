import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import { withCode } from '../lib/error-codes';
import { getPushStatus, registerForPush, type PushStatus } from '../lib/push';
import { STORAGE_KEYS } from '../lib/storage-keys';
import { spacing, useColors } from '../theme';
import { AppText, Button, Card } from './ui';

/** 【要確認】「あとで」を押してから、もう一度出すまでの日数（仮の値。社内資料/要確認一覧.md 186） */
export const PUSH_PROMPT_SNOOZE_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * 通知を許可していない端末に、ホームで許可を勧める。
 * 通知の画面は右上のベルの奥にあり見つけにくく、2026-12-25 時点でクルマを持つ18人のうち13人が通知を受け取れていなかった。
 * 「あとで」で PUSH_PROMPT_SNOOZE_DAYS 日は出さない
 */
export function PushPrompt() {
  const colors = useColors();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [snoozed, setSnoozed] = useState(true);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const [s, at] = await Promise.all([getPushStatus().catch(() => 'unsupported' as const), AsyncStorage.getItem(STORAGE_KEYS.pushPromptSnoozedAt).catch(() => null)]);
        if (!active) return;
        setStatus(s);
        setSnoozed(at != null && Date.now() - Number(at) < PUSH_PROMPT_SNOOZE_DAYS * DAY_MS);
      })();
      return () => {
        active = false;
      };
    }, []),
  );

  if (status == null || status === 'granted' || status === 'unsupported' || snoozed) return null;

  const enable = async () => {
    setBusy(true);
    try {
      const next = await registerForPush(true);
      setStatus(next);
      if (next === 'denied') {
        Alert.alert('通知がオフになっています', withCode('端末の設定アプリから、イジログの通知を許可してください。', 'IJ-PERM-003'), [
          { text: '閉じる', style: 'cancel' },
          { text: '設定を開く', onPress: () => Linking.openSettings() },
        ]);
      }
    } catch {
      // 許可を求められなかったときは、カードを残して後でもう一度押せるようにする
    } finally {
      setBusy(false);
    }
  };

  const snooze = async () => {
    await AsyncStorage.setItem(STORAGE_KEYS.pushPromptSnoozedAt, String(Date.now())).catch(() => {});
    setSnoozed(true);
  };

  return (
    <Card style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Ionicons name="notifications-off-outline" size={16} color={colors.accentText} />
        <AppText variant="heading" style={{ flexShrink: 1 }}>通知がオフになっています</AppText>
      </View>
      <AppText variant="caption">
        車検・保険の満了やオイル交換の時期が近づいても、お知らせが届きません。許可すると、朝9時にお知らせします。
      </AppText>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Button title="通知を許可する" icon="notifications-outline" loading={busy} onPress={enable} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="あとで" variant="secondary" disabled={busy} onPress={snooze} />
        </View>
      </View>
    </Card>
  );
}
