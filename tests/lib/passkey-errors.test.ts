import { describe, expect, it } from 'vitest';
import { isPasskeyCancel, passkeyServerError } from '../../src/lib/passkey-errors';

describe('パスキーのエラー', () => {
  it.each([
    ['passkey_disabled', 'IJ-AUTH-004'],
    ['webauthn_challenge_expired', 'IJ-AUTH-005'],
    ['webauthn_challenge_not_found', 'IJ-AUTH-005'],
    ['webauthn_credential_exists', 'IJ-AUTH-006'],
    ['too_many_passkeys', 'IJ-AUTH-006'],
    ['webauthn_credential_not_found', 'IJ-AUTH-007'],
    ['webauthn_verification_failed', 'IJ-AUTH-007'],
  ])('%s は %s', (code, expected) => {
    expect(passkeyServerError({ code }).code).toBe(expected);
  });

  it('端末の画面での取り消しを見分ける', () => {
    expect(isPasskeyCancel(new Error('UserCancelled'))).toBe(true);
    expect(isPasskeyCancel({ code: 'ERR_USER_CANCELLED', message: 'x' })).toBe(true);
    expect(isPasskeyCancel(new Error('The operation couldn’t be completed'))).toBe(false);
  });
});
