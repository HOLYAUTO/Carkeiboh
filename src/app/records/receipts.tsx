import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { EXPENSE_CATEGORY_LABELS, type ExpenseCategory } from '@domain/costs.ts';
import { FUEL_TYPE_LABELS } from '@domain/fuel.ts';
import type { RecordDraft } from '@shared/record-draft.ts';
import { AppText, Badge, Button, Card, Disclosure, Divider, Notice, Num, QueryFallback, Screen } from '../../components/ui';
import { PAID_NOW, saveExpense, useInvalidate, useVehicleBundle, vehicleUnit, type VehicleBundle } from '../../lib/data';
import { fullDate, yen } from '../../lib/format';
import { pickPhotos } from '../../lib/photo';
import { batchCautions, batchStatus, isDuplicate, receiptEntries, type BatchStatus } from '../../lib/receipt-batch';
import { invokeFunction } from '../../lib/supabase';
import { radius, spacing, useColors } from '../../theme';
import { describeError } from '../../lib/error-codes';

const PHOTO_MAX_SIDE = 1600;
const MAX_PHOTOS = 10;

interface Item {
  key: string;
  /** 写真（記録の入力画面で読み取った内容を受け取ったときは無い） */
  uri?: string;
  draft: RecordDraft | null;
  /** 1枚のレシートを項目ごとに分けたときの、何件中の何件目か */
  split?: { index: number; count: number };
  status: BatchStatus;
  duplicate: boolean;
  /** 確かめてほしいこと（撮影日の照合・車に関係しない品目を除いた）。あれば最初は選ばない */
  cautions: string[];
  selected: boolean;
  /** 開いて入力・登録した */
  done: boolean;
}

/**
 * ためておいたレシートをまとめて取り込む。アルバムから何枚か選ぶと1枚ずつ読み取り、
 * そのまま登録できるものは一覧で確かめて一度に登録する。足りないものは1枚ずつ開いて入力する
 */
export default function ReceiptsScreen() {
  const { bundle } = useVehicleBundle();
  if (!bundle.isSuccess) return <QueryFallback queries={[bundle]} />;
  return <Receipts bundle={bundle.data} />;
}

function parseDraft(json: string | undefined): RecordDraft | null {
  if (!json) return null;
  try {
    const d = JSON.parse(json) as RecordDraft;
    return d && typeof d === 'object' ? d : null;
  } catch {
    return null;
  }
}

function Receipts({ bundle }: { bundle: VehicleBundle }) {
  const colors = useColors();
  const invalidate = useInvalidate();
  const [items, setItems] = useState<Item[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const unit = vehicleUnit(bundle.vehicle);
  // ホーム画面のアイコンの長押し（レシートを撮る）から開いたときは、すぐカメラを開く
  // draft：記録の入力画面で読み取ったレシートに項目の違う品目があり、「項目ごとに分けて登録する」から開いたとき（JSON）
  // album：「記録する」タブの「アルバムから選ぶ」から開いたときは、すぐアルバムを開く
  const { camera, album, draft: draftParam } = useLocalSearchParams<{ camera?: string; album?: string; draft?: string }>();
  const openedCamera = useRef(false);

  /** 読み取った1枚を一覧の件にする。項目の違う品目があれば、項目ごとに分けた何件かになる */
  const toItems = (draft: RecordDraft | null, uri: string | undefined, keyBase: string): Item[] => {
    if (!draft) return [{ key: keyBase, uri, draft: null, status: 'unreadable', duplicate: false, cautions: [], selected: false, done: false }];
    // 確かめてほしいこと（撮影日・除いた品目・割合で分けた見込み）はレシート1枚のことなので、分けた件のどれにも出す
    const cautions = batchCautions(draft, bundle.today);
    return receiptEntries(draft).map(({ draft: d, split }, j) => {
      const status = batchStatus(d);
      const duplicate = status === 'ready' && isDuplicate(d, bundle.expenses);
      return {
        key: `${keyBase}-${j}`,
        uri,
        draft: d,
        split,
        status,
        duplicate,
        cautions,
        selected: status === 'ready' && !duplicate && cautions.length === 0,
        done: false,
      };
    });
  };

  const read = async (source: 'camera' | 'library') => {
    const photos = await pickPhotos(source, { maxSide: PHOTO_MAX_SIDE, multiple: true, limit: MAX_PHOTOS });
    if (photos.length === 0) return;
    const added: Item[] = [];
    for (const [i, photo] of photos.entries()) {
      setProgress(`${i + 1} / ${photos.length} 枚目を読み取っています…`);
      let draft: RecordDraft | null = null;
      try {
        const { odoKm, ...d } = await invokeFunction<RecordDraft & { odoKm?: number }>('read-record-photo', { image: photo.base64, unit });
        draft = { ...d, odo: d.odo ?? odoKm, ...(photo.takenOn ? { photoTakenOn: photo.takenOn } : {}) };
      } catch {
        draft = null;
      }
      added.push(...toItems(draft, photo.uri, `${Date.now()}-${i}`));
    }
    setProgress(null);
    setItems((prev) => [...prev, ...added]);
  };

  const addedParam = useRef(false);
  useEffect(() => {
    const draft = parseDraft(draftParam);
    if (draft && !addedParam.current) {
      addedParam.current = true;
      setItems((prev) => [...prev, ...toItems(draft, undefined, `param-${Date.now()}`)]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftParam]);

  useEffect(() => {
    if ((camera === '1' || album === '1') && !openedCamera.current) {
      openedCamera.current = true;
      read(camera === '1' ? 'camera' : 'library');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, album]);

  const toggle = (key: string) => setItems((prev) => prev.map((it) => (it.key === key && it.status === 'ready' && !it.done ? { ...it, selected: !it.selected } : it)));
  const selected = items.filter((it) => it.selected && !it.done);

  const openOne = (it: Item) => {
    const kind = it.draft?.category && it.draft.category !== 'odometer' ? it.draft.category : (it.draft?.category ?? 'other');
    setItems((prev) => prev.map((x) => (x.key === it.key ? { ...x, done: true, selected: false } : x)));
    router.push({ pathname: '/records/new', params: { kind, draft: JSON.stringify(it.draft ?? {}) } });
  };

  const save = async () => {
    setBusy(true);
    let saved = 0;
    try {
      for (const it of selected) {
        const d = it.draft!;
        const category = d.category as Exclude<ExpenseCategory, 'oil_change'>;
        await saveExpense({
          vehicleId: bundle.vehicle.id,
          category,
          date: d.date!,
          amountYen: d.amountYen!,
          odoKm: null,
          note: d.note?.slice(0, 200) ?? null,
          work: category === 'maintenance' || category === 'repair' ? { kind: d.workKind ?? null, parts: d.parts?.slice(0, 200) ?? null } : null,
          fuel:
            category === 'fuel'
              ? {
                  liters: d.fuelLiters ?? null,
                  unitPrice: d.fuelUnitPrice ?? null,
                  priceBasis: d.fuelUnitPrice != null ? 'tax_included' : null,
                  fuelType: d.fuelType ?? null,
                  // 走行距離が無いので燃費には使わない
                  fullTank: false,
                }
              : null,
          payment: PAID_NOW,
        });
        saved += 1;
        setItems((prev) => prev.map((x) => (x.key === it.key ? { ...x, done: true, selected: false } : x)));
      }
      await invalidate();
      Alert.alert('登録しました', `${saved}件を登録しました。`);
    } catch (e) {
      await invalidate();
      Alert.alert('途中で保存できませんでした', `${saved}件は登録しました。${describeError(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
            <Button title="レシートを撮る" variant={items.length > 0 ? 'secondary' : 'primary'} loading={!!progress} onPress={() => read('camera')} />
      <Button title={items.length > 0 ? 'さらにアルバムから選ぶ' : 'アルバムから選ぶ（何枚でも）'} variant="secondary" disabled={!!progress} onPress={() => read('library')} />
      {progress && <AppText variant="caption">{progress}</AppText>}
      {items.length > 0 && <Notice title="読み取った内容を確認してください">写真と見比べてから登録してください。</Notice>}
      {items.length > 0 && (
        <Card>
          {items.map((it, i) => {
            const d = it.draft;
            const detail = d
              ? [
                  d.date ? fullDate(d.date) : '日付なし',
                  d.category && d.category !== 'odometer' ? EXPENSE_CATEGORY_LABELS[d.category] : d.category === 'odometer' ? '走行距離' : '項目なし',
                  d.fuelLiters != null ? `${d.fuelLiters}L` : null,
                  d.fuelType ? FUEL_TYPE_LABELS[d.fuelType] : null,
                  d.note ?? null,
                ]
                  .filter(Boolean)
                  .join('・')
              : '読み取れませんでした';
            return (
              <View key={it.key}>
                {i > 0 && <Divider />}
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: it.selected, disabled: it.status !== 'ready' || it.done }}
                  onPress={() => toggle(it.key)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}
                >
                  {it.status === 'ready' && !it.done ? (
                    <Ionicons name={it.selected ? 'checkbox' : 'square-outline'} size={22} color={it.selected ? colors.accent : colors.textSecondary} />
                  ) : (
                    <View style={{ width: 22 }} />
                  )}
                  {it.uri ? (
                    <Image source={{ uri: it.uri }} style={{ width: 44, height: 44, borderRadius: radius.control }} contentFit="cover" />
                  ) : (
                    <View style={{ width: 44, height: 44, borderRadius: radius.control, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="receipt-outline" size={22} color={colors.accentText} />
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="caption">{detail}</AppText>
                    {it.split && <Badge label={`分けた ${it.split.index}/${it.split.count}`} tone="neutral" />}
                    {d?.parts && <AppText variant="caption">{d.parts}</AppText>}
                    {it.done && <Badge label="登録済み" tone="accent" />}
                    {!it.done && it.duplicate && <Badge label="登録済みと思われます" tone="neutral" />}
                    {!it.done && it.cautions.map((c) => <AppText key={c} variant="caption">{c}</AppText>)}
                    {!it.done && it.status === 'needs_input' && <Button title="開いて入力" variant="plain" onPress={() => openOne(it)} />}
                  </View>
                  <Num>{d?.amountYen != null ? yen(d.amountYen) : '—'}</Num>
                </Pressable>
              </View>
            );
          })}
        </Card>
      )}
      {selected.length > 0 && <Button title={`${selected.length}件を登録する`} loading={busy} onPress={save} />}
      {/* 写真を保存しないことは、個人情報に関わるので開いたまま出す */}
      <AppText variant="caption">写真は読み取りだけに使い、保存しません</AppText>
      <Card style={{ paddingVertical: 4 }}>
        <Disclosure title="くわしく">
          <AppText variant="caption">
            {`アルバムからは一度に${MAX_PHOTOS}枚まで。違う項目が混ざったレシートは、項目ごとに分けて並べます。オイル交換・走行距離のレシートは、走行距離を入れるため1枚ずつ開いて入力します。`}
          </AppText>
        </Disclosure>
      </Card>
    </Screen>
  );
}
