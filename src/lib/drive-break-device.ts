/**
 * 休憩の案内の、端末の中の処理（通知の予約・取り消し、運転中かの保存）。位置情報は使わない。
 * 計算は drive-break.ts。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { breakReminders, isForgotten, type DriveSession } from './drive-break';
import { STORAGE_KEYS } from './storage-keys';

const CHANNEL_ID = 'drive-break';

export type StartResult = 'started' | 'no_permission';

async function saveSession(session: DriveSession | null) {
  if (session) await AsyncStorage.setItem(STORAGE_KEYS.driveSession, JSON.stringify(session));
  else await AsyncStorage.removeItem(STORAGE_KEYS.driveSession);
}

async function cancel(ids: string[]) {
  await Promise.all(ids.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined)));
}

async function hasPermission(): Promise<boolean> {
  let p = await Notifications.getPermissionsAsync();
  if (!p.granted && p.canAskAgain) p = await Notifications.requestPermissionsAsync();
  return p.granted;
}

async function schedule(from: number): Promise<string[]> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: '休憩の案内',
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const ids: string[] = [];
  for (const r of breakReminders(from)) {
    ids.push(
      await Notifications.scheduleNotificationAsync({
        content: { title: r.title, body: r.body, data: { kind: 'drive_break' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: CHANNEL_ID },
      }),
    );
  }
  return ids;
}

/** 今の運転。押し忘れで時間がたっていれば終えて null */
export async function loadDriveSession(now = Date.now()): Promise<DriveSession | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.driveSession);
    if (!raw) return null;
    const session = JSON.parse(raw) as DriveSession;
    if (isForgotten(session, now)) {
      await stopDriving(session);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

/** 運転を始める。通知の許可が無ければ始めない */
export async function startDriving(now = Date.now()): Promise<{ result: StartResult; session: DriveSession | null }> {
  if (!(await hasPermission())) return { result: 'no_permission', session: null };
  const previous = await loadDriveSession(now);
  if (previous) await cancel(previous.notificationIds);
  const session: DriveSession = { startedAt: now, lastBreakAt: now, notificationIds: await schedule(now) };
  await saveSession(session);
  return { result: 'started', session };
}

/** 休憩した。ここからまた2時間ごとに案内する */
export async function takeBreak(session: DriveSession, now = Date.now()): Promise<DriveSession> {
  await cancel(session.notificationIds);
  const next: DriveSession = { ...session, lastBreakAt: now, notificationIds: await schedule(now) };
  await saveSession(next);
  return next;
}

/** 運転を終える（予約した案内を取り消す） */
export async function stopDriving(session: DriveSession | null) {
  if (session) await cancel(session.notificationIds);
  await saveSession(null);
}
