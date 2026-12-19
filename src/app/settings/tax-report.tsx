import { useMemo, useState } from 'react';
import { Share, View } from 'react-native';
import { annualBookkeeping, bookkeepingCsv, defaultBookkeepingYear, loanKindForAcquisition } from '@domain/bookkeeping.ts';
import { EXPENSE_CATEGORY_LABELS } from '@domain/costs.ts';
import { AppText, Button, Card, Disclosure, Divider, Field, Num, QueryFallback, Screen, SectionTitle, Segmented } from '../../components/ui';
import { bookkeepingExpenses, updateVehicle, useInvalidate, useVehicleBundle, type VehicleBundle } from '../../lib/data';
import { parseInteger, yen } from '../../lib/format';
import { spacing } from '../../theme';
import { alertError } from '../../lib/alerts';

/**
 * 確定申告用のまとめ。1年（1月〜12月）の維持費を勘定科目ごとにまとめ、仕事で使う割合を掛けた「経費にする額」を出す。
 * 画面には計算後の数字だけを出し、明細は表（CSV）にして送る（会計ソフト・表計算ソフト・税理士へ）。
 */
export default function TaxReport() {
  const { bundle } = useVehicleBundle();
  if (!bundle.isSuccess) return <QueryFallback queries={[bundle]} />;
  return <Report bundle={bundle.data} />;
}

function Report({ bundle }: { bundle: VehicleBundle }) {
  const invalidate = useInvalidate();
  const { vehicle, expenses, today } = bundle;
  const thisYear = Number(today.slice(0, 4));
  // 記録のある年のうち新しい3年（申告の時期は前の年から）
  const years = useMemo(() => {
    const set = new Set<number>([defaultBookkeepingYear(today), thisYear]);
    for (const e of expenses) set.add(Number(e.spent_on.slice(0, 4)));
    return [...set].filter((y) => y <= thisYear).sort((a, b) => b - a).slice(0, 3);
  }, [expenses, today, thisYear]);
  const [year, setYear] = useState(defaultBookkeepingYear(today));
  const savedPercent = vehicle.business_use_percent ?? null;
  const [percentText, setPercentText] = useState(savedPercent != null ? String(savedPercent) : '');
  const [busy, setBusy] = useState(false);

  const percentN = parseInteger(percentText);
  const percentValid = percentN == null || (Number.isFinite(percentN) && percentN >= 0 && percentN <= 100);
  const percent = percentValid ? percentN : savedPercent;
  const defaultLoanKind = loanKindForAcquisition(vehicle.acquisition_type);
  const report = useMemo(
    () => annualBookkeeping(bookkeepingExpenses(expenses), year, percent, defaultLoanKind),
    [expenses, year, percent, defaultLoanKind],
  );

  const savePercent = async () => {
    if (!percentValid) return;
    setBusy(true);
    try {
      await updateVehicle(vehicle.id, { business_use_percent: percentN });
      await invalidate();
    } catch (e) {
      alertError('保存できませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    const title = `イジログ 維持費の明細 ${year}年（${vehicle.name}）`;
    const csv = bookkeepingCsv(report, (c) => EXPENSE_CATEGORY_LABELS[c], title);
    try {
      await Share.share({ title, message: csv });
    } catch (e) {
      alertError('送れませんでした', e);
    }
  };

  return (
    <Screen>
      <Segmented options={years.map((y) => ({ value: String(y), label: `${y}年` }))} value={String(year)} onChange={(v) => setYear(Number(v))} />
      <Card>
        <AppText variant="label">経費にする額</AppText>
        <Num size={36}>{yen(report.businessYen)}</Num>
        <AppText variant="caption">
          {`${year}年1月〜12月に記録した ${report.lines.length}件（${vehicle.name}）。支払った合計 ${yen(report.totalYen)}`}
        </AppText>
        {/* 勘定科目ごとの額は、ふだん閉じる */}
        {report.byAccount.length > 0 && (
          <>
            <Divider />
            <Disclosure title="勘定科目ごと" summary={`${report.byAccount.length}科目`}>
              {report.byAccount.map((t) => (
                <View key={t.account} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <AppText>{t.account}</AppText>
                  <Num>{yen(t.businessYen)}</Num>
                </View>
              ))}
              {report.businessConsumptionTaxYen > 0 && (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <AppText variant="caption">うち消費税</AppText>
                  <Num>{yen(report.businessConsumptionTaxYen)}</Num>
                </View>
              )}
            </Disclosure>
          </>
        )}
        {report.loanInterestMissingCount > 0 && (
          <AppText variant="caption">{`利息が分からないローンの支払い ${report.loanInterestMissingCount}件は経費に入れていません（記録に「うち利息」を入れると入ります）`}</AppText>
        )}
        {report.onAccountCount > 0 && (
          <AppText variant="caption">{`掛けカードの給油 ${report.onAccountCount}件・${yen(report.onAccountYen)} は、未払いでも使った年の経費です`}</AppText>
        )}
      </Card>

      <SectionTitle>仕事で使う割合</SectionTitle>
      <Card>
        <Field
          label={`${vehicle.name}を仕事で使う割合（任意）`}
          value={percentText}
          onChangeText={setPercentText}
          keyboardType="number-pad"
          suffix="%"
          placeholder="例：60"
          hint={percentValid ? '空欄なら全額を経費にします' : '0〜100 の数字で入れてください'}
        />
        <Button
          title="割合を保存する"
          variant="secondary"
          disabled={!percentValid || percentN === savedPercent}
          loading={busy}
          onPress={savePercent}
        />
      </Card>

      <Button title="明細を表（CSV）で送る" disabled={report.lines.length === 0} onPress={share} />
      <AppText variant="caption" style={{ marginTop: spacing.xs }}>
        金額は目安です。申告の前にレシート・請求書と確かめてください。
      </AppText>
    </Screen>
  );
}
