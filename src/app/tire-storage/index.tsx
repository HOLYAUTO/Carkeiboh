import { router } from 'expo-router';
import { AppText, Badge, Button, Card, Disclosure, EmptyState, ListCard, ListRow, QueryFallback, Screen, SectionTitle } from '../../components/ui';
import { TIRE_SEASON_LABELS, useTireStorages, useVehicle, type TireStorageRow } from '../../lib/data';
import { fullDate } from '../../lib/format';

function detail(t: TireStorageRow): string {
  return [
    `${t.tire_count}本`,
    `${fullDate(t.stored_on)} に預けた`,
    t.returned_on ? `${fullDate(t.returned_on)} に引き取り` : null,
    t.tread_mm != null ? `溝 ${Number(t.tread_mm)}mm` : null,
    t.tire_size,
  ]
    .filter(Boolean)
    .join('・');
}

/** タイヤの保管の一覧（保管中と、引き取ったもの） */
export default function TireStorages() {
  const vehicle = useVehicle();
  const list = useTireStorages(vehicle.data?.id);
  if (!list.isSuccess) return <QueryFallback queries={[list]} />;
  const keeping = list.data.filter((t) => !t.returned_on);
  const returned = list.data.filter((t) => t.returned_on);
  const open = (id?: string) => router.push({ pathname: '/tire-storage/edit', params: id ? { id } : {} });

  return (
    <Screen>
      <AppText variant="caption">預けたタイヤの場所と本数を記録します</AppText>
      {list.data.length === 0 ? (
        <EmptyState icon="disc-outline" title="預けているタイヤはありません" description="預け先・預けた日・本数・溝の残りを記録できます。" action={{ label: '記録する', onPress: () => open() }} />
      ) : (
        <>
          <SectionTitle>保管中</SectionTitle>
          {keeping.length === 0 ? (
            <Card>
              <AppText variant="caption">保管中のタイヤなし</AppText>
            </Card>
          ) : (
            <ListCard>
              {keeping.map((t) => (
                <ListRow
                  key={t.id}
                  title={`${TIRE_SEASON_LABELS[t.season]}・${t.storage_place}`}
                  detail={detail(t)}
                  right={<Badge label="保管中" />}
                  onPress={() => open(t.id)}
                />
              ))}
            </ListCard>
          )}
          {/* 引き取り済みは履歴なので、ふだん閉じておく */}
          {returned.length > 0 && (
            <Card style={{ paddingVertical: 4 }}>
              <Disclosure title="引き取ったもの" summary={`${returned.length}件`}>
                {returned.map((t) => (
                  <ListRow key={t.id} title={`${TIRE_SEASON_LABELS[t.season]}・${t.storage_place}`} detail={detail(t)} onPress={() => open(t.id)} />
                ))}
              </Disclosure>
            </Card>
          )}
          <Button title="預けたタイヤを記録する" onPress={() => open()} />
        </>
      )}
    </Screen>
  );
}
