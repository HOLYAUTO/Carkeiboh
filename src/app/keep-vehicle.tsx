import { Ionicons } from '@expo/vector-icons';
import { PLAN_RESTORE_GRACE_DAYS } from '@domain/billing.ts';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { AppText, Button, ListCard, ListRow, Notice, QueryFallback, Screen, SectionTitle } from '../components/ui';
import { useAuth } from '../lib/auth';
import { keepVehicles, selectVehicle, usePlan, useVehicles } from '../lib/data';
import { useColors } from '../theme';
import { describeError, withCode } from '../lib/error-codes';

/**
 * 複数台プランの期限が切れて、無料プランの上限（2台）を超えているときに出す。
 * 残すクルマを上限の台数まで選ぶまで、ほかの画面には進めない（ルートのレイアウトで切り替える）。利用規約の下書き 第4条
 */
export default function KeepVehicle() {
  const colors = useColors();
  const qc = useQueryClient();
  const vehicles = useVehicles();
  const plan = usePlan();
  const { session } = useAuth();
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  if (!vehicles.isSuccess || !plan.isSuccess) return <QueryFallback queries={[vehicles, plan]} />;
  // 家族から共有されたクルマは、自分の台数に数えないので選ばない
  const list = vehicles.data.filter((v) => v.user_id === session?.user.id);
  // この画面は無料プランの上限を超えたときだけ出る。上限なし（null）なら全台を選べる
  const limit = plan.data.vehicleLimit ?? list.length;
  const chosen = list.filter((v) => selected.includes(v.id));
  const full = chosen.length >= limit;

  const toggle = (id: string) => {
    setSelected((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      // 上限まで選んでいるときは、いちばん前に選んだものと入れ替える（1台までのときは選び直しと同じ）
      return cur.length >= limit ? [...cur.slice(1), id] : [...cur, id];
    });
  };

  const confirm = () => {
    if (chosen.length === 0) return;
    const others = list.length - chosen.length;
    Alert.alert(
      `${chosen.map((v) => `「${v.name}」`).join('と')}を残しますか`,
      `ほかの${others}台は休止になります。データは消えませんが、記録・お知らせ・整備工場との連携は止まります。`,
      [
        { text: 'キャンセル', style: 'cancel' },
        {
          text: '残す',
          onPress: async () => {
            setBusy(true);
            try {
              await keepVehicles(chosen.map((v) => v.id));
              await selectVehicle(qc, chosen[0].id);
              await Promise.all([qc.invalidateQueries({ queryKey: ['vehicles'] }), qc.invalidateQueries({ queryKey: ['plan'] })]);
            } catch (e) {
              const message = e instanceof Error ? e.message : '';
              Alert.alert(
                '選べませんでした',
                message.includes('vehicle_not_found')
                  ? withCode('このクルマは見つかりません。', 'IJ-DB-004')
                  : message.includes('keep_too_many')
                    ? withCode(`残せるのは${limit}台までです。選び直してください。`, 'IJ-BIL-009')
                    : describeError(e),
              );
              await qc.invalidateQueries({ queryKey: ['plan'] });
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <Notice title="複数台プランの期限が切れました">
        無料プランでは{limit}台まで使えます。使い続けるクルマを{limit}台まで選んでください。選ばなかったクルマのデータは消えずに休止になり、複数台プランを再び申し込むと表示が戻ります。休止から{PLAN_RESTORE_GRACE_DAYS}日を過ぎると、表示を戻すのに復旧の事務手数料がかかります。
      </Notice>

      <SectionTitle>{`残すクルマ（${chosen.length}／${limit}台）`}</SectionTitle>
      <ListCard>
        {list.map((v) => {
          const on = selected.includes(v.id);
          return (
            <ListRow
              key={v.id}
              title={v.name}
              detail={v.plate_number ?? undefined}
              right={
                <Ionicons
                  name={on ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={on ? colors.accentText : colors.textTertiary}
                  accessibilityLabel={on ? '選択中' : '未選択'}
                />
              }
              onPress={() => toggle(v.id)}
            />
          );
        })}
      </ListCard>

      <Button title={full ? 'このクルマを残す' : `このクルマを残す（あと${limit - chosen.length}台選べます）`} onPress={confirm} disabled={chosen.length === 0} loading={busy} />
      <AppText variant="caption" style={{ textAlign: 'center' }}>
        すべてのクルマを使い続けるには、複数台プランを申し込んでください。
      </AppText>
      <Button title="複数台プランを見る" variant="secondary" onPress={() => router.push('/plan')} />
    </Screen>
  );
}
