import { useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { supabase } from './supabase';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PushStatus = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export async function getPushStatus(): Promise<PushStatus> {
  if (!Device.isDevice) return 'unsupported';
  const { status } = await Notifications.getPermissionsAsync();
  return status;
}

/**
 * 通知の許可を求め、端末のトークンをサーバーに登録する。
 * 通知の予定はサーバーが毎朝計算して送るので、端末側で予約はしない。
 */
export async function registerForPush(ask: boolean): Promise<PushStatus> {
  if (!Device.isDevice) return 'unsupported';
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('reminders', {
      name: '期限のお知らせ',
      // AndroidImportance は types ファイルからの再エクスポートで、eslint-plugin-import が追えない
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.DEFAULT,
    });
    // 運営からのお知らせ・たにぐち自動車の最新情報（announce-dispatch が送る）。端末の設定で期限のお知らせと分けて止められる
    await Notifications.setNotificationChannelAsync('announcements', {
      name: 'お知らせ',
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return status;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  const { error } = await supabase.rpc('register_push_token', {
    p_token: token,
    p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
  });
  if (error) console.warn('通知の登録に失敗しました', error.message);
  return status;
}

/**
 * この端末の通知の宛先をサーバーから外す（ログアウトの前）。機種変更で古い端末からログアウトしたあとに、
 * 古い端末へ通知が届き続けないようにする。許可が無い・失敗したときは何もしない（ログアウトは止めない）
 */
export async function unregisterPushToken(): Promise<void> {
  try {
    if (!Device.isDevice) return;
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    await supabase.from('push_tokens').delete().eq('token', token);
  } catch {
    // 外せなくても、送れなくなった宛先はサーバーが送信のときに消す
  }
}

function isFuelVisit(data: unknown): data is { kind: 'fuel_visit'; station?: string } {
  return (data as { kind?: unknown } | undefined)?.kind === 'fuel_visit';
}

/** 「給油しましたか？」（スタンドを出たときの通知）を押したら、スタンド名を入れた給油の画面を開く */
export function useFuelVisitNotificationTaps() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = response.notification.request.content.data;
    if (!isFuelVisit(data)) return;
    Notifications.clearLastNotificationResponse();
    const station = typeof data.station === 'string' ? data.station.slice(0, 60) : undefined;
    router.push({ pathname: '/records/new', params: station ? { kind: 'fuel', station } : { kind: 'fuel' } });
  }, [response]);
}

function isWatchRecord(data: unknown): data is { kind: 'watch_record'; ref?: string } {
  return (data as { kind?: unknown } | undefined)?.kind === 'watch_record';
}

/** Apple Watch の記録についての知らせ（src/lib/watch/sync.ts）を押したら、その記録を開く（記録が無ければ記録の一覧） */
export function useWatchRecordNotificationTaps() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = response.notification.request.content.data;
    if (!isWatchRecord(data)) return;
    Notifications.clearLastNotificationResponse();
    if (typeof data.ref === 'string') router.push({ pathname: '/records/[id]', params: { id: data.ref } });
    else router.push('/records');
  }, [response]);
}

/** 「休憩しませんか」（休憩の案内）を押したら、休憩の案内の画面を開く（「休憩した」を押せるように） */
export function useDriveBreakNotificationTaps() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    if ((response.notification.request.content.data as { kind?: unknown } | undefined)?.kind !== 'drive_break') return;
    Notifications.clearLastNotificationResponse();
    router.push('/drive');
  }, [response]);
}

function isAnnouncement(data: unknown): data is { kind: 'announcement'; announcementId: string } {
  const d = data as { kind?: unknown; announcementId?: unknown } | undefined;
  return d?.kind === 'announcement' && typeof d.announcementId === 'string';
}

/**
 * お知らせの通知を押したら、そのお知らせを開く（アプリが閉じていたときも、起動後に開く）。
 * アプリを開いている間に届いたときも、ホームと一覧にすぐ出るよう読み直す
 */
export function useAnnouncementNotificationTaps() {
  const qc = useQueryClient();
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener((notification) => {
      if (isAnnouncement(notification.request.content.data)) qc.invalidateQueries({ queryKey: ['announcements'] });
    });
    return () => sub.remove();
  }, [qc]);

  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = response.notification.request.content.data;
    if (!isAnnouncement(data)) return;
    // 同じ通知でもう一度開かないよう、扱ったら消す
    Notifications.clearLastNotificationResponse();
    qc.invalidateQueries({ queryKey: ['announcements'] });
    router.push({ pathname: '/announcements/[id]', params: { id: data.announcementId } });
  }, [response, qc]);
}

function isShopApplication(data: unknown): data is { kind: 'shop_application'; applicationId?: string } {
  return (data as { kind?: unknown } | undefined)?.kind === 'shop_application';
}

/**
 * 運営スタッフへの「掲載の申し込みが届きました」の通知を押したら、審査の画面（複数なら一覧）を開く。
 * 届いたときは、運営メニューの件数と一覧を読み直す
 */
export function useShopApplicationNotificationTaps() {
  const qc = useQueryClient();
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener((notification) => {
      if (isShopApplication(notification.request.content.data)) qc.invalidateQueries({ queryKey: ['managedShopApplications'] });
    });
    return () => sub.remove();
  }, [qc]);

  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = response.notification.request.content.data;
    if (!isShopApplication(data)) return;
    Notifications.clearLastNotificationResponse();
    qc.invalidateQueries({ queryKey: ['managedShopApplications'] });
    if (typeof data.applicationId === 'string') router.push({ pathname: '/admin/shop-applications/[id]', params: { id: data.applicationId } });
    else router.push('/admin/shop-applications');
  }, [response, qc]);
}
