import { describe, expect, it } from 'vitest';
import { formatLatLng, parseLatLng, pinUrl } from '../../src/lib/geo';
import { validateShopApplication, type ShopApplicationValues } from '../../src/lib/shop-application-form';

const base: ShopApplicationValues = {
  name: ' 〇〇自動車 ',
  address: '〇〇県〇〇市1-2-3',
  phone: '０１２-３４５-６７８９',
  businessHours: '',
  description: '',
  websiteUrl: '',
  services: ['車検'],
  location: null,
  contactName: '山田',
  contactEmail: '',
  message: '',
};

describe('掲載の申し込みの入力', () => {
  it('前後の空白を取り、全角の電話番号を半角にし、空の任意項目は null にする', () => {
    const { errors, input } = validateShopApplication(base);
    expect(errors).toEqual([]);
    expect(input).toMatchObject({
      name: '〇〇自動車',
      phone: '012-345-6789',
      latitude: null,
      longitude: null,
      business_hours: null,
      website_url: null,
      contact_email: null,
      message: null,
      services: ['車検'],
    });
  });

  it('現在地を使ったときは緯度・経度を入れる', () => {
    const { input } = validateShopApplication({ ...base, location: { latitude: 35.1, longitude: 135.2 } });
    expect(input).toMatchObject({ latitude: 35.1, longitude: 135.2 });
  });

  it('必須の項目と形の誤りを知らせる', () => {
    const { errors } = validateShopApplication({
      ...base,
      name: ' ',
      address: '',
      phone: 'でんわ',
      websiteUrl: 'http://example.com',
      contactName: '',
      contactEmail: 'mail',
    });
    expect(errors).toHaveLength(6);
  });

  it('長さの上限は DB の制約と同じ（文字数で数える）', () => {
    expect(validateShopApplication({ ...base, name: '店'.repeat(100) }).errors).toEqual([]);
    expect(validateShopApplication({ ...base, name: '店'.repeat(101) }).errors).toHaveLength(1);
    expect(validateShopApplication({ ...base, description: 'あ'.repeat(501) }).errors).toHaveLength(1);
  });
});

describe('緯度・経度の読み取り', () => {
  it.each([
    ['35.681236, 139.767125', { latitude: 35.681236, longitude: 139.767125 }],
    ['35.681236,139.767125', { latitude: 35.681236, longitude: 139.767125 }],
    ['35.681236 139.767125', { latitude: 35.681236, longitude: 139.767125 }],
    ['(35.68, 139.76)', { latitude: 35.68, longitude: 139.76 }],
    ['３５．６８、１３９．７６', { latitude: 35.68, longitude: 139.76 }],
    ['-33.86, 151.2', { latitude: -33.86, longitude: 151.2 }],
  ])('%s', (text, expected) => {
    expect(parseLatLng(text)).toEqual(expected);
  });

  it.each(['', '東京駅', '35.68', '95, 139', '35, 181', '35.68, 139.76, 10'])('読めない：%s', (text) => {
    expect(parseLatLng(text)).toBeNull();
  });

  it('書き出しと地図の URL', () => {
    expect(formatLatLng({ latitude: 35.6812364, longitude: 139.767125 })).toBe('35.681236, 139.767125');
    expect(pinUrl({ latitude: 35.68, longitude: 139.76 })).toBe('https://www.google.com/maps/search/?api=1&query=35.68,139.76');
  });
});
