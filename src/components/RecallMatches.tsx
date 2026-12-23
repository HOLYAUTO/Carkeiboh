import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { RECALL_MATCH_LABELS, RECALL_SOURCE_NOTE, type VehicleIdentity } from '@domain/recalls.ts';
import { alertError } from '../lib/alerts';
import { RECALL_STATUS_LABELS, setRecallStatus, useVehicleRecalls, type RecallStatus, type VehicleRecall } from '../lib/data';
import { describeError } from '../lib/error-codes';
import { fullDate } from '../lib/format';
import { openUrl } from '../lib/maps';
import { findMakerRecallLink } from '../lib/recall-links';
import { spacing } from '../theme';
import { AppText, Badge, Button, Disclosure, Divider } from './ui';

/**
 * 登録したクルマに当てはまりそうなリコール・改善対策の届け出（docs/recall-design.md の段階 2）。
 * 車検証の型式・車台番号と、国交省の届け出を照らし合わせたもの。断定はせず、メーカーのサイトで確かめてもらう
 */
export function RecallMatches({ vehicleId, identity, canEdit }: { vehicleId: string; identity: VehicleIdentity | null; canEdit: boolean }) {
  const recalls = useVehicleRecalls(vehicleId, identity);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  if (!identity || (!identity.modelCode && !identity.chassisNumber)) {
    // 照らし合わせには車検証の型式か車台番号が要る。入れていないクルマが多いので、入れる画面へすぐ行けるようにする
    return (
      <View style={{ gap: spacing.sm }}>
        <AppText variant="caption">車検証の型式か車台番号を登録すると、当てはまる届け出を自動で探します</AppText>
        {canEdit && <Button title="車検証を入れる" variant="secondary" icon="document-text-outline" onPress={() => router.push('/settings/certificate')} />}
      </View>
    );
  }
  if (recalls.isError) return <AppText variant="caption">{describeError(recalls.error, 'IJ-RCL-002')}</AppText>;
  if (!recalls.data) return <AppText variant="caption">届け出を探しています…</AppText>;

  const open = recalls.data.filter((r) => r.status == null);
  const resolved = recalls.data.filter((r) => r.status != null);

  const mark = (item: VehicleRecall, status: RecallStatus | null) => {
    setBusy(item.recall.id);
    setRecallStatus(vehicleId, item.recall.id, status)
      .then(() => qc.invalidateQueries({ queryKey: ['vehicle-recalls', vehicleId] }))
      .catch((e) => alertError('記録できませんでした', e, 'IJ-RCL-001'))
      .finally(() => setBusy(null));
  };
  const ask = (item: VehicleRecall) =>
    Alert.alert('確かめた結果', 'メーカーのサイトや販売店で確かめた結果を選んでください。選ぶと、この届け出は知らせなくなります。', [
      { text: RECALL_STATUS_LABELS.done, onPress: () => mark(item, 'done') },
      { text: RECALL_STATUS_LABELS.not_applicable, onPress: () => mark(item, 'not_applicable') },
      { text: 'やめる', style: 'cancel' },
    ]);

  return (
    <View style={{ gap: spacing.sm }}>
      {open.length === 0 ? (
        <AppText variant="caption">
          {resolved.length > 0 ? '確かめていない届け出はありません' : '当てはまる届け出なし（毎日自動で確かめ、あれば通知します）'}
        </AppText>
      ) : (
        open.map((item) => {
          const r = item.recall;
          const maker = findMakerRecallLink(r.maker);
          return (
            <View key={r.id} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
                <Badge label={r.kind === 'improvement' ? '改善対策' : 'リコール'} tone={r.kind === 'improvement' ? 'caution' : 'danger'} />
                <Badge label={RECALL_MATCH_LABELS[item.match]} tone={item.match === 'in_range' ? 'danger' : 'neutral'} />
              </View>
              <AppText variant="heading">{r.part ?? r.title ?? '届け出'}</AppText>
              <AppText variant="caption">
                {[r.notifiedOn ? `届出日 ${fullDate(r.notifiedOn)}` : null, r.maker, r.noticeNumber ? `届出番号 ${r.noticeNumber}` : null].filter(Boolean).join('・')}
              </AppText>
              {r.defect ? <AppText variant="caption">{r.defect}</AppText> : null}
              {r.remedy ? <AppText variant="caption">{`直し方：${r.remedy}`}</AppText> : null}
              {maker ? <Button title={`${maker.label}のサイトで車台番号を確かめる`} icon="open-outline" onPress={() => openUrl(maker.url)} /> : null}
              <Button title="国交省の資料を見る" icon="open-outline" variant="secondary" onPress={() => openUrl(r.sourceUrl)} />
              {canEdit ? <Button title="確かめた結果を記録する" variant="secondary" onPress={() => ask(item)} loading={busy === r.id} disabled={busy != null} /> : null}
              <Divider />
            </View>
          );
        })
      )}
      {/* 確かめ終わった届け出は畳む（確かめていない届け出は、上で開いたまま出す） */}
      {resolved.length > 0 && (
        <Disclosure title="確かめた届け出" summary={`${resolved.length}件`}>
          {resolved.map((item) => (
            <View key={item.recall.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <AppText variant="caption">{`${item.recall.part ?? item.recall.title ?? '届け出'}（${item.recall.notifiedOn ? fullDate(item.recall.notifiedOn) : ''}）`}</AppText>
              </View>
              <Badge label={RECALL_STATUS_LABELS[item.status!]} tone="good" />
              {canEdit ? <Button title="戻す" variant="plain" onPress={() => mark(item, null)} disabled={busy != null} /> : null}
            </View>
          ))}
        </Disclosure>
      )}
      <AppText variant="caption">
        型式・車台番号で照らした目安です（範囲内でも対象外のことがあります）。{RECALL_SOURCE_NOTE}
      </AppText>
    </View>
  );
}
