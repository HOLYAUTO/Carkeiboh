/**
 * アプリのロック（開発構想 8章）。端末の標準の本人確認（Face ID・Touch ID・指紋・顔認証、だめなら端末のパスコード）を使い、
 * アプリ独自の PIN・パターンは使わない。設定は端末ごと（AsyncStorage）。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AppError } from './error-codes';
import { STORAGE_KEYS } from './storage-keys';
import { supabase } from './supabase';

/** 【要確認】アプリを離れてからこの時間を過ぎて戻ったら、もう一度ロックする */
export const RELOCK_AFTER_MS = 60_000;

const QUERY_KEY = ['appLockEnabled'];

/**
 * ログインの画面からサインインしている最中か。supabase は起動時のログインの復元でも SIGNED_IN を出すため、
 * 「ログインの画面で本人がサインインした」ことは、サインインの処理をこれで包んで知らせる
 */
let freshSignInExpected = false;

/** ログインの画面でのサインイン。成功したら、本人確認が済んだとみなしてロックしない */
export async function withFreshSignIn<T>(fn: () => Promise<T>): Promise<T> {
  freshSignInExpected = true;
  try {
    return await fn();
  } finally {
    freshSignInExpected = false;
  }
}

export function useAppLockEnabled() {
  return useQuery({
    queryKey: QUERY_KEY,
    staleTime: Infinity,
    queryFn: async () => (await AsyncStorage.getItem(STORAGE_KEYS.appLock).catch(() => null)) === 'on',
  });
}

export type LockAvailability = 'available' | 'no_hardware' | 'not_enrolled';

/** この端末で使えるか。顔・指紋が無くても、端末のパスコードが設定されていれば使える */
export async function lockAvailability(): Promise<LockAvailability> {
  const level = await LocalAuthentication.getEnrolledLevelAsync().catch(() => LocalAuthentication.SecurityLevel.NONE);
  if (level !== LocalAuthentication.SecurityLevel.NONE) return 'available';
  return (await LocalAuthentication.hasHardwareAsync().catch(() => false)) ? 'not_enrolled' : 'no_hardware';
}

/** 本人確認をする。取り消しは false、それ以外の失敗は例外（エラーコード IJ-AUTH-002） */
export async function authenticate(promptMessage: string): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel: 'キャンセル' });
  if (result.success) return true;
  if (result.error === 'user_cancel' || result.error === 'system_cancel' || result.error === 'app_cancel') return false;
  throw new AppError('IJ-AUTH-002', undefined, result.error);
}

/** ロックを入れる・切る。どちらも本人確認が通ったときだけ変える（他人に切られないように） */
export function useSetAppLock() {
  const qc = useQueryClient();
  return async (on: boolean): Promise<boolean> => {
    const ok = await authenticate(on ? 'アプリのロックを入れます' : 'アプリのロックを切ります');
    if (!ok) return false;
    await AsyncStorage.setItem(STORAGE_KEYS.appLock, on ? 'on' : 'off');
    qc.setQueryData(QUERY_KEY, on);
    return true;
  };
}

/**
 * ロックの状態。起動したときと、RELOCK_AFTER_MS 以上アプリを離れて戻ったときにロックする。
 * 本人確認の画面を出しているあいだのアプリの切り替わり（iOS の Face ID など）では、ロックし直さない
 */
export function useAppLockGate(active: boolean) {
  const enabled = useAppLockEnabled();
  const on = active && enabled.data === true;
  const [locked, setLocked] = useState(true);
  const leftAt = useRef<number | null>(null);
  const authenticating = useRef(false);
  const wasEnabled = useRef<boolean | undefined>(undefined);

  // 設定でロックを入れたばかりのとき（本人確認は済んでいる）は、すぐにはロックしない
  useEffect(() => {
    if (wasEnabled.current === false && enabled.data === true) setLocked(false);
    if (enabled.data !== undefined) wasEnabled.current = enabled.data;
  }, [enabled.data]);

  // ログインの画面でサインインした直後は、本人確認が済んでいるのでロックしない。
  // セッションが変わるのと同じ通知の中で解除するので、ロックの画面は一瞬も出ない
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' && freshSignInExpected) setLocked(false);
      if (event === 'SIGNED_OUT') setLocked(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (authenticating.current) return;
      if (state === 'background') leftAt.current = Date.now();
      if (state === 'active' && leftAt.current != null) {
        if (Date.now() - leftAt.current >= RELOCK_AFTER_MS) setLocked(true);
        leftAt.current = null;
      }
    });
    return () => sub.remove();
  }, []);

  const unlock = useCallback(async () => {
    authenticating.current = true;
    try {
      if (await authenticate('イジログのロックを解除します')) setLocked(false);
    } finally {
      authenticating.current = false;
    }
  }, []);

  return { checking: active && enabled.isPending, locked: on && locked, unlock };
}
