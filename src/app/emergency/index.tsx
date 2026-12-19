import { router } from 'expo-router';
import { Linking, View } from 'react-native';
import { AppText, Button, Card, Disclosure, EmptyState, Notice, QueryFallback, Screen, SectionTitle } from '../../components/ui';
import { alertError } from '../../lib/alerts';
import { EMERGENCY_KIND_LABELS, useEmergencyContacts, useVehicles, type EmergencyContactRow } from '../../lib/data';
import { dialUrl } from '../../lib/emergency';
import { AppError } from '../../lib/error-codes';
import { spacing } from '../../theme';

async function call(c: EmergencyContactRow) {
  try {
    await Linking.openURL(dialUrl(c.phone));
  } catch (e) {
    alertError('電話をかけられませんでした', new AppError('IJ-APP-002', `${c.name}：${c.phone}\n電話の使える端末から、この番号にかけてください。`, e instanceof Error ? e.message : null));
  }
}

/** 緊急時の連絡先。事故・故障のときに、保険会社・ロードサービスへすぐ電話する */
export default function EmergencyContacts() {
  const contacts = useEmergencyContacts();
  const vehicles = useVehicles();
  if (!contacts.isSuccess || !vehicles.isSuccess) return <QueryFallback queries={[contacts, vehicles]} />;
  const nameOf = (id: string | null) => (id ? (vehicles.data.find((v) => v.id === id)?.name ?? null) : null);
  const edit = (id?: string) => router.push({ pathname: '/emergency/edit', params: id ? { id } : {} });

  return (
    <Screen>
      <Notice title="けが人がいるとき・危険なとき">まず 119（救急）・110（警察）に連絡し、安全な場所に移ってください。</Notice>
      {contacts.data.length === 0 ? (
        <EmptyState
          icon="call-outline"
          title="連絡先が登録されていません"
          description="保険会社・ロードサービスの番号を入れておくと、ここからすぐ電話できます。"
          action={{ label: '連絡先を登録する', onPress: () => edit() }}
        />
      ) : (
        <>
          {contacts.data.map((c) => (
            <Card key={c.id} style={{ gap: spacing.sm }}>
              <View style={{ gap: 2 }}>
                <AppText variant="label">{`${EMERGENCY_KIND_LABELS[c.kind]}${nameOf(c.vehicle_id) ? `・${nameOf(c.vehicle_id)}` : ''}`}</AppText>
                <AppText variant="heading">{c.name}</AppText>
                {c.note && <AppText variant="caption">{c.note}</AppText>}
              </View>
              <Button title={`電話する　${c.phone}`} icon="call-outline" onPress={() => call(c)} />
              <Button title="編集" variant="plain" onPress={() => edit(c.id)} />
            </Card>
          ))}
          <Button title="連絡先を追加する" variant="secondary" onPress={() => edit()} />
        </>
      )}

      {/* 事故・故障のときにすること（下）は安全に関わるので開いたまま。医療の情報の案内は畳む */}
      <Card>
        <Disclosure title="医療の情報について" summary="イジログでは預かりません">
          <AppText variant="caption">
            血液型・持病・服薬などの医療の情報は、イジログでは預かりません。iPhone は「ヘルスケア」アプリのメディカル ID、Android は「緊急情報」に登録すると、ロック中の画面から救急隊などが見られます。登録した内容の正しさは、ご自身で確かめてください。
          </AppText>
        </Disclosure>
      </Card>
      <SectionTitle>事故・故障のときにすること</SectionTitle>
      <Card>
        <AppText variant="caption">1. ハザードランプをつけ、発炎筒・停止表示板を置き、安全な場所に移る</AppText>
        <AppText variant="caption">2. けが人がいれば 119、事故は 110 に連絡する（事故の届け出は義務です）</AppText>
        <AppText variant="caption">3. 保険会社の事故の受付・ロードサービスに連絡する</AppText>
      </Card>
    </Screen>
  );
}
