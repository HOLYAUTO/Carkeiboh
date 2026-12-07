import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { addDays, addMonths, startOfMonth } from '@domain/dates.ts';
import { ShopKindBadge } from '../../../components/ShopKindBadge';
import { StaffOnly } from '../../../components/StaffOnly';
import { AppText, Badge, Button, Card, EmptyState, ListCard, Num, PressableRow, QueryFallback, Screen, Segmented } from '../../../components/ui';
import { todayJst } from '../../../lib/data';
import { fullDate, number } from '../../../lib/format';
import { useManagedShops, useShopReferralStats } from '../../../lib/managed-shops';
import { SHOP_LISTING_STATUS_LABELS, shopListingStatus } from '../../../lib/shop-listing';
import { fonts, spacing, useColors } from '../../../theme';

type Period = 'this' | 'last';

/** 掲載店の管理（運営スタッフ）。掲載の状態と、期間ごとの送客の数（表示・ルート検索・電話・Webサイト）を並べる */
export default function ManageShops() {
  return <StaffOnly>{() => <List />}</StaffOnly>;
}

function List() {
  const colors = useColors();
  const today = todayJst();
  const [period, setPeriod] = useState<Period>('this');
  const thisMonth = startOfMonth(today);
  const from = period === 'this' ? thisMonth : addMonths(thisMonth, -1);
  const to = period === 'this' ? today : addDays(thisMonth, -1);
  const shops = useManagedShops();
  const stats = useShopReferralStats(from, to);

  if (!shops.isSuccess) return <QueryFallback queries={[shops]} />;

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={shops.isRefetching || stats.isRefetching}
          onRefresh={() => void Promise.all([shops.refetch(), stats.refetch()])}
          tintColor={colors.textSecondary}
        />
      }
    >
      <AppText variant="caption">
        「整備工場」タブに出す店舗です。たにぐち自動車の店舗のほかは宣伝広告として掲載料をいただき、「PR・広告」と表示します。
        送客の記録が消えないよう削除はできません。掲載をやめるときは、公開をオフにするか掲載の終了日を入れてください。
      </AppText>
      <Button title="新しい掲載店を登録する" icon="add" onPress={() => router.push({ pathname: '/admin/shops/[id]', params: { id: 'new' } })} />

      <Segmented<Period>
        options={[
          { value: 'this', label: '今月' },
          { value: 'last', label: '先月' },
        ]}
        value={period}
        onChange={setPeriod}
      />
      <AppText variant="caption">
        {fullDate(from)}〜{fullDate(to)} の送客の数（詳細の表示・ルート検索・電話・Webサイトを開いた回数と、その人数）
      </AppText>

      {shops.data.length === 0 ? (
        <Card>
          <EmptyState icon="storefront-outline" title="掲載店はまだありません" />
        </Card>
      ) : (
        <ListCard>
          {shops.data.map((shop) => {
            const status = shopListingStatus(shop, today);
            const s = stats.data?.get(shop.id);
            return (
              <PressableRow key={shop.id} onPress={() => router.push({ pathname: '/admin/shops/[id]', params: { id: shop.id } })}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                  <Badge label={SHOP_LISTING_STATUS_LABELS[status]} tone={status === 'live' ? 'accent' : status === 'scheduled' ? 'caution' : 'neutral'} />
                  <ShopKindBadge kind={shop.listing_kind} />
                </View>
                <AppText numberOfLines={2} style={{ fontFamily: fonts.semibold }}>{shop.name}</AppText>
                <AppText variant="caption" numberOfLines={1}>
                  {fullDate(shop.listing_starts_on)}〜{shop.listing_ends_on ? fullDate(shop.listing_ends_on) : ''}／優先度 {shop.display_priority}
                </AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, marginTop: 2 }}>
                  <Stat label="表示" value={number(s?.views ?? 0)} />
                  <Stat label="ルート" value={number(s?.routes ?? 0)} />
                  <Stat label="電話" value={number(s?.calls ?? 0)} />
                  <Stat label="Web" value={number(s?.websites ?? 0)} />
                  <Stat label="人数" value={number(s?.users ?? 0)} />
                </View>
              </PressableRow>
            );
          })}
        </ListCard>
      )}
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 0 }}>
      <AppText variant="caption">{label}</AppText>
      <Num size={16}>{value}</Num>
    </View>
  );
}
