import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Share, View } from 'react-native';
import { AppText, Badge, Button, Card, ChoiceChips, Disclosure, Divider, Field, ListCard, ListRow, Loading, QueryFallback, Screen, SectionTitle, ToggleRow } from '../../components/ui';
import { alertError, confirmDestructive } from '../../lib/alerts';
import { useAuth } from '../../lib/auth';
import {
  createVehicleInvite,
  MEMBER_ROLE_LABELS,
  removeVehicleMember,
  revokeVehicleInvite,
  setVehicleMemberNotify,
  updateVehicleMember,
  useInvalidate,
  useVehicle,
  useVehicleInvites,
  useVehicleMembers,
  useVehicleRole,
  VEHICLE_MEMBER_LIMIT,
  type MemberRole,
  type VehicleMemberRow,
  type VehicleRow,
} from '../../lib/data';
import { jstDate, jstDateTime } from '../../lib/format';
import { formatInviteCode, INVITE_STATUS_LABELS, inviteStatus } from '../../lib/staff-invite';
import { spacing } from '../../theme';

const ROLES = (Object.keys(MEMBER_ROLE_LABELS) as MemberRole[]).map((value) => ({ value, label: MEMBER_ROLE_LABELS[value] }));

/**
 * 家族での共有。オーナーには、招待コードを作る・メンバーの権限を変える・外す画面を出す。
 * メンバーには、自分の権限・通知のオン・オフ・共有をやめる画面を出す
 */
export default function Family() {
  const vehicle = useVehicle();
  const role = useVehicleRole(vehicle.data);
  if (!vehicle.data || !role) return <Loading />;
  return role === 'owner' ? <OwnerView vehicle={vehicle.data} /> : <MemberView vehicle={vehicle.data} />;
}

function memberName(m: VehicleMemberRow, i: number): string {
  return m.label ?? `家族${i + 1}`;
}

function OwnerView({ vehicle }: { vehicle: VehicleRow }) {
  const invalidate = useInvalidate();
  const members = useVehicleMembers(vehicle.id);
  const invites = useVehicleInvites(vehicle.id, true);
  const [role, setRole] = useState<MemberRole>('editor');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ code: string; expiresAt: string } | null>(null);

  if (!members.isSuccess || !invites.isSuccess) return <QueryFallback queries={[members, invites]} />;
  const full = members.data.length >= VEHICLE_MEMBER_LIMIT;

  const issue = async () => {
    setBusy(true);
    try {
      const r = await createVehicleInvite(vehicle.id, role, label);
      setIssued({ code: r.code, expiresAt: r.expires_at });
      setLabel('');
      await invalidate();
    } catch (e) {
      alertError('招待コードを作れませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  const shareCode = (code: string) =>
    Share.share({
      message: `イジログで「${vehicle.name}」を共有します。アプリの「クルマの切り替え・追加 → 招待コードで参加する」に、このコードを入れてください（24時間有効）。\n\n${formatInviteCode(code)}`,
    }).catch(() => {});

  const editMember = (m: VehicleMemberRow, name: string) =>
    Alert.alert(name, `いまの権限：${MEMBER_ROLE_LABELS[m.role]}`, [
      ...ROLES.filter((r) => r.value !== m.role).map((r) => ({
        text: `${r.label}にする`,
        onPress: () => updateVehicleMember(vehicle.id, m.user_id, r.value, m.label).then(invalidate).catch((e) => alertError('変えられませんでした', e)),
      })),
      {
        text: '共有をやめる（外す）',
        style: 'destructive' as const,
        onPress: () =>
          confirmDestructive({
            title: `${name}を外しますか`,
            message: 'このクルマと記録が、その人のアプリから見えなくなります。その人が入れた記録は残ります。',
            confirmText: '外す',
            errorTitle: '外せませんでした',
            setBusy,
            action: async () => {
              await removeVehicleMember(vehicle.id, m.user_id);
              await invalidate();
            },
          }),
      },
      { text: '閉じる', style: 'cancel' as const },
    ]);

  return (
    <Screen>
      {/* 共有される範囲は、個人情報にかかわるので畳まずに出す */}
      <AppText variant="caption">
        {`家族は「${vehicle.name}」の記録・維持費・期限・写真を見られます（「記録もできる」なら記録も可）。車検証の名義・住所、決まった支出、確定申告のまとめ、整備工場との連携は共有しません。`}
      </AppText>

      <SectionTitle>{`共有している人（${members.data.length}/${VEHICLE_MEMBER_LIMIT}人）`}</SectionTitle>
      {members.data.length === 0 ? (
        <Card>
          <AppText variant="caption">まだ共有していません</AppText>
        </Card>
      ) : (
        <ListCard>
          {members.data.map((m, i) => (
            <View key={m.user_id}>
              {i > 0 && <Divider />}
              <ListRow
                title={memberName(m, i)}
                detail={`${MEMBER_ROLE_LABELS[m.role]}・${jstDate(m.created_at)} から${m.notify ? '・通知を受け取る' : ''}`}
                onPress={() => editMember(m, memberName(m, i))}
              />
            </View>
          ))}
        </ListCard>
      )}

      <SectionTitle>招待コードを作る</SectionTitle>
      <Card style={{ gap: spacing.sm }}>
        {issued && (
          <>
            <AppText variant="label">招待コード（この画面を閉じると、もう一度は出せません）</AppText>
            <AppText variant="heading" selectable style={{ fontSize: 28, letterSpacing: 2 }}>{formatInviteCode(issued.code)}</AppText>
            <AppText variant="caption">{`${jstDateTime(issued.expiresAt)} まで、1回だけ使えます。`}</AppText>
            <Button title="コードを送る" icon="share-outline" onPress={() => shareCode(issued.code)} />
            <Divider />
          </>
        )}
        {full ? (
          <AppText variant="caption">{`${VEHICLE_MEMBER_LIMIT}人までです。招くには、だれかを外してください。`}</AppText>
        ) : (
          <>
            <AppText variant="label">できること</AppText>
            <ChoiceChips options={ROLES} value={role} onChange={setRole} />
            <Field label="呼び名（任意）" value={label} onChangeText={setLabel} placeholder="例：妻・長男" maxLength={20} hint="メンバーの一覧に出す名前です。相手のアカウントの名前やメールは出しません" />
            <Button title="招待コードを作る" onPress={issue} loading={busy} disabled={busy} />
          </>
        )}
      </Card>

      {invites.data.length > 0 && (
        <>
          {/* 招待コードの履歴は畳み、閉じた行には使えるコードの数を出す */}
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            <Disclosure
              title="最近の招待コード（7日）"
              summary={`使えるもの ${invites.data.filter((inv) => inviteStatus(inv) === 'active').length}件`}
            >
              {invites.data.map((inv, i) => {
                const status = inviteStatus(inv);
                return (
                  <View key={inv.id}>
                    {i > 0 && <Divider />}
                    <ListRow
                      title={`${inv.label ?? '呼び名なし'}・${MEMBER_ROLE_LABELS[inv.role]}`}
                      detail={`${jstDateTime(inv.created_at)} に作成`}
                      right={<Badge label={INVITE_STATUS_LABELS[status]} tone={status === 'active' ? 'accent' : 'neutral'} />}
                      onPress={
                        status === 'active'
                          ? () =>
                              confirmDestructive({
                                title: 'この招待コードを取り消しますか',
                                message: '取り消すと、このコードでは参加できなくなります。',
                                confirmText: '取り消す',
                                errorTitle: '取り消せませんでした',
                                setBusy,
                                action: async () => {
                                  await revokeVehicleInvite(inv.id);
                                  await invalidate();
                                },
                              })
                          : undefined
                      }
                    />
                  </View>
                );
              })}
            </Disclosure>
          </Card>
        </>
      )}
    </Screen>
  );
}

function MemberView({ vehicle }: { vehicle: VehicleRow }) {
  const { session } = useAuth();
  const invalidate = useInvalidate();
  const members = useVehicleMembers(vehicle.id);
  const [busy, setBusy] = useState(false);
  if (!members.isSuccess) return <QueryFallback queries={[members]} />;
  const me = members.data.find((m) => m.user_id === session?.user.id);
  if (!me) return <Loading />;

  const toggleNotify = async (notify: boolean) => {
    try {
      await setVehicleMemberNotify(vehicle.id, notify);
      await invalidate();
    } catch (e) {
      alertError('変えられませんでした', e);
    }
  };

  const leave = () =>
    confirmDestructive({
      title: '共有をやめますか',
      message: `「${vehicle.name}」とその記録が、このアプリから見えなくなります。あなたが入れた記録は、持ち主のクルマに残ります。もう一度見るには、持ち主に新しい招待コードをもらってください。`,
      confirmText: 'やめる',
      errorTitle: 'やめられませんでした',
      setBusy,
      action: async () => {
        await removeVehicleMember(vehicle.id, me.user_id);
        await invalidate();
        router.replace('/');
      },
    });

  return (
    <Screen>
      <Card style={{ gap: spacing.sm }}>
        <AppText variant="heading">{vehicle.name}</AppText>
        <Badge label={`家族から共有・${MEMBER_ROLE_LABELS[me.role]}`} />
        <AppText variant="caption">
          {me.role === 'editor'
            ? 'このクルマの記録を見て、給油・オイル交換などを記録できます。直したり消したりできるのは、あなたが入れた記録だけです。'
            : 'このクルマの記録・維持費・期限を見られます。記録するには、持ち主に「記録もできる」にしてもらってください。'}
          車両の設定・期限・車検証は、持ち主だけが変えられます。
        </AppText>
      </Card>
      <Card>
        <ToggleRow title="このクルマの通知を受け取る" description="オイル交換・車検・保険などの時期を、この端末にも知らせます" value={me.notify} onChange={toggleNotify} />
      </Card>
      <Button title="共有をやめる" variant="destructive" onPress={leave} disabled={busy} />
    </Screen>
  );
}
