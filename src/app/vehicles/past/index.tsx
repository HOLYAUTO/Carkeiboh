import { router } from 'expo-router';
import { useMemo } from 'react';
import { PAST_VEHICLE_FREE_YEARS, pastVehicleAccess } from '@domain/billing.ts';
import { AppText, Badge, Card, EmptyState, ListCard, ListRow, QueryFallback, Screen } from '../../../components/ui';
import { todayJst, usePastVehicles, usePlan } from '../../../lib/data';
import { fullDate } from '../../../lib/format';

/** 過去に所有したクルマ（手放したクルマ）の一覧。記録を見返すだけで、書き足しはできない */
export default function PastVehicles() {
  const past = usePastVehicles();
  const plan = usePlan();
  const access = useMemo(
    () =>
      past.data && plan.data
        ? pastVehicleAccess(plan.data.plan, past.data.map((v) => ({ id: v.id, releasedOn: v.released_on ?? null })), todayJst())
        : null,
    [past.data, plan.data],
  );
  if (!past.isSuccess || !plan.isSuccess || !access) return <QueryFallback queries={[past, plan]} />;

  if (past.data.length === 0) {
    return (
      <Screen>
        <EmptyState icon="car-outline" title="手放したクルマはありません" description="乗り換え・廃車で手放したクルマの記録は、消さずにここに残ります。" />
      </Screen>
    );
  }
  const locked = [...access.values()].some((a) => a === 'needs_plus');
  return (
    <Screen>
      <ListCard>
        {past.data.map((v) => (
          <ListRow
            key={v.id}
            title={v.name}
            detail={`${v.status === 'scrapped' ? '廃車' : '乗り換え・売却'}${v.released_on ? `・${fullDate(v.released_on)}` : ''}`}
            right={access.get(v.id) === 'needs_plus' ? <Badge label="複数台プラン" tone="neutral" /> : undefined}
            onPress={() => router.push({ pathname: '/vehicles/past/[id]', params: { id: v.id } })}
          />
        ))}
      </ListCard>
      <Card>
        <AppText variant="caption">
          手放したクルマの記録は、アカウントを削除するまで消さずに保管しています。
          {plan.data.plan === 'plus'
            ? '複数台プランでは、すべてのクルマの記録を見返せます。'
            : `無料プランで見返せるのは、手放してから${PAST_VEHICLE_FREE_YEARS}年以内の、いちばん新しく手放した1台です。${locked ? 'ほかのクルマは、複数台プランで見返せます（記録は消えていません）。' : ''}`}
        </AppText>
        {locked && <ListRow title="複数台プランを見る" onPress={() => router.push('/plan')} />}
      </Card>
    </Screen>
  );
}
