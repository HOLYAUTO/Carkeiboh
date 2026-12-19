import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import { AppText, Badge, Card, Disclosure, Divider, ListRow, QueryFallback, Screen, ScreenHeader, SectionTitle } from '../../components/ui';
import { NotificationsButton } from '../../components/NotificationsButton';
import { signOut, useAuth } from '../../lib/auth';
import { APP_OWNER, config, DEVELOPER } from '../../lib/config';
import { useInvalidate, useVehicleBundle } from '../../lib/data';
import { fullDate } from '../../lib/format';
import { useManagedShopApplications } from '../../lib/shop-applications';
import { STAFF_ORG_LABELS, useStaff } from '../../lib/staff';
import { invokeFunction } from '../../lib/supabase';
import { ACCENTS, BASES } from '../../palettes';
import { spacing, useTheme } from '../../theme';
import { FREE_VEHICLE_LIMIT } from '@domain/billing.ts';
import { toJstDate } from '@domain/dates.ts';
import { useFuelDetectMode, type FuelDetectMode } from '../../lib/fuel-detect';
import { confirmDestructive } from '../../lib/alerts';

const FUEL_DETECT_LABELS: Record<FuelDetectMode, string> = {
  on_open: 'スタンドでアプリを開いたときに知らせる',
  after_visit: 'スタンドを出たら通知する',
  off: '使わない',
};

export default function Settings() {
  const { bundle } = useVehicleBundle();
  const { session } = useAuth();
  const invalidate = useInvalidate();
  const staff = useStaff();
  // 運営スタッフにだけ、審査中の掲載の申し込みの数を出す
  const shopApplications = useManagedShopApplications(!!staff.data);
  const pendingApplications = shopApplications.data?.filter((a) => a.status === 'pending').length ?? 0;
  const { choice } = useTheme();
  const fuelMode = useFuelDetectMode();
  const [busy, setBusy] = useState(false);

  if (!bundle.isSuccess) return <QueryFallback queries={[bundle]} />;
  const { vehicle, ledraLink } = bundle.data;
  // 家族から共有されたクルマでは、持ち主だけが使う設定（車両情報・車検証・期限・決まった支出・確定申告・整備工場との連携）を出さない
  const owner = vehicle.user_id === session?.user.id;
  const linked = ledraLink?.status === 'active';

  const unlink = () =>
    confirmDestructive({
      title: '整備工場との連携を解除しますか',
      message: '解除すると、以後のオイル交換の記録は取り込まれません。取り込み済みの記録は残ります。',
      confirmText: '解除する',
      errorTitle: '解除できませんでした',
      setBusy,
      action: async () => {
        await invokeFunction('ledra-unlink', { linkId: ledraLink!.id });
        await invalidate();
      },
    });

  const deleteAccount = () =>
    confirmDestructive({
      title: 'アカウントを削除しますか',
      message:
        '登録したクルマ・記録・維持費など、すべてのデータが削除され、元に戻せません。整備工場との連携も解除されます。\n\n複数台プランをお申し込みの場合は、先に App Store／Google Play の設定から解約してください（アカウントを削除しても解約にはなりません）。',
      confirmText: '削除する',
      errorTitle: '削除できませんでした',
      setBusy,
      action: async () => {
        await invokeFunction('delete-account');
        await signOut();
      },
    });

  const openLegal = (url: string) => {
    if (url) Linking.openURL(url);
    else Alert.alert('準備中です', '文面の公開後に表示されます。');
  };

  return (
    <Screen header={<ScreenHeader tag="SETTINGS" title="設定" right={<NotificationsButton />} />}>
      <SectionTitle>クルマ</SectionTitle>
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <ListRow title="クルマの切り替え・追加" detail={`${FREE_VEHICLE_LIMIT}台まで無料`} onPress={() => router.push('/vehicles')} />
        <Divider />
        {owner && (
          <>
          <ListRow title="車両情報と周期" detail={vehicle.name} onPress={() => router.push('/settings/vehicle')} />
          <Divider />
          </>
        )}
        {owner && (
          <>
          <ListRow title="車検・点検・保険の期限" onPress={() => router.push('/settings/deadlines')} />
          <Divider />
          </>
        )}
        {owner && (
          <>
          <ListRow title="車検証" onPress={() => router.push('/settings/certificate')} />
          <Divider />
          </>
        )}
        <ListRow title="消耗品・空気圧" onPress={() => router.push('/consumables')} />
        <Divider />
        <ListRow title="記録の一覧" onPress={() => router.push('/records')} />
        <Divider />
        <ListRow title="家族で共有" onPress={() => router.push('/family')} />
      </Card>
      {/* ときどき使う道具は、ふだん畳んでおく */}
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <Disclosure title="そのほかの機能" summary={`${owner ? 9 : 7}件`}>
          <ListRow title="緊急時の連絡先" onPress={() => router.push('/emergency')} />
          <Divider />
          <ListRow title="愛車の健康診断" onPress={() => router.push('/reports/health')} />
          <Divider />
          <ListRow title="気になる症状" onPress={() => router.push('/settings/symptoms')} />
          <Divider />
          <ListRow title="タイヤの保管" onPress={() => router.push('/tire-storage')} />
          <Divider />
          <ListRow title="走行距離とメーター交換" onPress={() => router.push('/settings/odometer')} />
          <Divider />
          {owner && (
            <>
            <ListRow title="決まった支出" detail="保険・ローン・駐車場など" onPress={() => router.push('/settings/recurring')} />
            <Divider />
            </>
          )}
          {owner && (
            <>
            <ListRow title="確定申告用のまとめ" onPress={() => router.push('/settings/tax-report')} />
            <Divider />
            </>
          )}
          <ListRow title="購入前の維持費の比較" onPress={() => router.push('/reports/purchase-compare')} />
          <Divider />
          <ListRow title="距離の単位" detail="km・mile" onPress={() => router.push('/settings/units')} />
        </Disclosure>
      </Card>

      <SectionTitle>表示</SectionTitle>
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <ListRow title="通知" onPress={() => router.push('/notifications')} />
        <Divider />
        <ListRow title="給油の記録のしかた" detail={FUEL_DETECT_LABELS[fuelMode.data ?? 'off']} onPress={() => router.push('/fuel-detect')} />
        <Divider />
        <ListRow title="お祝い・記念日" onPress={() => router.push('/settings/celebrations')} />
        <Divider />
        <ListRow title="画面の色" detail={`${BASES[choice.base].label}・${ACCENTS[choice.accent].label}`} onPress={() => router.push('/settings/appearance')} />
        <Divider />
        <ListRow title="お知らせ" onPress={() => router.push('/announcements')} />
      </Card>

      <SectionTitle>紹介</SectionTitle>
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <ListRow title="アプリを紹介する" onPress={() => router.push('/share')} />
      </Card>

      {owner && <SectionTitle>整備工場との連携</SectionTitle>}
      {owner && (
      <Card>
        {linked ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <AppText variant="heading">連携中</AppText>
              <Badge label="記録を受け取り中" />
            </View>
            <AppText variant="caption">
              {ledraLink!.consent.shop_name ? `${ledraLink!.consent.shop_name}・` : ''}
              {fullDate(toJstDate(new Date(ledraLink!.consented_at)))} に連携
              {ledraLink!.last_synced_at ? `／最終取得 ${fullDate(toJstDate(new Date(ledraLink!.last_synced_at)))}` : ''}
            </AppText>
            <ListRow title="連携を解除する" destructive onPress={busy ? undefined : unlink} />
          </>
        ) : (
          <>
            {ledraLink?.status === 'revoked_by_provider' && (
              <AppText variant="caption">
                整備工場側で連携が終了しました（所有者の変更など）。
              </AppText>
            )}
            <AppText variant="caption">
              整備工場の「イジログ連携用QR」を読み取ると、オイル交換の記録が自動で届きます。
            </AppText>
            <ListRow title="QRコードを読み取って連携する" onPress={() => router.push('/ledra/scan')} />
          </>
        )}
      </Card>
      )}

      {staff.data && (
        <>
          <SectionTitle>運営メニュー</SectionTitle>
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            <AppText variant="caption" style={{ paddingTop: spacing.sm }}>{STAFF_ORG_LABELS[staff.data.org]}のスタッフ</AppText>
            <ListRow title="お知らせの管理" onPress={() => router.push('/admin/announcements')} />
            <Divider />
            <ListRow title="スポンサー広告の管理" onPress={() => router.push('/admin/sponsors')} />
            <Divider />
            <ListRow title="掲載店の管理" onPress={() => router.push('/admin/shops')} />
            <Divider />
            <ListRow
              title="整備工場の掲載の申し込み"
              right={pendingApplications > 0 ? <Badge label={`審査中 ${pendingApplications}件`} tone="caution" /> : undefined}
              onPress={() => router.push('/admin/shop-applications')}
            />
            <Divider />
            <ListRow title="運営スタッフの管理" onPress={() => router.push('/admin/staff')} />
            <Divider />
            <ListRow title="パスキー（試験中）" onPress={() => router.push('/settings/passkeys')} />
          </Card>
        </>
      )}

      <SectionTitle>アカウント</SectionTitle>
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <ListRow title="利用規約" onPress={() => openLegal(config.termsUrl)} />
        <Divider />
        <ListRow title="プライバシーポリシー" onPress={() => openLegal(config.privacyUrl)} />
        <Divider />
        <ListRow title="アプリのロック" onPress={() => router.push('/settings/security')} />
        <Divider />
        {staff.isSuccess && !staff.data && (
          <>
            <ListRow title="運営スタッフの招待コードを入れる" onPress={() => router.push('/settings/staff-invite')} />
            <Divider />
          </>
        )}
        <ListRow title="ログアウト" onPress={() => signOut()} />
        <Divider />
        <ListRow title="アカウントを削除する" destructive onPress={busy ? undefined : deleteAccount} />
      </Card>

      <AppText variant="caption" style={{ textAlign: 'center', marginTop: spacing.md }}>
        イジログは{APP_OWNER}のアプリです。{'\n'}開発・管理：{DEVELOPER}（{APP_OWNER}の委託先）
      </AppText>
    </Screen>
  );
}
