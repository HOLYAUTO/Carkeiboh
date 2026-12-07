import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { StaffOnly } from '../../../components/StaffOnly';
import { AppText, Button, Card, ChoiceChips, DateField, Divider, ErrorView, Field, QueryFallback, Screen, SectionTitle, Segmented, ToggleRow } from '../../../components/ui';
import { alertError } from '../../../lib/alerts';
import { todayJst } from '../../../lib/data';
import { formatLatLng, mapSearchUrl, parseLatLng, pinUrl } from '../../../lib/geo';
import { saveShop, useManagedShops, type ManagedShopRow } from '../../../lib/managed-shops';
import { openUrl } from '../../../lib/maps';
import { SHOP_SERVICE_OPTIONS } from '../../../lib/shop-application-form';
import { SHOP_LISTING_KIND_LABELS, validateShopForm, type ShopListingKind } from '../../../lib/shop-listing';
import { spacing } from '../../../theme';

/** 掲載店を登録する・直す（運営スタッフ）。id が 'new' なら新しく登録する */
export default function EditShop() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <StaffOnly>{() => <Loader id={id} />}</StaffOnly>;
}

function Loader({ id }: { id: string }) {
  const shops = useManagedShops();
  if (id === 'new') return <Form current={null} />;
  if (!shops.isSuccess) return <QueryFallback queries={[shops]} />;
  const current = shops.data.find((s) => s.id === id);
  if (!current) return <ErrorView message="この掲載店は見つかりませんでした。" code="IJ-DB-004" />;
  return <Form current={current} />;
}

function Form({ current }: { current: ManagedShopRow | null }) {
  const qc = useQueryClient();
  const [name, setName] = useState(current?.name ?? '');
  const [address, setAddress] = useState(current?.address ?? '');
  const [phone, setPhone] = useState(current?.phone ?? '');
  const [locationText, setLocationText] = useState(current ? formatLatLng(current) : '');
  const [businessHours, setBusinessHours] = useState(current?.business_hours ?? '');
  const [description, setDescription] = useState(current?.description ?? '');
  const [websiteUrl, setWebsiteUrl] = useState(current?.website_url ?? '');
  const [services, setServices] = useState<string[]>(current?.services ?? []);
  const [listingKind, setListingKind] = useState<ShopListingKind>(current?.listing_kind ?? 'ad');
  const [displayPriority, setDisplayPriority] = useState(String(current?.display_priority ?? 0));
  const [isPublished, setIsPublished] = useState(current?.is_published ?? false);
  const [startsOn, setStartsOn] = useState<string | null>(current?.listing_starts_on ?? todayJst());
  const [endsOn, setEndsOn] = useState<string | null>(current?.listing_ends_on ?? null);
  const [busy, setBusy] = useState(false);
  const location = parseLatLng(locationText);

  // 選択肢に無い作業（申し込みから写したものや、以前 SQL で入れたもの）も残して選べるようにする
  const serviceOptions = [...SHOP_SERVICE_OPTIONS, ...(current?.services ?? []).filter((s) => !(SHOP_SERVICE_OPTIONS as readonly string[]).includes(s))];
  const toggleService = (s: string) =>
    setServices((list) => (list.includes(s) ? list.filter((x) => x !== s) : serviceOptions.filter((x) => x === s || list.includes(x))));

  const save = async () => {
    const { errors, input } = validateShopForm({
      name,
      address,
      phone,
      locationText,
      businessHours,
      description,
      websiteUrl,
      services,
      listingKind,
      displayPriority,
      isPublished,
      listingStartsOn: startsOn,
      listingEndsOn: endsOn,
    });
    if (!input) {
      Alert.alert('入力を確認してください', errors.join('\n'));
      return;
    }
    setBusy(true);
    try {
      await saveShop(input, current?.id);
      await Promise.all([qc.invalidateQueries({ queryKey: ['managedShops'] }), qc.invalidateQueries({ queryKey: ['shops'] })]);
      router.back();
    } catch (e) {
      alertError('保存できませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <SectionTitle>お店の情報</SectionTitle>
      <Card>
        <Field label="店舗の名前" value={name} onChangeText={setName} maxLength={100} />
        <Field label="住所" value={address} onChangeText={setAddress} maxLength={200} />
        <Field label="電話番号（任意）" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} placeholder="0000-00-0000" />
        <Field label="営業時間（任意）" value={businessHours} onChangeText={setBusinessHours} maxLength={200} placeholder="例：9:00〜18:00（日曜定休）" />
        <Field label="Webサイト（任意）" value={websiteUrl} onChangeText={setWebsiteUrl} autoCapitalize="none" keyboardType="url" placeholder="https://" />
        <Field label="お店の紹介（任意・500文字まで）" value={description} onChangeText={setDescription} maxLength={500} multiline textAlignVertical="top" />
        <View style={{ gap: 6 }}>
          <AppText variant="label">対応できる作業</AppText>
          <ChoiceChips options={serviceOptions.map((s) => ({ value: s, label: s }))} value={services} onChange={toggleService} />
        </View>
        <Divider />
        <Field
          label="店舗の位置（緯度, 経度）"
          value={locationText}
          onChangeText={setLocationText}
          autoCapitalize="none"
          keyboardType="numbers-and-punctuation"
          placeholder="35.681236, 139.767125"
          hint="Google マップで店舗を長押しすると出る「緯度, 経度」を貼り付けます。"
        />
        {locationText.trim() !== '' && !location && <AppText variant="caption">緯度・経度の形で読めません。</AppText>}
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Button
              title="住所で地図を開く"
              variant="plain"
              icon="search-outline"
              disabled={!address.trim()}
              onPress={() => openUrl(mapSearchUrl(`${name} ${address}`.trim()))}
            />
          </View>
          {location && (
            <View style={{ flex: 1 }}>
              <Button title="位置を地図で確かめる" variant="plain" icon="map-outline" onPress={() => openUrl(pinUrl(location))} />
            </View>
          )}
        </View>
      </Card>

      <SectionTitle>掲載</SectionTitle>
      <Card>
        <View style={{ gap: 6 }}>
          <AppText variant="label">種類</AppText>
          <Segmented<ShopListingKind>
            options={[
              { value: 'ad', label: '宣伝広告' },
              { value: 'own', label: 'たにぐち自動車の店舗' },
            ]}
            value={listingKind}
            onChange={setListingKind}
          />
          <AppText variant="caption">
            {SHOP_LISTING_KIND_LABELS[listingKind]}。
            {listingKind === 'ad' ? '利用者の画面に「PR・広告」と表示します。' : '広告ではないので「PR」は付けません。'}
          </AppText>
        </View>
        <DateField label="掲載の開始日" value={startsOn} onChange={setStartsOn} />
        <DateField label="掲載の終了日（任意・この日まで）" value={endsOn} onChange={setEndsOn} optional />
        <Field
          label="表示の優先度"
          value={displayPriority}
          onChangeText={setDisplayPriority}
          keyboardType="numbers-and-punctuation"
          hint="距離がほぼ同じ（100m 未満の差）とき、また現在地が分からないときに、大きい方を上に出します。"
        />
        <Divider />
        <ToggleRow
          title="公開する"
          description={
            listingKind === 'ad'
              ? 'オンにすると、掲載期間中に利用者の画面に出します。掲載料のお支払い（ご契約）を確かめてからオンにしてください。'
              : 'オンにすると、掲載期間中に利用者の画面に出します。'
          }
          value={isPublished}
          onChange={setIsPublished}
        />
      </Card>

      <Button title={current ? '保存する' : '登録する'} loading={busy} onPress={save} />
    </Screen>
  );
}
