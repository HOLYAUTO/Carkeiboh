import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { DEADLINE_LABELS, DEADLINE_RENEW_MONTHS, renewedDueOn, renewLabel, type DeadlineKind } from '@domain/reminders.ts';
import { AppText, Button, Card, DateField, QueryFallback, Screen, statusColors } from '../../components/ui';
import { statusOfDays } from '../../lib/status';
import { registerDeadline, removeDeadline, useInvalidate, useVehicleBundle, type DeadlineRow } from '../../lib/data';
import { fullDate } from '../../lib/format';
import { diffDays, formatDaysLeft } from '@domain/dates.ts';
import { fonts, MIN_TAP, radius, spacing, useColors } from '../../theme';
import { alertError } from '../../lib/alerts';

const KINDS: { kind: DeadlineKind; hint: string }[] = [
  { kind: 'shaken', hint: '受けたら新しい満了日に更新' },
  { kind: 'inspection_legal', hint: '12か月・24か月点検。受けたら次の予定日に更新' },
  { kind: 'inspection_voluntary', hint: '任意の点検の予定日' },
  { kind: 'insurance', hint: '更新したら新しい満期日に' },
  { kind: 'compulsory_insurance', hint: '車検のときに更新することが多い。更新したら新しい満期日に' },
];

export default function Deadlines() {
  const { bundle } = useVehicleBundle();
  if (!bundle.isSuccess) return <QueryFallback queries={[bundle]} />;
  return (
    <Screen>
      {KINDS.map(({ kind, hint }) => (
        <DeadlineCard
          key={kind}
          kind={kind}
          hint={hint}
          vehicleId={bundle.data.vehicle.id}
          today={bundle.data.today}
          current={bundle.data.deadlines.find((d) => d.kind === kind) ?? null}
        />
      ))}
    </Screen>
  );
}

/** ワンタッチ更新のあと、取り消せるように前の期限を覚えておく（null は未登録だった） */
type Undo = { previous: string | null; renewedTo: string };

function DeadlineCard({ kind, hint, vehicleId, today, current }: { kind: DeadlineKind; hint: string; vehicleId: string; today: string; current: DeadlineRow | null }) {
  const colors = useColors();
  const invalidate = useInvalidate();
  const [date, setDate] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | 'date' | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const days = current ? diffDays(today, current.due_on) : null;

  const register = async (dueOn: string, by: number | 'date') => {
    setBusy(by);
    try {
      await registerDeadline(vehicleId, kind, dueOn);
      await invalidate();
      return true;
    } catch (e) {
      alertError('登録できませんでした', e);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!date) return;
    if (await register(date, 'date')) {
      setDate(null);
      setUndo(null);
    }
  };

  const renew = async (months: number) => {
    const next = renewedDueOn(current?.due_on ?? null, months, today);
    const previous = current?.due_on ?? null;
    if (await register(next, months)) setUndo({ previous, renewedTo: next });
  };

  const revert = async () => {
    if (!undo) return;
    try {
      if (undo.previous) {
        await registerDeadline(vehicleId, kind, undo.previous);
      } else if (current) {
        await removeDeadline(current.id);
      }
      await invalidate();
      setUndo(null);
    } catch (e) {
      alertError('元に戻せませんでした', e);
    }
  };

  const remove = async () => {
    if (!current) return;
    try {
      await removeDeadline(current.id);
      await invalidate();
      setUndo(null);
    } catch (e) {
      alertError('削除できませんでした', e);
    }
  };

  return (
    <Card>
      <AppText variant="heading">{DEADLINE_LABELS[kind]}</AppText>
      {current ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <AppText>{fullDate(current.due_on)}</AppText>
          {/* 31日以上＝緑、30日以内＝黄、期限切れ＝赤 */}
          <AppText style={{ color: statusColors(colors, statusOfDays(days!)).fg, fontFamily: fonts.semibold }}>{days! < 0 ? `期限切れ・${formatDaysLeft(days!)}` : formatDaysLeft(days!)}</AppText>
        </View>
      ) : (
        <AppText variant="caption">未登録</AppText>
      )}
      <AppText variant="caption">{hint}</AppText>

      <AppText variant="caption">{current ? 'ワンタッチで更新（今の期限から）' : 'ワンタッチで登録（今日から）'}</AppText>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        {DEADLINE_RENEW_MONTHS[kind].map((months) => (
          <RenewButton
            key={months}
            label={renewLabel(months)}
            date={renewedDueOn(current?.due_on ?? null, months, today)}
            loading={busy === months}
            disabled={busy !== null}
            onPress={() => renew(months)}
          />
        ))}
      </View>
      {undo && current?.due_on === undo.renewedTo && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
          <AppText variant="caption" style={{ flex: 1 }}>
            {fullDate(undo.renewedTo)} に更新しました
          </AppText>
          <Button title={undo.previous ? `元に戻す（${fullDate(undo.previous)}）` : '元に戻す'} variant="plain" onPress={revert} />
        </View>
      )}

      <DateField label={current ? 'ほかの日付で更新' : 'ほかの日付で登録'} value={date} onChange={setDate} optional />
      <View style={{ gap: spacing.sm }}>
        {date && <Button title={current ? 'この日付で更新する' : 'この日付で登録する'} loading={busy === 'date'} disabled={busy !== null} onPress={save} />}
        {current && <Button title="登録を取り消す" variant="plain" onPress={remove} />}
      </View>
    </Card>
  );
}

/** 「1年後」と、その結果の日付を2行で見せる。押したらすぐ登録する */
function RenewButton({ label, date, loading, disabled, onPress }: { label: string; date: string; loading: boolean; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}の${fullDate(date)}で更新`}
      accessibilityState={{ disabled, busy: loading }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: MIN_TAP + 12,
        borderRadius: radius.control,
        backgroundColor: colors.accentSoft,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: spacing.sm,
        opacity: pressed ? 0.7 : disabled && !loading ? 0.4 : 1,
      })}
    >
      <AppText style={{ color: colors.accentText, fontFamily: fonts.semibold, fontSize: 16 }}>{loading ? '登録中…' : label}</AppText>
      <AppText variant="caption" style={{ color: colors.accentText }}>{fullDate(date)}</AppText>
    </Pressable>
  );
}
