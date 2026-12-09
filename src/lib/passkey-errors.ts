/** パスキーのエラーの見分けと、エラーコードへの置き換え（React Native に依存しない。試験から読むため） */
import { AppError } from './error-codes';

/** 取り消し（端末の画面で「キャンセル」）は、エラーとして出さない */
export function isPasskeyCancel(e: unknown): boolean {
  const text = e instanceof Error ? `${e.name} ${e.message}` : String((e as { message?: unknown })?.message ?? e);
  const code = String((e as { code?: unknown })?.code ?? '');
  return /cancel/i.test(text) || /cancel/i.test(code);
}

/** Supabase Auth のエラーコードを、アプリのエラーコードにする（docs/error-codes.md） */
export function passkeyServerError(err: { code?: string | null; message?: string | null }): AppError {
  const code = err.code ?? '';
  if (code === 'passkey_disabled') return new AppError('IJ-AUTH-004', 'パスキーでのログインは、まだ使えません。', code);
  if (code === 'webauthn_challenge_expired' || code === 'webauthn_challenge_not_found') {
    return new AppError('IJ-AUTH-005', '時間がたったため、確認をやり直してください。', code);
  }
  if (code === 'webauthn_credential_exists') return new AppError('IJ-AUTH-006', 'この端末のパスキーは、すでに登録されています。', code);
  if (code === 'too_many_passkeys') return new AppError('IJ-AUTH-006', '登録できるパスキーの数を超えています。使っていないものを削除してください。', code);
  if (code === 'webauthn_credential_not_found') {
    return new AppError('IJ-AUTH-007', 'このパスキーは登録されていないか、削除されています。メールなどでログインしてから、もう一度登録してください。', code);
  }
  return new AppError('IJ-AUTH-007', 'パスキーで本人確認ができませんでした。', `${code} ${err.message ?? ''}`.trim());
}
