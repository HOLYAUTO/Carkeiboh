import { describe, expect, it } from 'vitest';
import { dialUrl, isValidPhone, normalizePhone } from '../../src/lib/emergency';

describe('緊急時の連絡先の電話番号', () => {
  it('形を確かめる', () => {
    expect(isValidPhone('0120-000-000')).toBe(true);
    expect(isValidPhone('#8139')).toBe(true);
    expect(isValidPhone('+81 3 1234 5678')).toBe(true);
    expect(isValidPhone('abc')).toBe(false);
    expect(isValidPhone('##')).toBe(false);
  });
  it('全角を半角にそろえる', () => {
    expect(normalizePhone('０１２０ー０００ー０００')).toBe('0120-000-000');
    expect(normalizePhone('＃８１３９')).toBe('#8139');
  });
  it('電話の URL は記号を取り除き、# を %23 にする', () => {
    expect(dialUrl('0120-000-000')).toBe('tel:0120000000');
    expect(dialUrl('#8139')).toBe('tel:%238139');
  });
});
