import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking } from 'react-native';
import { AppText, Button, Card, Disclosure, Screen } from '../components/ui';
import { formatClock, formatDuration, nextBreakAt, type DriveSession } from '../lib/drive-break';
import { loadDriveSession, startDriving, stopDriving, takeBreak } from '../lib/drive-break-device';
import { withCode } from '../lib/error-codes';
import { spacing } from '../theme';

/**
 * 休憩の案内（開発構想 7章、docs/driving-parking-design.md の案 A）。
 * 運転の前に「運転を始める」を押すと、2時間ごとに「休憩しませんか」と通知する。
 * 位置情報は使わず、運転しているかも調べない。記録はこの端末の中だけ
 */
export default function Drive() {
  const [session, setSession] = useState<DriveSession | null>(null);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      loadDriveSession().then(setSession);
      setNow(Date.now());
    }, []),
  );

  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [session]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setNow(Date.now());
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    run(async () => {
      const { result, session: next } = await startDriving();
      if (result === 'no_permission') {
        Alert.alert('通知を使えません', withCode('休憩の案内は通知で届きます。設定で、イジログの通知を許可してください。', 'IJ-PERM-003'), [
          { text: 'キャンセル', style: 'cancel' },
          { text: '設定を開く', onPress: () => Linking.openSettings() },
        ]);
        return;
      }
      setSession(next);
    });

  const rest = () => run(async () => setSession(session ? await takeBreak(session) : null));
  const stop = () =>
    run(async () => {
      await stopDriving(session);
      setSession(null);
    });

  return (
    <Screen>
      {session ? (
        <Card style={{ gap: spacing.sm }}>
          <AppText variant="label">{`${formatClock(session.startedAt)} から運転中`}</AppText>
          <AppText variant="heading">{`休まずに ${formatDuration(now - session.lastBreakAt)}`}</AppText>
          <AppText variant="caption">{`次の休憩の案内：${formatClock(nextBreakAt(session, now))} ごろ`}</AppText>
        </Card>
      ) : (
        <Card>
          <AppText variant="caption">運転の前に押すと、2時間ごとに休憩を通知します</AppText>
        </Card>
      )}

      {session ? (
        <>
          <Button title="休憩した（ここからまた2時間）" icon="cafe-outline" onPress={rest} loading={busy} disabled={busy} />
          <Button title="運転を終える" variant="secondary" onPress={stop} disabled={busy} />
        </>
      ) : (
        <Button title="運転を始める" icon="car-outline" onPress={start} loading={busy} disabled={busy} />
      )}

      {/* 運転中に操作しない注意は安全に関わるので開いたまま。ほかの補足は畳む */}
      <AppText variant="caption">運転中は画面を操作しないでください（停まっているときに押す）</AppText>
      <Disclosure title="くわしく">
        <AppText variant="caption">
          長い運転では、2時間に1回は休憩をとるのが目安です。位置情報は使わず、運転の記録はこの端末の中だけに置きます。8時間たっても終えていなければ、自動で終えます。
        </AppText>
      </Disclosure>
    </Screen>
  );
}
