import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, RefreshControl, Share, View } from 'react-native';
import { StaffOnly } from '../../../components/StaffOnly';
import { AppText, Badge, Button, Card, ChoiceChips, EmptyState, Field, ListCard, QueryFallback, Screen, SectionTitle } from '../../../components/ui';
import { alertError, askToConfirm } from '../../../lib/alerts';
import { jstDate, jstDateTime } from '../../../lib/format';
import {
  canManageStaff,
  createStaffInvite,
  removeStaffMember,
  revokeStaffInvite,
  STAFF_ORG_LABELS,
  useStaffInvites,
  useStaffMembers,
  type StaffInviteRow,
  type StaffMemberRow,
  type StaffOrg,
} from '../../../lib/staff';
import { formatInviteCode, INVITE_STATUS_LABELS, inviteStatus } from '../../../lib/staff-invite';
import { fonts, spacing, useColors } from '../../../theme';

const NAME_MAX = 50;

/**
 * 運営スタッフの管理（運営スタッフ）。招待コードを作って相手に渡し、相手がアプリの設定で入れるとスタッフになる。
 * HOLY のスタッフは両社、たにぐち自動車のスタッフはたにぐち自動車のスタッフだけを追加・解除できる（DB の関数でも確かめる）
 */
export default function ManageStaff() {
  return <StaffOnly>{(org) => <Manage me={org} />}</StaffOnly>;
}

function inviteMessage(invite: StaffInviteRow): string {
  return [
    `イジログの運営スタッフ（${STAFF_ORG_LABELS[invite.org]}）の招待コードです。`,
    '',
    formatInviteCode(invite.code),
    '',
    'イジログにログインして、設定 →「運営スタッフの招待コードを入れる」から入力してください。',
    `${jstDateTime(invite.expires_at)} まで、1回だけ使えます。`,
  ].join('\n');
}

async function shareInvite(invite: StaffInviteRow) {
  try {
    await Share.share({ message: inviteMessage(invite) });
  } catch (e) {
    alertError('共有できませんでした', e, 'IJ-APP-001');
  }
}

function Manage({ me }: { me: StaffOrg }) {
  const colors = useColors();
  const qc = useQueryClient();
  const members = useStaffMembers();
  const invites = useStaffInvites();
  const [org, setOrg] = useState<StaffOrg>(me);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ['staffMembers'] }), qc.invalidateQueries({ queryKey: ['staffInvites'] })]);

  if (!members.isSuccess || !invites.isSuccess) return <QueryFallback queries={[members, invites]} />;

  const now = new Date();
  const active = invites.data.filter((i) => inviteStatus(i, now) === 'active');
  const past = invites.data.filter((i) => inviteStatus(i, now) !== 'active');

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert('入力を確認してください', '運営メニューに出す名前を入れてください。例：店長 山田');
      return;
    }
    if ([...trimmed].length > NAME_MAX) {
      Alert.alert('入力を確認してください', `名前は${NAME_MAX}文字までです。`);
      return;
    }
    setBusy(true);
    try {
      const invite = await createStaffInvite(org, trimmed);
      setName('');
      await refresh();
      const share = await askToConfirm(
        `招待コード ${formatInviteCode(invite.code)}`,
        `${trimmed}さん（${STAFF_ORG_LABELS[invite.org]}）の招待コードを作りました。${jstDateTime(invite.expires_at)} まで、1回だけ使えます。メッセージなどで相手に送ってください。`,
        { cancel: 'あとで', ok: '送る' },
      );
      if (share) await shareInvite(invite);
    } catch (e) {
      alertError('招待コードを作れませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (invite: StaffInviteRow) => {
    const ok = await askToConfirm('この招待コードを取り消しますか', `${formatInviteCode(invite.code)}（${invite.display_name}さん）は使えなくなります。`, {
      cancel: 'キャンセル',
      ok: '取り消す',
    });
    if (!ok) return;
    try {
      await revokeStaffInvite(invite.id);
    } catch (e) {
      alertError('取り消せませんでした', e);
    } finally {
      await refresh();
    }
  };

  const remove = async (member: StaffMemberRow) => {
    const label = member.display_name ?? '名前なし';
    const ok = await askToConfirm(
      '運営スタッフから外しますか',
      `${label}（${STAFF_ORG_LABELS[member.org]}）の運営メニューが出なくなります。アカウントと、その人の車・記録はそのまま残ります。戻すときは、新しい招待コードを渡してください。`,
      { cancel: 'キャンセル', ok: '外す' },
    );
    if (!ok) return;
    try {
      await removeStaffMember(member.user_id);
    } catch (e) {
      alertError('外せませんでした', e);
    } finally {
      await refresh();
    }
  };

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={members.isRefetching || invites.isRefetching}
          onRefresh={() => void Promise.all([members.refetch(), invites.refetch()])}
          tintColor={colors.textSecondary}
        />
      }
    >
      <AppText variant="caption">
        招待コードを作って相手に送ると、相手がアプリの設定で入れたときに運営スタッフになります。コードは7日間、1回だけ使えます。
        {me === 'holy' ? 'HOLY のスタッフは、両社のスタッフを追加・解除できます。' : 'たにぐち自動車のスタッフを追加・解除できます。'}
      </AppText>

      <SectionTitle>招待コードを作る</SectionTitle>
      <Card>
        {me === 'holy' && (
          <View style={{ gap: 6 }}>
            <AppText variant="label">所属</AppText>
            <ChoiceChips<StaffOrg>
              options={[
                { value: 'holy', label: STAFF_ORG_LABELS.holy },
                { value: 'taniguchi', label: STAFF_ORG_LABELS.taniguchi },
              ]}
              value={org}
              onChange={setOrg}
            />
          </View>
        )}
        <Field
          label="運営メニューに出す名前"
          value={name}
          onChangeText={setName}
          maxLength={NAME_MAX}
          placeholder="店長 山田"
          hint="スタッフの一覧で、誰なのかを見分けるために使います。利用者の画面には出ません。"
        />
        <Button title="招待コードを作る" icon="key-outline" loading={busy} onPress={create} />
      </Card>

      <SectionTitle>使える招待コード</SectionTitle>
      {active.length === 0 ? (
        <Card>
          <EmptyState icon="key-outline" title="使える招待コードはありません" />
        </Card>
      ) : (
        <ListCard>
          {active.map((invite) => (
            <View key={invite.id} style={{ paddingVertical: spacing.md, gap: 4 }}>
              <AppText selectable style={{ fontFamily: fonts.num, fontSize: 20, letterSpacing: 2 }}>
                {formatInviteCode(invite.code)}
              </AppText>
              <AppText variant="caption">
                {invite.display_name}さん／{STAFF_ORG_LABELS[invite.org]}／{jstDateTime(invite.expires_at)} まで
              </AppText>
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <Button title="送る" variant="secondary" icon="share-outline" onPress={() => void shareInvite(invite)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button title="取り消す" variant="plain" onPress={() => void revoke(invite)} />
                </View>
              </View>
            </View>
          ))}
        </ListCard>
      )}

      <SectionTitle>運営スタッフ</SectionTitle>
      <ListCard>
        {members.data.map((member) => (
          <View key={member.user_id} style={{ paddingVertical: spacing.md, gap: 4 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
              <Badge label={STAFF_ORG_LABELS[member.org]} tone="neutral" />
              {member.is_me && <Badge label="自分" />}
            </View>
            <AppText style={{ fontFamily: fonts.semibold }}>{member.display_name ?? '名前なし'}</AppText>
            <AppText variant="caption">{jstDate(member.created_at)} から</AppText>
            {!member.is_me && canManageStaff(me, member.org) && (
              <Button title="運営スタッフから外す" variant="destructive" onPress={() => void remove(member)} />
            )}
          </View>
        ))}
      </ListCard>

      {past.length > 0 && (
        <>
          <SectionTitle>これまでの招待コード（30日分）</SectionTitle>
          <ListCard>
            {past.map((invite) => {
              const status = inviteStatus(invite, now);
              return (
                <View key={invite.id} style={{ paddingVertical: spacing.md, gap: 4 }}>
                  <Badge label={INVITE_STATUS_LABELS[status]} tone="neutral" />
                  <AppText variant="caption">
                    {formatInviteCode(invite.code)}／{invite.display_name}さん／{STAFF_ORG_LABELS[invite.org]}
                    {invite.used_at ? `／${jstDateTime(invite.used_at)} に使用` : ''}
                  </AppText>
                </View>
              );
            })}
          </ListCard>
        </>
      )}
    </Screen>
  );
}
