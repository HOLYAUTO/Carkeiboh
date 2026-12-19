import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { AppText, Badge, Button, Card, ChoiceChips, Disclosure, Field, QueryFallback, Screen, SectionTitle } from '../../components/ui';
import { alertError, confirmDestructive } from '../../lib/alerts';
import { APP_OWNER, DEVELOPER } from '../../lib/config';
import { jstDate } from '../../lib/format';
import { SHOP_SERVICE_OPTIONS, validateShopApplication } from '../../lib/shop-application-form';
import {
  SHOP_APPLICATION_STATUS_LABELS,
  submitShopApplication,
  useMyShopApplications,
  withdrawShopApplication,
  type ShopApplicationRow,
} from '../../lib/shop-applications';

/**
 * 整備工場の掲載の申し込み（整備工場の方向け）。「整備工場」タブの一番下から開く。
 * 審査中の申し込みがあるあいだは、その状態だけを出し、新しい申し込みの入力は出さない（DB でも1人1件まで）
 */
export default function ApplyShop() {
  const mine = useMyShopApplications();
  if (!mine.isSuccess) return <QueryFallback queries={[mine]} />;
  const pending = mine.data.find((a) => a.status === 'pending');
  const past = mine.data.filter((a) => a.status !== 'pending');

  return (
    <Screen>
      <Card>
        <AppText variant="heading">イジログに掲載しませんか</AppText>
        <AppText>「整備工場」タブに「PR・広告」として近い順で表示され、ルート検索・電話・Webサイトから来店につながります。</AppText>
        {/* 料金の条件は畳まずに出す（申し込む前に分かるように） */}
        <AppText variant="caption">
          宣伝広告として、{APP_OWNER}が掲載料（期間ごとの前払い）をいただきます。金額と条件は審査のあとにご連絡します。申し込みだけでは料金はかかりません。
        </AppText>
      </Card>

      {pending ? <PendingCard app={pending} /> : <ApplyForm />}

      {past.length > 0 && (
        <Card>
          <Disclosure title="これまでの申し込み" summary={`${past.length}件`}>
            {past.map((a) => (
              <ApplicationSummary key={a.id} app={a} />
            ))}
          </Disclosure>
        </Card>
      )}
    </Screen>
  );
}

function ApplicationSummary({ app }: { app: ShopApplicationRow }) {
  return (
    <Card>
      <Badge label={SHOP_APPLICATION_STATUS_LABELS[app.status]} tone={app.status === 'approved' ? 'accent' : app.status === 'pending' ? 'caution' : 'neutral'} />
      <AppText variant="heading">{app.name}</AppText>
      <AppText variant="caption">
        {jstDate(app.created_at)} に申し込み{app.reviewed_at ? `・${jstDate(app.reviewed_at)} に審査` : ''}
      </AppText>
      {app.review_note && (
        <View style={{ gap: 2 }}>
          <AppText variant="label">運営からの連絡</AppText>
          <AppText selectable>{app.review_note}</AppText>
        </View>
      )}
    </Card>
  );
}

function PendingCard({ app }: { app: ShopApplicationRow }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const withdraw = () =>
    confirmDestructive({
      title: '申し込みを取り下げますか',
      message: '取り下げたあと、もう一度申し込めます。',
      confirmText: '取り下げる',
      errorTitle: '取り下げられませんでした',
      setBusy,
      action: async () => {
        await withdrawShopApplication(app.id);
        await qc.invalidateQueries({ queryKey: ['myShopApplications'] });
      },
    });

  return (
    <>
      <ApplicationSummary app={app} />
      <AppText variant="caption">
        結果はこの画面と、{app.contact_name}さまのお電話{app.contact_email ? '・メール' : ''}にお知らせします。直すときは、取り下げてから申し込み直してください。
      </AppText>
      <Button title="申し込みを取り下げる" variant="plain" disabled={busy} onPress={withdraw} />
    </>
  );
}

function ApplyForm() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [businessHours, setBusinessHours] = useState('');
  const [description, setDescription] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [services, setServices] = useState<string[]>([]);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const toggleService = (s: string) =>
    setServices((list) => (list.includes(s) ? list.filter((x) => x !== s) : SHOP_SERVICE_OPTIONS.filter((x) => x === s || list.includes(x))));

  const submit = async () => {
    const { errors, input } = validateShopApplication({
      name,
      address,
      phone,
      businessHours,
      description,
      websiteUrl,
      services,
      contactName,
      contactEmail,
      message,
    });
    if (errors.length > 0) {
      Alert.alert('入力を確認してください', errors.join('\n'));
      return;
    }
    setBusy(true);
    try {
      await submitShopApplication(input);
      await qc.invalidateQueries({ queryKey: ['myShopApplications'] });
      Alert.alert('申し込みました', '審査の結果は、この画面とご担当者さまへのご連絡でお知らせします。');
    } catch (e) {
      alertError('申し込めませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SectionTitle>お店の情報（掲載する内容）</SectionTitle>
      <Card>
        <Field label="店舗の名前" value={name} onChangeText={setName} maxLength={100} placeholder="例：〇〇自動車 〇〇店" />
        <Field label="住所" value={address} onChangeText={setAddress} maxLength={200} placeholder="例：〇〇県〇〇市〇〇町1-2-3" />
        <Field label="電話番号（予約・問い合わせ用に掲載）" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} placeholder="0000-00-0000" />
        <Field label="営業時間（任意）" value={businessHours} onChangeText={setBusinessHours} maxLength={200} placeholder="例：9:00〜18:00（日曜定休）" />
        <Field label="Webサイト（任意）" value={websiteUrl} onChangeText={setWebsiteUrl} autoCapitalize="none" keyboardType="url" placeholder="https://" />
        <Field
          label="お店の紹介（任意・500文字まで）"
          value={description}
          onChangeText={setDescription}
          maxLength={500}
          multiline
          textAlignVertical="top"
        />
        <View style={{ gap: 6 }}>
          <AppText variant="label">対応できる作業（任意・いくつでも）</AppText>
          <ChoiceChips options={SHOP_SERVICE_OPTIONS.map((s) => ({ value: s, label: s }))} value={services} onChange={toggleService} />
        </View>
        <AppText variant="caption">地図の位置は、運営が住所から入れます。</AppText>
      </Card>

      <SectionTitle>ご担当者さま（掲載はしません）</SectionTitle>
      <Card>
        <Field label="お名前" value={contactName} onChangeText={setContactName} maxLength={50} placeholder="例：山田 太郎" />
        <Field
          label="メールアドレス（任意）"
          value={contactEmail}
          onChangeText={setContactEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          maxLength={254}
          hint="審査・ご契約のご連絡は、上の電話番号か、このメールアドレスにいたします。"
        />
        <Field label="ご要望・ご質問（任意）" value={message} onChangeText={setMessage} maxLength={1000} multiline textAlignVertical="top" />
      </Card>

      <AppText variant="caption">
        入力した内容は、{APP_OWNER}と{DEVELOPER}（委託先）が審査とご連絡に使います。審査の結果、お断りすることがあります。
      </AppText>
      <Button title="掲載を申し込む" loading={busy} onPress={submit} />
    </>
  );
}
