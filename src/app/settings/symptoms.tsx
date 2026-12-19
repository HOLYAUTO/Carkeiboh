import { router } from 'expo-router';
import { AppText, Button, Card, Disclosure, Notice, Screen } from '../../components/ui';
import { SYMPTOM_GUIDES } from '../../lib/symptoms';

/** 気になる症状の確認のしかた。確認する項目と原因の候補を出すだけで、診断はしない */
export default function Symptoms() {
  return (
    <Screen>
      <Notice title="診断ではありません">
        確認のしかたと原因の例です。気になるときは整備工場で点検を受けてください。
      </Notice>
      {SYMPTOM_GUIDES.map((g) => (
        <Card key={g.id}>
          {/* 症状の名前だけを並べ、確かめることと原因の例は押したときに開く。すぐに相談すべきときの注意は畳まない */}
          <Disclosure heading title={g.title} summary={`確かめること ${g.checks.length}つ`}>
            <AppText variant="label">確かめること</AppText>
            {g.checks.map((c) => (
              <AppText key={c}>・{c}</AppText>
            ))}
            <AppText variant="label">考えられる原因の例</AppText>
            {g.causes.map((c) => (
              <AppText key={c} variant="caption">・{c}</AppText>
            ))}
          </Disclosure>
          {g.urgent && <Notice title="すぐに相談したほうがよいとき">{g.urgent}</Notice>}
        </Card>
      ))}
      <Button title="整備工場を探す" variant="secondary" onPress={() => router.push('/shops')} />
    </Screen>
  );
}
