/**
 * 運営スタッフの招待コード（supabase/migrations/20261208000002_staff_invites.sql）。
 * コードは読み違えやすい I・O・0・1 を除いた8文字。画面では XXXX-XXXX と区切って出す。
 * React Native に依存しない（試験から読むため）
 */

export const INVITE_CODE_LENGTH = 8;
const INVITE_CODE_PATTERN = /^[2-9A-HJ-NP-Z]{8}$/;

/** 入力されたコードを DB の形にする（空白・区切りを除き、大文字にする） */
export function normalizeInviteCode(text: string): string {
  return text.normalize('NFKC').replace(/[\s\-ー‐―]/g, '').toUpperCase();
}

/** DB の形のコードとして読めるか */
export function isInviteCodeShape(text: string): boolean {
  return INVITE_CODE_PATTERN.test(normalizeInviteCode(text));
}

/** 画面に出す形（ABCD-EFGH） */
export function formatInviteCode(code: string): string {
  return code.length === INVITE_CODE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export type InviteStatus = 'active' | 'used' | 'revoked' | 'expired';

export const INVITE_STATUS_LABELS: Record<InviteStatus, string> = {
  active: '使える',
  used: '使われた',
  revoked: '取り消した',
  expired: '期限切れ',
};

export function inviteStatus(
  invite: { used_at: string | null; revoked_at: string | null; expires_at: string },
  now: Date = new Date(),
): InviteStatus {
  if (invite.used_at) return 'used';
  if (invite.revoked_at) return 'revoked';
  if (new Date(invite.expires_at).getTime() <= now.getTime()) return 'expired';
  return 'active';
}
