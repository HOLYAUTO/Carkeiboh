import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { businessAmount, withConsumptionTax, type LoanKind } from '@domain/bookkeeping.ts';
import { findPossibleDuplicates } from '@domain/duplicates.ts';
import { checkPhotoDate } from '@domain/photo-date.ts';
import {
  calculateFuelCost,
  estimateFuelLiters,
  FUEL_TYPE_LABELS,
  fuelEconomySegments,
  isValidFuelLiters,
  isValidFuelUnitPrice,
} from '@domain/fuel.ts';
import { checkOdoEntry } from '@domain/odo.ts';
import { distanceUnitLabel, fromKm, toKm } from '@domain/units.ts';
import type { ShakenLegalFees } from '@domain/shaken-fees.ts';
import { fiscalYearOf } from '@domain/vehicle-tax.ts';
import { draftForSplit, type RecordDraft } from '@shared/record-draft.ts';
import { toMeterReplacements } from '@shared/db-mapping.ts';
import { alertError, askToConfirm } from '../lib/alerts';
import {
  expensesForMatch,
  fuelFills,
  saveExpense,
  saveOdoReading,
  saveOilChange,
  saveWearCheck,
  useInvalidate,
  useVehicleCertificate,
  vehicleUnit,
  WORK_KIND_LABELS,
  type VehicleBundle,
  type WorkKind,
} from '../lib/data';
import { fullDate, parseDecimal, parseInteger, parseMillimeters, yen } from '../lib/format';
import { isWearKind, kindLabel, type EditTarget, type RecordKind } from '../lib/record-kinds';
import { spacing } from '../theme';
import { ComputedAmount } from './ComputedAmount';
import { FuelEconomyPreview, FuelFields } from './FuelFields';
import { QuickInput } from './QuickInput';
import { PaymentFields, TaxSpecNotice, WearFields } from './record-form/sections';
import { useInputMetrics } from './record-form/useInputMetrics';
import { useLeaveGuard } from './record-form/useLeaveGuard';
import {
  canPayOnAccount,
  estimateMeterKm,
  initialAmountIsManual,
  initialValues,
  isDirty,
  lastFuelUnitPrice,
  recordDate,
  recordTaxes,
  type FormValues,
} from './record-form/values';
import { AppText, Button, Card, ChoiceChips, DateField, Disclosure, Field, Notice, ToggleRow } from './ui';

function litersText(n: number | null): string {
  return n == null ? '' : n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
}


/** レシートの品目ごとの判定（車に関係しない品目を除いた・分からない品目がある）を、利用者に知らせる文 */
/** 車検の法定費用の目安の内訳（自動で入れたことと、違えば直すことを書く） */
function legalFeesHint(f: ShakenLegalFees): string {
  const parts = [`重量税 ${yen(f.weightTaxYen)}`];
  if (f.compulsoryInsuranceYen != null) parts.push(`自賠責保険料（24か月）${yen(f.compulsoryInsuranceYen)}`);
  parts.push(`印紙代 ${yen(f.stampYen)}`);
  const missing = f.compulsoryInsuranceYen == null ? '自賠責保険料を足してください。' : '';
  return `目安を自動で入れました（${parts.join('・')}）。${missing}請求書と違えば直してください。`;
}

function receiptItemNotes(d: RecordDraft, usesAmount: boolean): string[] {
  if (!usesAmount) return [];
  const list = (items: { name: string; amountYen: number }[]) => items.map((i) => `${i.name} ${yen(i.amountYen)}`).join('、');
  const notes: string[] = [];
  if (d.excludedItems?.length && d.receiptTotalYen != null) {
    notes.push(
      d.amountYen != null
        ? `車に関係しない品目（${list(d.excludedItems)}）を除いた金額を入れました（レシートの合計 ${yen(d.receiptTotalYen)}）。${d.excludedEstimated ? '税の書き方から、割合で分けた見込みです。' : ''}`
        : `レシートの品目（${list(d.excludedItems)}）は、車に関係しないようです。金額は入れていません。`,
    );
  }
  if (d.uncertainItems?.length) notes.push(`車に関係するか分からない品目（${list(d.uncertainItems)}）は、金額に含めています。`);
  return notes;
}

const LOAN_KIND_OPTIONS: { value: LoanKind; label: string }[] = [
  { value: 'loan', label: 'ローン（残価設定型を含む）' },
  { value: 'lease', label: 'リース' },
];

const WORK_KIND_OPTIONS = (Object.keys(WORK_KIND_LABELS) as WorkKind[]).map((v) => ({ value: v, label: WORK_KIND_LABELS[v] }));
/** 1件の記録を入れる・直すフォーム。項目（kind）によって出す入力欄を変える */
export function RecordForm({
  bundle,
  kind,
  target,
  onSaved,
  prefill,
  initialDraft,
}: {
  bundle: VehicleBundle;
  kind: RecordKind;
  target?: EditTarget;
  /** 新しい記録に最初から入れておく値（スタンドに来たときの給油など） */
  prefill?: { note?: string };
  /** 写真で読み取った内容（レシートをまとめて取り込む画面から開いたとき）。開いたときに一度だけ入れる */
  initialDraft?: RecordDraft;
  /** 保存した記録を `/records/[id]` で開くための ID（例：`expense:…`）を渡す */
  onSaved: (recordRef: string) => void;
}) {
  const invalidate = useInvalidate();
  const certificate = useVehicleCertificate(bundle.vehicle);
  // 走行距離は DB では km。入力欄は車両の単位（km / mile）で見せる
  const unit = vehicleUnit(bundle.vehicle);
  const [initial] = useState(() => initialValues(bundle, kind, unit, target, prefill?.note));
  const [form, setForm] = useState(initial);
  const update = (patch: Partial<FormValues>) => setForm((f) => ({ ...f, ...patch }));
  const { date, liters, unitPrice, fuelType, onAccount, fullTank, note, replaced, remaining, filterChanged, workKind, parts, loanKind, interest } = form;
  const isLoan = kind === 'loan_lease';
  const hasWork = kind === 'maintenance' || kind === 'repair';
  // 新しい記録は、走行距離にペースからの見込みを最初から入れておく（自分で入れるまで。日付を変えたら見込みも変わる）
  const [odoTouched, setOdoTouched] = useState(!!target);
  // 金額を自分で入れた（またはレシートから読んだ）ら、給油量×単価の計算で上書きしない。空にすると自動に戻る
  const [amountManual, setAmountManual] = useState(() => initialAmountIsManual(initial));
  // 車検の「うち法定費用」は、自分で入れるまで計算した目安（重量税・自賠責保険料・印紙代）を入れておく（編集で既に値があれば上書きしない）
  const [exemptManual, setExemptManual] = useState(initial.exempt !== '' || !!target);
  const [busy, setBusy] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  /** 読み取ったレシートに項目の違う品目があったとき、そのレシート（項目ごとに分けて登録する画面へ渡す） */
  const [splitSource, setSplitSource] = useState<RecordDraft | null>(null);

  const isOil = kind === 'oil_change';
  const isOdoOnly = kind === 'odometer';
  const isFuel = kind === 'fuel';
  const isShaken = kind === 'shaken';
  const wear = isWearKind(kind) ? kind : null;
  const payableOnAccount = canPayOnAccount(kind);
  const fuelRowId = target?.type === 'expense' && target.row.category === 'fuel' ? target.row.id : null;
  // 新しい給油・オイル交換は「走行距離と金額」だけを見せ、ほかは自動で入れた内容としてまとめる（「内容を変える」で開く）
  const simple = !target && (isFuel || isOil);
  const [showDetails, setShowDetails] = useState(false);

  // 走行距離
  const estimateKm = target ? null : estimateMeterKm(bundle, kind, date);
  const odoFromEstimate = !odoTouched && form.odoText === '' && estimateKm != null;
  const odo = odoFromEstimate ? String(fromKm(estimateKm, unit)) : form.odoText;
  const odoInput = parseInteger(odo);
  const odoKm = odoInput == null ? null : toKm(odoInput, unit);
  const odoRequired = isOil || isOdoOnly;

  // 給油
  const litersN = parseDecimal(liters, 2);
  const unitPriceN = parseDecimal(unitPrice, 1);
  const litersValid = litersN == null || isValidFuelLiters(litersN);
  const unitPriceValid = unitPriceN == null || isValidFuelUnitPrice(unitPriceN);
  const basis = onAccount ? 'tax_excluded' : 'tax_included';
  const fuelCost =
    isFuel && litersN != null && unitPriceN != null && litersValid && unitPriceValid
      ? calculateFuelCost({ date, fuelType, liters: litersN, unitPriceYen: unitPriceN, basis })
      : null;

  // 自動車税・重量税
  const taxes = recordTaxes(kind, bundle.vehicle, certificate.data, date);
  const { carTax, legalFees } = taxes;

  // 金額。自分で入れていなければ、給油量×単価や自動車税で計算した額を入れる
  const autoAmountYen = fuelCost?.totalYen ?? carTax?.amountYen ?? null;
  const amount = !amountManual && autoAmountYen != null ? String(autoAmountYen) : form.amount;
  const fieldYen = parseInteger(amount);
  const fieldOk = fieldYen != null && Number.isFinite(fieldYen) && fieldYen > 0;
  // かけ（給油以外）は、入れた税抜の金額に消費税を足して税込にする。車検は法定費用（消費税のかからない分）を除いて足す
  const exemptText = !exemptManual && legalFees ? String(legalFees.totalYen) : form.exempt;
  const exemptN = isShaken ? parseInteger(exemptText) : null;
  const exemptOk = exemptN == null || (Number.isFinite(exemptN) && exemptN >= 0 && (!fieldOk || exemptN <= fieldYen!));
  const taxExcludedEntry = onAccount && payableOnAccount && !isFuel;
  const onAccountTotal = taxExcludedEntry && fieldOk && exemptOk ? withConsumptionTax(fieldYen!, date, exemptN ?? 0) : null;
  const amountYen = onAccountTotal ? onAccountTotal.totalYen : fieldYen;
  // 金額だけ入れた給油は、同じ油種の前回の税込の単価から給油量を見込む（量か単価を入れたら、見込みは使わない）
  const lastUnitPrice = isFuel && !target ? lastFuelUnitPrice(bundle, fuelType) : null;
  const estimatedLiters =
    isFuel && !target && litersN == null && unitPriceN == null && !onAccount && fieldOk && lastUnitPrice != null
      ? estimateFuelLiters(fieldYen!, lastUnitPrice)
      : null;
  const fuelLiters = litersN ?? estimatedLiters;
  // ponytail: タイヤ・ブレーキの費用は「整備」の支出で記録する（オイルのように記録へ紐づけない）。
  // 実証実験で費用まで一度に入れたいという声が多ければ、expenses に wear_check_id を足す
  const amountRequired = !isOil && !isOdoOnly && !wear;
  // 仕事で使う割合を設定していれば、経費にする額も見せる
  const businessPercent = bundle.vehicle.business_use_percent ?? null;
  const businessOf = (totalYen: number | undefined) =>
    businessPercent != null && totalYen != null ? { percent: businessPercent, yen: businessAmount(totalYen, businessPercent) } : null;
  // 自分で入れた金額（レシートなど）が計算と違えば知らせる
  const mismatchWith = (computedYen: number | undefined) => (computedYen != null && fieldOk && fieldYen !== computedYen ? fieldYen : null);
  const applyComputedAmount = (amountText: string) => {
    update({ amount: amountText });
    setAmountManual(false);
  };

  // 満タンで走行距離と給油量があれば、前回の満タンからの燃費をその場で見せる
  // 給油の記録は多くても数百件なので、毎回計算する（useMemo にすると、計算後の金額の表示と組み合わせたとき React Compiler の lint が通らない）
  const economy = (() => {
    // 見込みの走行距離では燃費を出さない（メーターの数字を入れてから）
    if (!isFuel || !fullTank || odoFromEstimate || odoKm == null || !Number.isFinite(odoKm) || fuelLiters == null || !litersValid) return null;
    const others = fuelFills(bundle.expenses.filter((e) => e.id !== fuelRowId));
    const candidate = { id: '__editing__', date, odoKm, liters: fuelLiters, fullTank: true, amountYen: 0 };
    return fuelEconomySegments([...others, candidate], toMeterReplacements(bundle.meterReplacements)).find((seg) => seg.toId === '__editing__') ?? null;
  })();

  const remainingMm = parseMillimeters(remaining);
  const odoValid = odoKm == null ? !odoRequired : Number.isFinite(odoKm) && odoKm <= 2_000_000;
  const amountValid = amountYen == null ? !amountRequired : Number.isFinite(amountYen) && amountYen > 0 && amountYen < 100_000_000;
  const remainingValid = remainingMm == null || (Number.isFinite(remainingMm) && remainingMm <= 30);
  const fuelValid = !isFuel || (litersValid && unitPriceValid);
  // ローンのうち利息（任意）。金額より大きくはできない
  const interestN = isLoan && loanKind === 'loan' ? parseInteger(interest) : null;
  const interestOk = interestN == null || (Number.isFinite(interestN) && interestN >= 0 && (amountYen == null || interestN <= amountYen));
  const valid = !!date && odoValid && amountValid && remainingValid && fuelValid && exemptOk && interestOk;
  // 入れた値に直すところがあれば、まとめずに入力欄を開いておく
  const detailsOpen = !simple || showDetails || !fuelValid;

  // 見込みの走行距離や自動で入れた金額だけでは、入力途中にしない（比べるのは入力欄に入れた値）
  const dirty = isDirty(form, initial);
  const { allowLeave } = useLeaveGuard(dirty);
  const metrics = useInputMetrics({
    vehicleId: bundle.vehicle.id,
    kind,
    isEdit: !!target,
    values: { date, odo, amount, note, remaining, filterChanged: String(filterChanged), liters, unitPrice, exempt: exemptText },
    dirty,
  });

  /**
   * 写真・音声で読み取った値を入れる。読み取れなかった項目は今の入力を残す。
   * レシートに項目の違う品目が混ざっていれば（splits）、この項目の分だけを入れ、ほかの項目は分けて登録できるよう案内する
   */
  const applyDraft = (source: RecordDraft, via: 'photo' | 'voice') => {
    const splits = source.splits && source.splits.length >= 2 && !target ? source.splits : null;
    const own = splits?.find((s) => s.category === kind) ?? null;
    const d = own ? draftForSplit(source, own) : source;
    setSplitSource(splits ? source : null);
    const patch: Partial<FormValues> = {};
    const drafted: Record<string, string> = {};
    const filled: string[] = [];
    if (d.date) {
      patch.date = drafted.date = d.date;
      filled.push('日付');
    } else if (d.odo != null && d.photoTakenOn && d.photoTakenOn <= bundle.today) {
      // メーターの写真の走行距離は、写真を撮った日の値
      patch.date = drafted.date = d.photoTakenOn;
      filled.push('日付（写真を撮った日）');
    }
    if (d.odo != null) {
      patch.odoText = drafted.odo = String(d.odo);
      setOdoTouched(true);
      filled.push('走行距離');
    }
    if (d.amountYen != null && !isOdoOnly && !wear) {
      patch.amount = drafted.amount = String(d.amountYen);
      setAmountManual(true);
      // レシート・音声の金額は、その場で払った税込の金額
      patch.onAccount = false;
      filled.push('金額');
    }
    if (isFuel) {
      if (d.fuelLiters != null) {
        patch.liters = drafted.liters = String(d.fuelLiters);
        filled.push('給油量');
      }
      if (d.fuelUnitPrice != null) {
        patch.unitPrice = drafted.unitPrice = String(d.fuelUnitPrice);
        // レシート・店頭の単価は税込（その場で払った）。音声で「税抜」と言うことは考えない
        patch.onAccount = false;
        filled.push('単価');
      }
      if (d.fuelType) {
        patch.fuelType = d.fuelType;
        filled.push('油種');
      }
      if (d.fullTank != null) patch.fullTank = d.fullTank;
    }
    if (d.filterChanged != null && isOil) {
      patch.filterChanged = d.filterChanged;
      drafted.filterChanged = String(d.filterChanged);
      filled.push('フィルター');
    }
    if (d.note && !isOil && !isOdoOnly) {
      patch.note = drafted.note = d.note.slice(0, 200);
      filled.push('メモ');
    }
    if (hasWork && d.parts) {
      patch.parts = drafted.parts = d.parts.slice(0, 200);
      filled.push('交換した部品・作業');
    }
    if (kind === 'maintenance' && d.workKind) {
      patch.workKind = drafted.workKind = d.workKind;
      filled.push('作業の内容');
    }
    update(patch);
    metrics.drafted(via, drafted);
    // タイヤ・ブレーキは走行距離を中心に読み取る（金額は使わない）。整備・走行距離と出ても選び直しを勧めない
    const sameKind = d.category === kind || (wear && (d.category === 'maintenance' || d.category === 'odometer'));
    const splitNote = splits
      ? `このレシートには、${splits.map((s) => `${kindLabel(s.category)} ${yen(s.amountYen)}`).join('・')}の${splits.length}つの項目が含まれています。${
          own ? `「${kindLabel(kind)}」の分だけを入れました。` : !isOdoOnly && !wear ? '金額はレシートの合計のままです。' : ''
        }ほかの項目もまとめて登録するときは、下の「項目ごとに分けて登録する」を押してください。`
      : '';
    const otherKind = !splits && d.category && !sameKind ? `内容は「${kindLabel(d.category)}」のようです。項目が違う場合は選び直してください。` : '';
    const checks = [
      ...(splitNote ? [splitNote] : []),
      ...(source.splitEstimated && own ? ['税の書き方から、品目の金額の割合で項目ごとに分けた見込みです。'] : []),
      // この項目の分だけを入れたときは、除いた品目だけを知らせる（「除いた金額を入れました」は合計の話なので合わない）
      ...(own
        ? source.excludedItems?.length
          ? [`車に関係しない品目（${source.excludedItems.map((i) => i.name).join('、')}）は除いて分けました。`]
          : []
        : receiptItemNotes(source, !isOdoOnly && !wear)),
      ...checkPhotoDate({ takenOn: d.photoTakenOn ?? null, recordDate: d.date ?? null, hasOdo: d.odo != null, today: bundle.today }).map((w) => w.message),
    ];
    setDraftNotice(
      [
        filled.length > 0
          ? `${filled.join('・')}を入れました。間違いがないか確かめてから記録してください。${otherKind}`
          : `読み取れる内容がありませんでした。もう一度試すか、手で入力してください。${otherKind}`,
        ...checks,
      ].join('\n\n'),
    );
  };

  const appliedInitialDraft = useRef(false);
  useEffect(() => {
    if (initialDraft && !appliedInitialDraft.current) {
      appliedInitialDraft.current = true;
      applyDraft(initialDraft, 'photo');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 走行距離の見込みのまま・前後の記録と合わないときは、確かめてから保存する */
  const confirmOdo = async (): Promise<boolean> => {
    if (odoFromEstimate) {
      const ok = await askToConfirm(
        '走行距離は見込みのままです',
        `メーターの数字（${odo}${distanceUnitLabel(unit)}）と合っていますか。違えば直してから記録してください。`,
        { cancel: '直す', ok: '合っている' },
      );
      if (!ok) return false;
    }
    if (odoKm == null) return true;
    // 編集中の記録自身とは比べない
    const self = target?.row.odo_km != null ? { date: recordDate(target), odoKm: target.row.odo_km } : null;
    const others = bundle.points
      .filter((p) => !(self && p.date === self.date && p.odo_km === self.odoKm))
      .map((p) => ({ date: p.date, odoKm: p.odo_km }));
    const warnings = checkOdoEntry({ date, odoKm }, others, toMeterReplacements(bundle.meterReplacements), unit);
    metrics.warned(warnings.length);
    if (warnings.length === 0) return true;
    return askToConfirm('入力を確認してください', warnings.map((w) => w.message).join('\n\n'), { cancel: '修正する', ok: 'このまま登録' });
  };

  /**
   * 新しく入れる支出が、登録済みの支出と重なっていないかを確かめる（二重計上の防止。開発構想 2章・6章）。
   * 止めはせず、重なりそうな記録を見せて「このまま登録」か「見直す」かを選んでもらう
   */
  const confirmNotDuplicate = async (): Promise<boolean> => {
    if (target || isOdoOnly || isWearKind(kind) || amountYen == null) return true;
    const category = kind;
    const matches = findPossibleDuplicates({ date, category, amountYen, fuelLiters: isFuel ? fuelLiters : null }, expensesForMatch(bundle.expenses));
    if (matches.length === 0) return true;
    const lines = matches.slice(0, 3).map((m) => `・${m.message}`);
    if (matches.length > 3) lines.push(`ほか${matches.length - 3}件`);
    return askToConfirm(
      '同じ支出が登録済みかもしれません',
      `${lines.join('\n')}\n\n同じ支出を二度登録すると、維持費が多く数えられます。別の支出なら、このまま登録してください。`,
      { cancel: '見直す', ok: 'このまま登録' },
    );
  };

  /** 項目に合わせて保存し、`/records/[id]` で開くための ID を返す */
  const saveRecord = async (): Promise<string> => {
    const vehicleId = bundle.vehicle.id;
    // 編集している記録の ID（同じ種類の記録を編集しているときだけ。違えば新しく作る）
    const idOf = (type: EditTarget['type']) => (target?.type === type ? target.row.id : undefined);
    const payment = { onAccount: payableOnAccount && onAccount, enteredAmountYen: taxExcludedEntry ? fieldYen : null, exemptYen: isShaken ? exemptN : null };
    if (isOil) {
      const saved = await saveOilChange({ id: idOf('oil'), vehicleId, date, odoKm: odoKm!, oilChanged: true, filterChanged, amountYen, payment });
      return `oil:${saved.id}`;
    }
    if (isWearKind(kind)) {
      const saved = await saveWearCheck({ id: idOf('wear'), vehicleId, kind, date, odoKm, replaced, remainingMm, note: note.trim() || null });
      return `wear:${saved.id}`;
    }
    if (isOdoOnly) {
      const saved = await saveOdoReading({ id: idOf('odometer'), vehicleId, date, odoKm: odoKm! });
      return `odometer:${saved.id}`;
    }
    const saved = await saveExpense({
      id: idOf('expense'),
      vehicleId,
      category: kind,
      date,
      amountYen: amountYen!,
      odoKm,
      note: note.trim() || null,
      work: hasWork ? { kind: workKind || null, parts: parts.trim() || null } : null,
      fuel: isFuel ? { liters: fuelLiters, unitPrice: unitPriceN, priceBasis: unitPriceN != null ? basis : null, fuelType, fullTank } : null,
      loan: isLoan ? { kind: loanKind || null, interestYen: interestN } : null,
      payment,
    });
    return `expense:${saved.id}`;
  };

  const save = async () => {
    if (!valid || !(await confirmOdo()) || !(await confirmNotDuplicate())) return;
    setBusy(true);
    try {
      const recordRef = await saveRecord();
      metrics.saved(recordRef);
      await invalidate();
      allowLeave();
      onSaved(recordRef);
    } catch (e) {
      alertError('保存できませんでした', e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: spacing.md }}>
      {!target && <QuickInput kind={isWearKind(kind) ? 'odometer' : kind} today={bundle.today} unit={unit} onDraft={applyDraft} />}
      {draftNotice && <Notice title="読み取った内容を確認してください">{draftNotice}</Notice>}
      {splitSource && (
        <Button
          title="項目ごとに分けて登録する"
          variant="secondary"
          icon="git-branch-outline"
          onPress={() => {
            // この画面の入力は捨てて、分けた一覧（レシートをまとめて取り込む画面）に置き換える。
            // 一覧にはこの項目の分も並ぶので、ここで保存しなくても抜けない
            allowLeave();
            router.replace({ pathname: '/records/receipts', params: { draft: JSON.stringify(splitSource) } });
          }}
        />
      )}
      <Card>
        <AppText variant="heading">{kindLabel(kind)}</AppText>
        {detailsOpen && <DateField label="日付" value={date} onChange={(v) => v && update({ date: v })} />}
        <Field
          label={odoRequired ? '走行距離（ODO）' : '走行距離（ODO・任意）'}
          value={odo}
          onChangeText={(v) => {
            update({ odoText: v });
            setOdoTouched(true);
          }}
          keyboardType="number-pad"
          suffix={distanceUnitLabel(unit)}
          hint={
            odoKm != null && !Number.isFinite(odoKm)
              ? '数字で入力してください'
              : odoFromEstimate
                ? 'ペースからの見込み（メーターと違えば直す）'
                : isFuel
                  ? '満タンなら燃費を計算'
                  : undefined
          }
        />
        {payableOnAccount && detailsOpen && <PaymentFields onAccount={onAccount} onChange={(v) => update({ onAccount: v })} showStatementLink={isFuel && !target} />}
        {isFuel && detailsOpen && (
          <FuelFields
            fuelType={fuelType}
            onFuelType={(v) => update({ fuelType: v })}
            liters={liters}
            onLiters={(v) => {
              update({ liters: v });
              // 直している途中で入力欄が閉じないよう、開いたままにする
              setShowDetails(true);
            }}
            litersValid={litersValid}
            unitPrice={unitPrice}
            onUnitPrice={(v) => {
              update({ unitPrice: v });
              setShowDetails(true);
            }}
            unitPriceValid={unitPriceValid}
            onAccount={onAccount}
            fullTank={fullTank}
            onFullTank={(v) => update({ fullTank: v })}
          />
        )}
        {wear && (
          <WearFields
            kind={wear}
            replaced={replaced}
            onReplaced={(v) => update({ replaced: v })}
            remaining={remaining}
            onRemaining={(v) => update({ remaining: v })}
            remainingValid={remainingValid}
          />
        )}
        {!isOdoOnly && !wear && (
          <Field
            label={`${taxExcludedEntry ? '金額（税抜）' : '金額'}${isOil ? '（任意）' : ''}`}
            value={amount}
            onChangeText={(v) => {
              update({ amount: v });
              setAmountManual(v.trim() !== '');
            }}
            keyboardType="number-pad"
            suffix="円"
            hint={
              isFuel
                ? detailsOpen
                  ? '給油量×単価で自動で入ります'
                  : 'レシートの合計'
                : isOil
                  ? '入れると維持費に数えます'
                  : undefined
            }
          />
        )}
        {isShaken && (
          <Field
            label="うち法定費用（任意）"
            value={exemptText}
            onChangeText={(v) => {
              update({ exempt: v });
              setExemptManual(v.trim() !== '');
            }}
            keyboardType="number-pad"
            suffix="円"
            hint={
              !exemptOk
                ? '金額より小さい数字を入れてください'
                : !exemptManual && legalFees
                  ? legalFeesHint(legalFees)
                  : '重量税・自賠責保険料・印紙代の合計'
            }
          />
        )}
        {fuelCost && (
          <ComputedAmount
            // 入力した数字（給油量×単価）。計算後の金額と並べて見せる
            input={`${litersText(litersN)}L × ${litersText(unitPriceN)}円/L（${onAccount ? '税抜' : '税込'}）`}
            totalYen={fuelCost.totalYen}
            business={businessOf(fuelCost.totalYen)}
            mismatch={mismatchWith(fuelCost.totalYen) != null ? { enteredYen: fieldYen!, onUseComputed: () => applyComputedAmount(String(fuelCost.totalYen)) } : null}
          />
        )}
        {carTax && (
          <ComputedAmount
            input={`${taxes.specLabel}（${fiscalYearOf(date)}年度）`}
            totalYen={carTax.amountYen}
            business={businessOf(carTax.amountYen)}
            mismatch={mismatchWith(carTax.amountYen) != null ? { enteredYen: fieldYen!, onUseComputed: () => applyComputedAmount('') } : null}
          />
        )}
        {taxes.needsSpec && (kind === 'car_tax' || kind === 'shaken') && <TaxSpecNotice kind={kind} specComplete={taxes.specComplete} specLabel={taxes.specLabel} reason={taxes.unsupportedReason} />}
        {taxes.note && <AppText variant="caption">{taxes.note}</AppText>}
        {!fuelCost && onAccountTotal && (
          <ComputedAmount
            input={`税抜 ${yen(fieldYen!)}${exemptN ? `（うち法定費用 ${yen(exemptN)}）` : ''}`}
            totalYen={onAccountTotal.totalYen}
            business={businessOf(onAccountTotal.totalYen)}
          />
        )}
        {economy && <FuelEconomyPreview kmPerLiter={economy.kmPerLiter} distanceKm={economy.distanceKm} liters={economy.liters} unit={unit} />}
        {economy && estimatedLiters != null && (
          <AppText variant="caption">給油量は前回の単価からの見込み</AppText>
        )}
        {isOil && detailsOpen && <OilSpecNote vehicle={bundle.vehicle} />}
        {isOil && detailsOpen && (
          <ToggleRow
            title="フィルターも交換した"
            description="別の周期で管理します"
            value={filterChanged}
            onChange={(v) => update({ filterChanged: v })}
          />
        )}
        {isLoan && (
          <>
            <AppText variant="label">ローンかリースか</AppText>
            <ChoiceChips options={LOAN_KIND_OPTIONS} value={loanKind || null} onChange={(v) => update({ loanKind: loanKind === v ? '' : v })} />
            {loanKind === 'loan' && (
              <Field
                label="うち利息（任意）"
                value={interest}
                onChangeText={(v) => update({ interest: v })}
                keyboardType="number-pad"
                suffix="円"
                hint={
                  !interestOk
                    ? '金額より小さい数字を入れてください'
                    : '返済予定表の「利息」の額（確定申告で経費に分けます）'
                }
              />
            )}
          </>
        )}
        {kind === 'maintenance' && (
          <>
            <AppText variant="label">作業の内容（任意）</AppText>
            <ChoiceChips
              options={WORK_KIND_OPTIONS}
              value={workKind || null}
              onChange={(v) => update({ workKind: workKind === v ? '' : v })}
            />
          </>
        )}
        {(hasWork || (!isOil && !isOdoOnly)) &&
          (() => {
            const optional = (
              <>
                {hasWork && (
                  <Field
                    label="交換した部品・作業（任意）"
                    value={parts}
                    onChangeText={(v) => update({ parts: v })}
                    maxLength={200}
                    placeholder="例：ワイパーゴム、バッテリー、エアコンフィルター"
                    hint="ワイパーなどは「消耗品」にも記録すると次の目安を通知"
                  />
                )}
                {!isOil && !isOdoOnly && <Field label="メモ（任意）" value={note} onChangeText={(v) => update({ note: v })} maxLength={200} />}
              </>
            );
            // 新しく記録するときは、任意の欄をふだん閉じる。読み取りで入った値は閉じた行に出す。
            // 編集のときは入っている値が見えるよう開いたまま（開閉の切り替えで入力欄が作り直されないよう、target で分ける）
            if (target) return optional;
            const filled = [parts, note].map((v) => v.trim()).filter(Boolean).join('・');
            return (
              <Disclosure title={hasWork ? '部品・メモ（任意）' : 'メモ（任意）'} summary={filled || undefined}>
                {optional}
              </Disclosure>
            );
          })()}
        {wear && <AppText variant="caption">費用は「整備」で記録</AppText>}
        {kind === 'maintenance' && <AppText variant="caption">オイル交換は「オイル交換」で記録（二重に数えないため）</AppText>}
      </Card>
      {!detailsOpen && (
        <Card>
          <AppText variant="label">自動で入れた内容</AppText>
          <SummaryRow label="日付" value={date === bundle.today ? `${fullDate(date)}（今日）` : fullDate(date)} />
          {isFuel && (
            <>
              <SummaryRow
                label="給油量"
                value={
                  litersN != null
                    ? `${litersText(litersN)}L${unitPriceN != null ? `（${litersText(unitPriceN)}円/L）` : ''}`
                    : estimatedLiters != null
                      ? `約${litersText(estimatedLiters)}L（前回の単価 ${litersText(lastUnitPrice)}円/L から）`
                      : lastUnitPrice != null
                        ? '金額を入れると見込みます'
                        : '金額だけで記録します'
                }
              />
              <SummaryRow label="油種" value={FUEL_TYPE_LABELS[fuelType]} />
              <SummaryRow label="満タン" value={fullTank ? '満タンにした' : '満タンではない'} />
            </>
          )}
          {isOil && (
            <>
              <SummaryRow label="フィルター" value={filterChanged ? '交換した' : '交換していない'} />
              <SummaryRow label="次の交換" value="記録すると自動で計算します" />
            </>
          )}
          {payableOnAccount && <SummaryRow label="支払い" value={onAccount ? 'かけ（掛けカード）' : 'その場で払った'} />}
          <Button title="内容を変える" variant="plain" onPress={() => setShowDetails(true)} />
        </Card>
      )}
      <Button title={target ? '保存する' : '記録する'} disabled={!valid} loading={busy} onPress={save} />
    </View>
  );
}

/** 「自動で入れた内容」の1行（項目名と値） */
function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
      <AppText variant="caption">{label}</AppText>
      <AppText variant="body" style={{ flexShrink: 1, textAlign: 'right' }}>
        {value}
      </AppText>
    </View>
  );
}

/** このクルマのオイルの規格・粘度・量（車両情報と周期で入れたもの）。入れていなければ出さない */
function OilSpecNote({ vehicle }: { vehicle: VehicleBundle['vehicle'] }) {
  const capacity = vehicle.oil_capacity_l != null ? `${Number(vehicle.oil_capacity_l)}L` : null;
  const parts = [vehicle.oil_viscosity, vehicle.oil_spec, capacity].filter(Boolean);
  if (parts.length === 0) return null;
  return <AppText variant="caption">{`このクルマのオイル：${parts.join('・')}（車両情報と周期で入れた値）`}</AppText>;
}
