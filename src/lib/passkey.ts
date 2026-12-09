/**
 * パスキー（Face ID・指紋でのログイン）。設計は docs/passkey-design.md。
 * 端末のパスキーは react-native-passkeys（ネイティブの部品）、登録と確認は Supabase Auth の passkey の API で行う。
 * RP ID は www.holy-inc.jp（確認用のファイルは holy-auto/holy-inc の public/.well-known/）。
 * holy-inc.jp（www なし）は www へ転送されていて、確認ファイルが読めないため www にした（2026-12-09）。
 *
 * 試験中のため、登録は運営スタッフだけ（設定 → パスキー）。ログインの画面の「パスキーでログイン」は、
 * この端末でパスキーを登録したことがあるときだけ出す（ほかの人には出さない）。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { AppError } from './error-codes';
import { passkeyServerError } from './passkey-errors';
import { STORAGE_KEYS } from './storage-keys';
import { supabase } from './supabase';

type PasskeysModule = typeof import('react-native-passkeys');

let loaded: Promise<PasskeysModule | null> | null = null;
/** ネイティブの部品はストアに出すビルドにしか入っていないので、無い環境（Expo Go・Web）では null */
function loadPasskeys(): Promise<PasskeysModule | null> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return Promise.resolve(null);
  loaded ??= import('react-native-passkeys').catch(() => null);
  return loaded;
}

export { isPasskeyCancel } from './passkey-errors';

export async function isPasskeySupported(): Promise<boolean> {
  const mod = await loadPasskeys();
  try {
    return !!mod?.isSupported();
  } catch {
    return false;
  }
}

async function requireModule(): Promise<PasskeysModule> {
  const mod = await loadPasskeys();
  if (!mod || !mod.isSupported()) throw new AppError('IJ-AUTH-003', 'この端末ではパスキーを使えません。', Platform.OS);
  return mod;
}

/** ログインしている人の、この端末のパスキーを登録する */
export async function registerPasskey(): Promise<void> {
  const mod = await requireModule();
  const { data: start, error: startError } = await supabase.auth.passkey.startRegistration();
  if (startError || !start) throw passkeyServerError(startError ?? {});
  const credential = await mod.create(start.options as never);
  if (!credential) throw new AppError('IJ-AUTH-003', 'パスキーを作れませんでした。', 'create returned null');
  const { error } = await supabase.auth.passkey.verifyRegistration({ challengeId: start.challenge_id, credential: credential as never });
  if (error) throw passkeyServerError(error as { code?: string; message?: string });
  await AsyncStorage.setItem(STORAGE_KEYS.passkeyOnDevice, '1').catch(() => {});
}

/** パスキーでログインする（端末に保存されたパスキーから、アカウントを選んでもらう） */
export async function signInWithPasskey(): Promise<void> {
  const mod = await requireModule();
  const { data: start, error: startError } = await supabase.auth.passkey.startAuthentication();
  if (startError || !start) throw passkeyServerError(startError ?? {});
  const credential = await mod.get(start.options as never);
  if (!credential) throw new AppError('IJ-AUTH-003', 'パスキーを読み込めませんでした。', 'get returned null');
  const { error } = await supabase.auth.passkey.verifyAuthentication({ challengeId: start.challenge_id, credential: credential as never });
  if (error) throw passkeyServerError(error as { code?: string; message?: string });
}

/** この端末でパスキーを登録したことがあるか（ログインの画面にボタンを出すか） */
export async function hasPasskeyOnDevice(): Promise<boolean> {
  return (await AsyncStorage.getItem(STORAGE_KEYS.passkeyOnDevice).catch(() => null)) === '1';
}

export async function forgetPasskeyOnDevice(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEYS.passkeyOnDevice).catch(() => {});
}

export interface PasskeyItem {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export async function listPasskeys(): Promise<PasskeyItem[]> {
  const { data, error } = await supabase.auth.passkey.list();
  if (error) throw passkeyServerError(error as { code?: string; message?: string });
  return (data ?? []).map((p) => ({ id: p.id, name: p.friendly_name ?? 'パスキー', createdAt: p.created_at, lastUsedAt: p.last_used_at ?? null }));
}

export async function deletePasskey(id: string): Promise<void> {
  const { error } = await supabase.auth.passkey.delete({ passkeyId: id });
  if (error) throw passkeyServerError(error as { code?: string; message?: string });
}
