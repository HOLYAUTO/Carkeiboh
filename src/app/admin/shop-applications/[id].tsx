import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { StaffOnly } from '../../../components/StaffOnly';
import { AppText, Badge, Button, Card, DateField, Divider, ErrorView, Field, QueryFallback, Screen, SectionTitle, ToggleRow } from '../../../components/ui';
import { alertError, askToConfirm } from '../../../lib/alerts';
import { todayJst } from '../../../lib/data';
import { jstDateTime } from '../../../lib/format';
import { formatLatLng, mapSearchUrl, parseLatLng, pinUrl, telUrl } from '../../../lib/geo';
import { openUrl } from '../../../lib/maps';
import {
  approveShopApplication,
  rejectShopApplication,
  SHOP_APPLICATION_STATUS_LABELS,
  useManagedShopApplications,
  type ShopApplicationRow,
} from '../../../lib/shop-applications';
import { spacing } from '../../../theme';

/** 掲載の申し込みの審査（運営スタッフ）。承認すると掲載店（shops）に登録し、見送るときは理由を申し込んだ方に返す */
export default function ReviewShopApplication() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <StaffOnly>{() => <Loader id={id} />}</StaffOnly>;
}

function Loader({ id }: { id: string }) {
  const list = useManagedShopApplications();
  if (!list.isSuccess) return <QueryFallback queries={[list]} />;
  const app = list.data.find((a) => a.id === id);
  if (!app) return <ErrorView message="この申し込みは見つかりませんでした（申し込んだ方がアカウントを削除した場合など）。" code="IJ-DB-004" />;
  return <Review app={app} />;
}

function Row({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <View style={{ gap: 2 }}>
      <AppText variant="label">{label}</AppText>
      <AppText selectable>{value}</AppText>
    </View>
  );
}

function Review({ app }: { app: ShopApplicationRow }) {
  const qc = useQueryClient();
  const applied = app.latitude != null && app.longitude != null ? { latitude: app.latitude, longitude: app.longitude } : null;
  const [locationText, setLocationText] = useState(applied ? formatLatLng(applied) : '');
  const [publish, setPublish] = useState(false);
  const [startsOn, setStartsOn] = useState<string | null>(todayJst());
  const [endsOn, setEndsOn] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const location = parseLatLng(locationText);
  const pending = app.status === 'pending';

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['managedShopApplications'] }),
      qc.invalidateQueries({ queryKey: ['managedShops'] }),
      qc.invalidateQueries({ queryKey: ['shops'] }),
    ]);

  const approve = async () => {
    const errors: string[] = [];
    if (!location) errors.push('店舗の位置（緯度, 経度）を入れてください。例：35.681236, 139.767125');
    if (!startsOn) errors.push('掲載の開始日を選んでください。');
    if (startsOn && endsOn && endsOn < startsOn) errors.push('掲載の終了日は、開始日より後にしてください。');
    if ([...note.trim()].length > 500) errors.push('申し込んだ方への連絡は500文字までです。');
    if (errors.length > 0) {
      Alert.alert('入力を確認してください', errors.join('\n'));
      return;
    }
    const ok = await askToConfirm(
      '承認して掲載店に登録しますか',
      publish ? `${app.name}を掲載店に登録し、${startsOn}から利用者の画面に出します。` : `${app.name}を掲載店に登録します（公開はしません）。`,
      { cancel: 'キャンセル', ok: '承認する' },
    );
    if (!ok) return;
    setBusy(true);
    try {
      await approveShopApplication({
        id: app.id,
        latitude: location!.latitude,
        longitude: location!.longitude,
        publish,
        listingStartsOn: startsOn!,
        listingEndsOn: endsOn,
        reviewNote: note.trim() || null,
      });
      await refresh();
      router.back();
    } catch (e) {
      alertError('承認できませんでした', e);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if ([...note.trim()].length > 500) {
      Alert.alert('入力を確認してください', '申し込んだ方への連絡は500文字までです。');
      return;
    }
    const ok = await askToConfirm(
      '今回は見送りますか',
      note.trim() ? '「申し込んだ方への連絡」の文が、申し込んだ方の画面に出ます。' : '理由を書かずに見送ります。申し込んだ方への連絡の欄に理由を書くこともできます。',
      { cancel: 'キャンセル', ok: '見送る' },
    );
    if (!ok) return;
    setBusy(true);
    try {
      await rejectShopApplication(app.id, note.trim() || null);
      await refresh();
      router.back();
    } catch (e) {
      alertError('見送りにできませんでした', e);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Badge label={SHOP_APPLICATION_STATUS_LABELS[app.status]} tone={pending ? 'caution' : app.status === 'approved' ? 'accent' : 'neutral'} />
        <AppText variant="heading">{app.name}</AppText>
        <AppText variant="caption">
          {jstDateTime(app.created_at)} に申し込み{app.reviewed_at ? `・${jstDateTime(app.reviewed_at)} に審査` : ''}
        </AppText>
        <Row label="住所" value={app.address} />
        <Row label="電話番号（掲載する）" value={app.phone} />
        <Row label="営業時間" value={app.business_hours} />
        <Row label="Webサイト" value={app.website_url} />
        <Row label="対応できる作業" value={app.services.length > 0 ? app.services.join('・') : null} />
        <Row label="お店の紹介" value={app.description} />
        <Row label="店舗の位置（申し込んだ方が現在地で送ったもの）" value={applied ? formatLatLng(applied) : '（なし）'} />
      </Card>

      <SectionTitle>ご担当者さま（掲載しない）</SectionTitle>
      <Card>
        <Row label="お名前" value={app.contact_name} />
        <Row label="メールアドレス" value={app.contact_email} />
        <Row label="ご要望・ご質問" value={app.message} />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Button title="電話する" variant="secondary" icon="call-outline" onPress={() => openUrl(telUrl(app.phone))} />
          </View>
          {app.contact_email && (
            <View style={{ flex: 1 }}>
              <Button title="メールする" variant="secondary" icon="mail-outline" onPress={() => openUrl(`mailto:${app.contact_email}`)} />
            </View>
          )}
        </View>
      </Card>

      {pending ? (
        <>
          <SectionTitle>審査</SectionTitle>
          <Card>
            <Field
              label="店舗の位置（緯度, 経度）"
              value={locationText}
              onChangeText={setLocationText}
              autoCapitalize="none"
              keyboardType="numbers-and-punctuation"
              placeholder="35.681236, 139.767125"
              hint="Google マップで店舗を長押しすると出る「緯度, 経度」を貼り付けます。地図に出す位置と、近い順の並べ替えに使います。"
            />
            {locationText.trim() !== '' && !location && <AppText variant="caption">緯度・経度の形で読めません。</AppText>}
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Button title="住所で地図を開く" variant="plain" icon="search-outline" onPress={() => openUrl(mapSearchUrl(`${app.name} ${app.address}`))} />
              </View>
              {location && (
                <View style={{ flex: 1 }}>
                  <Button title="位置を地図で確かめる" variant="plain" icon="map-outline" onPress={() => openUrl(pinUrl(location))} />
                </View>
              )}
            </View>
            <Divider />
            <DateField label="掲載の開始日" value={startsOn} onChange={setStartsOn} />
            <DateField label="掲載の終了日（任意・この日まで）" value={endsOn} onChange={setEndsOn} optional />
            <ToggleRow
              title="公開する"
              description="アプリからの申し込みは宣伝広告（掲載料をいただく）として登録し、「PR・広告」と表示します。オフのままなら登録だけで利用者の画面には出しません（ご契約・掲載料のお支払いを確かめてから公開する場合）。"
              value={publish}
              onChange={setPublish}
            />
            <Divider />
            <Field
              label="申し込んだ方への連絡（任意・500文字まで）"
              value={note}
              onChangeText={setNote}
              maxLength={500}
              multiline
              textAlignVertical="top"
              hint="承認・見送りのどちらでも、申し込んだ方の画面に出ます。見送るときは理由を書いてください。"
            />
          </Card>
          <View style={{ gap: spacing.sm }}>
            <Button title="承認して掲載店に登録する" loading={busy} onPress={approve} />
            <Button title="今回は見送る" variant="destructive" disabled={busy} onPress={reject} />
          </View>
        </>
      ) : (
        <Card>
          <Row label="申し込んだ方への連絡" value={app.review_note ?? '（なし）'} />
          {app.status === 'approved' && app.shop_id && (
            <>
              <AppText variant="caption">掲載店の内容の変更・公開の切り替え・掲載の終了は、掲載店の管理で行います。</AppText>
              <Button
                title="掲載店を開く"
                variant="secondary"
                icon="storefront-outline"
                onPress={() => router.push({ pathname: '/admin/shops/[id]', params: { id: app.shop_id! } })}
              />
            </>
          )}
        </Card>
      )}
    </Screen>
  );
}
