import { describe, expect, it } from 'vitest';
import { formatInviteCode, inviteStatus, isInviteCodeShape, normalizeInviteCode } from '../../src/lib/staff-invite';

describe('運営スタッフの招待コード', () => {
  it('空白・区切り・小文字・全角を読み替える', () => {
    expect(normalizeInviteCode(' k7m2-q9xa ')).toBe('K7M2Q9XA');
    expect(normalizeInviteCode('Ｋ７Ｍ２ーＱ９ＸＡ')).toBe('K7M2Q9XA');
    expect(normalizeInviteCode('K7M2 Q9XA')).toBe('K7M2Q9XA');
  });

  it('読み違えやすい I・O・0・1 を含むもの、長さの違うものはコードとして読まない', () => {
    expect(isInviteCodeShape('k7m2-q9xa')).toBe(true);
    expect(isInviteCodeShape('K7M2Q9XO')).toBe(false);
    expect(isInviteCodeShape('K7M2Q9X1')).toBe(false);
    expect(isInviteCodeShape('K7M2Q9X')).toBe(false);
    expect(isInviteCodeShape('')).toBe(false);
  });

  it('画面では4文字ずつ区切って出す', () => {
    expect(formatInviteCode('K7M2Q9XA')).toBe('K7M2-Q9XA');
  });

  it('使われた・取り消した・期限切れ・使える を見分ける', () => {
    const now = new Date('2026-12-08T12:00:00Z');
    const base = { used_at: null, revoked_at: null, expires_at: '2026-12-15T12:00:00Z' };
    expect(inviteStatus(base, now)).toBe('active');
    expect(inviteStatus({ ...base, used_at: '2026-12-09T00:00:00Z' }, now)).toBe('used');
    expect(inviteStatus({ ...base, revoked_at: '2026-12-09T00:00:00Z' }, now)).toBe('revoked');
    expect(inviteStatus({ ...base, expires_at: '2026-12-08T12:00:00Z' }, now)).toBe('expired');
  });
});
