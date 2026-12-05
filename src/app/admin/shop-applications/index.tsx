import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { StaffOnly } from '../../../components/StaffOnly';
import { AppText, Badge, Card, EmptyState, ListCard, PressableRow, QueryFallback, Screen, Segmented } from '../../../components/ui';
import { jstDateTime } from '../../../lib/format';
import { SHOP_APPLICATION_STATUS_LABELS, useManagedShopApplications, type ShopApplicationStatus } from '../../../lib/shop-applications';
import { fonts, spacing, useColors } from '../../../theme';

type Filter = 'pending' | 'done';

/** スタッフに見せる状態の名前（申し込んだ方向けの文とは分ける） */
const STAFF_STATUS_LABELS: Record<ShopApplicationStatus, string> = {
  ...SHOP_APPLICATION_STATUS_LABELS,
  approved: '承認（掲載店に登録済み）',
};

/** 整備工場の掲載の申し込み（運営スタッフ）。審査中と審査済みに分けて、新しい順に並べる */
export default function ManageShopApplications() {
  return <StaffOnly>{() => <List />}</StaffOnly>;
}

function List() {
  const colors = useColors();
  const [filter, setFilter] = useState<Filter>('pending');
  const list = useManagedShopApplications();
  if (!list.isSuccess) return <QueryFallback queries={[list]} />;
  const pendingCount = list.data.filter((a) => a.status === 'pending').length;
  const items = list.data.filter((a) => (filter === 'pending' ? a.status === 'pending' : a.status !== 'pending'));

  return (
    <Screen refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.textSecondary} />}>
      <AppText variant="caption">
        整備工場の方が、アプリの「整備工場」タブから申し込んだものです。掲載は宣伝広告として掲載料をいただきます。承認すると広告の掲載店として登録され、公開すれば掲載期間中に利用者の画面に出ます。見送るときの理由は、申し込んだ方の画面に出ます。
      </AppText>
      <Segmented<Filter>
        options={[
          { value: 'pending', label: `審査中（${pendingCount}）` },
          { value: 'done', label: '審査済み・取り下げ' },
        ]}
        value={filter}
        onChange={setFilter}
      />

      {items.length === 0 ? (
        <Card>
          <EmptyState icon="storefront-outline" title={filter === 'pending' ? '審査中の申し込みはありません' : '審査済みの申し込みはありません'} />
        </Card>
      ) : (
        <ListCard>
          {items.map((a) => (
            <PressableRow key={a.id} onPress={() => router.push({ pathname: '/admin/shop-applications/[id]', params: { id: a.id } })}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                <Badge label={STAFF_STATUS_LABELS[a.status]} tone={a.status === 'pending' ? 'caution' : a.status === 'approved' ? 'accent' : 'neutral'} />
                {a.latitude == null && a.status === 'pending' && <Badge label="位置なし" tone="neutral" />}
              </View>
              <AppText numberOfLines={2} style={{ fontFamily: fonts.semibold }}>{a.name}</AppText>
              <AppText variant="caption" numberOfLines={1}>{a.address}</AppText>
              <AppText variant="caption">
                {jstDateTime(a.created_at)} に申し込み・{a.contact_name}さま
              </AppText>
            </PressableRow>
          ))}
        </ListCard>
      )}
    </Screen>
  );
}
