import { describe, expect, it } from 'vitest';
import { isShopLive, shopListingStatus, validateShopForm, type ShopFormValues } from '../../src/lib/shop-listing';

const today = '2026-12-05';
const listing = (is_published: boolean, listing_starts_on: string, listing_ends_on: string | null) => ({ is_published, listing_starts_on, listing_ends_on });

describe('掲載の状態', () => {
  it.each([
    [listing(true, '2026-12-01', null), 'live', true],
    [listing(true, '2026-12-05', '2026-12-05'), 'live', true],
    [listing(false, '2026-12-01', null), 'draft', false],
    [listing(true, '2026-12-06', null), 'scheduled', false],
    [listing(true, '2026-11-01', '2026-12-04'), 'ended', false],
  ] as const)('%o → %s', (s, status, live) => {
    expect(shopListingStatus(s, today)).toBe(status);
    expect(isShopLive(s, today)).toBe(live);
  });
});

const base: ShopFormValues = {
  name: ' 株式会社たにぐち自動車 ',
  address: '〇〇県〇〇市1-2-3',
  phone: '',
  locationText: '35.1, 135.2',
  businessHours: '',
  description: '',
  websiteUrl: '',
  services: ['車検'],
  listingKind: 'own',
  displayPriority: '100',
  isPublished: true,
  listingStartsOn: '2026-12-05',
  listingEndsOn: null,
};

describe('掲載店の登録・変更の入力', () => {
  it('電話は任意。位置と優先度を数にする', () => {
    const { errors, input } = validateShopForm(base);
    expect(errors).toEqual([]);
    expect(input).toMatchObject({ name: '株式会社たにぐち自動車', phone: null, latitude: 35.1, longitude: 135.2, display_priority: 100, listing_kind: 'own' });
  });

  it('位置・優先度・期間の誤りを知らせ、保存する形を返さない', () => {
    const { errors, input } = validateShopForm({ ...base, locationText: '東京', displayPriority: '1.5', listingStartsOn: '2026-12-05', listingEndsOn: '2026-12-01' });
    expect(errors).toHaveLength(3);
    expect(input).toBeNull();
  });

  it('電話を入れたときは形を確かめる', () => {
    expect(validateShopForm({ ...base, phone: 'でんわ' }).errors).toHaveLength(1);
    expect(validateShopForm({ ...base, phone: '０１２-３４５-６７８９' }).input?.phone).toBe('012-345-6789');
  });
});
