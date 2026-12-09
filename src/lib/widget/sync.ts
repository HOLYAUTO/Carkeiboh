/**
 * ウィジェットに表示を渡す。アプリを開いたとき・記録を変えたとき・アプリを閉じるときに作り直す。
 * - iPhone：この先7日ぶんの表示をまとめて渡す（expo-widgets）
 * - Android：材料を端末に覚えておき、ウィジェットに描き直しを頼む（react-native-android-widget。描くのは src/widgets/android/task-handler.tsx）
 * ウィジェットの部品はストアに出すビルドにしか入っていないので、無い環境（Expo Go・Web）では何もしない。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { useGlobalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useAuth } from '../auth';
import { selectVehicle, useSelectedVehicleId, useVehicleBundle, useVehicles } from '../data';
import { STORAGE_KEYS } from '../storage-keys';
import { buildWidgetTimeline, type WidgetVehicleSnapshot } from './content';
import { widgetSnapshot } from './snapshot';

type WidgetModule = typeof import('../../widgets/ijilog-widget');

let loaded: Promise<WidgetModule | null> | null = null;
function loadWidget(): Promise<WidgetModule | null> {
  if (Platform.OS !== 'ios') return Promise.resolve(null);
  loaded ??= import('../../widgets/ijilog-widget').catch(() => null);
  return loaded;
}

async function readSnapshots(): Promise<Record<string, WidgetVehicleSnapshot>> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.widgetSnapshots);
    return raw ? (JSON.parse(raw) as Record<string, WidgetVehicleSnapshot>) : {};
  } catch {
    return {};
  }
}

const WIDGETS_SUPPORTED = Platform.OS === 'ios' || Platform.OS === 'android';

/** Android：置いてあるウィジェットをすべて描き直す */
async function refreshAndroidWidgets() {
  if (Platform.OS !== 'android') return;
  try {
    const { requestWidgetUpdate } = await import('react-native-android-widget');
    const { ANDROID_WIDGETS } = await import('../../widgets/android/IjilogAndroidWidget');
    const { currentWidgetView, renderAndroidWidget } = await import('../../widgets/android/task-handler');
    const view = await currentWidgetView();
    for (const widgetName of Object.keys(ANDROID_WIDGETS)) {
      await requestWidgetUpdate({ widgetName, renderWidget: (info) => renderAndroidWidget(view, widgetName, info.width, info.height) });
    }
  } catch {
    // ウィジェットの部品が無い（Expo Go など）
  }
}

/** 覚えている材料から、ウィジェットの表示を作り直す */
async function publish(snapshots: Record<string, WidgetVehicleSnapshot>, order: string[], selectedId: string | null) {
  await refreshAndroidWidgets();
  const mod = await loadWidget();
  if (!mod) return;
  const list = order.map((id) => snapshots[id]).filter((s): s is WidgetVehicleSnapshot => !!s);
  mod.ijilogWidget.updateTimeline(buildWidgetTimeline(list, selectedId, new Date()));
}

/** ログアウトしたら、ウィジェットに前のアカウントの内容を残さない */
export async function clearWidget() {
  await AsyncStorage.removeItem(STORAGE_KEYS.widgetSnapshots).catch(() => {});
  await refreshAndroidWidgets();
  const mod = await loadWidget();
  mod?.ijilogWidget.updateSnapshot({ v: {}, d: null });
}

/** ログインしているあいだ、表示しているクルマの最新の内容をウィジェットに渡す */
export function useWidgetSync() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const vehicles = useVehicles();
  const { bundle } = useVehicleBundle();
  const latest = useRef<() => void>(() => {});

  useEffect(() => {
    if (!WIDGETS_SUPPORTED) return;
    if (!userId) {
      clearWidget().catch(() => {});
      return;
    }
    const list = vehicles.data;
    const data = bundle.data;
    if (!list || !data) return;
    const order = list.map((v) => v.id);
    const sync = async () => {
      const snapshots = await readSnapshots();
      // 手放した・共有をやめたクルマの材料は消す
      for (const id of Object.keys(snapshots)) if (!order.includes(id)) delete snapshots[id];
      snapshots[data.vehicle.id] = widgetSnapshot(data, userId);
      await AsyncStorage.setItem(STORAGE_KEYS.widgetSnapshots, JSON.stringify(snapshots)).catch(() => {});
      const mod = await loadWidget();
      // ウィジェットの「編集」で選べるクルマ（家族から共有されたクルマも含む）
      mod?.ijilogWidget.setConfigurationParameterEnum('vehicle', [
        { name: 'アプリで選んでいるクルマ', value: 'current' },
        ...list.map((v) => ({ name: v.name, value: v.id, ...(v.plate_number ? { subtitle: v.plate_number } : {}) })),
      ]);
      await publish(snapshots, order, data.vehicle.id);
    };
    latest.current = () => {
      sync().catch(() => {});
    };
    latest.current();
  }, [userId, vehicles.data, bundle.data]);

  // 閉じるときにも作り直す（時間がたって「今」の位置がずれないように）
  useEffect(() => {
    if (!WIDGETS_SUPPORTED) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') latest.current();
    });
    return () => sub.remove();
  }, []);
}

/**
 * ウィジェットのボタン（ijilog://records/new?kind=fuel&vehicle=…）から開いたとき、
 * そのクルマに切り替えてから記録の画面を出す（ウィジェットで選んだクルマとアプリのクルマが違うことがあるため）
 */
export function useVehicleFromLink() {
  const { vehicle } = useGlobalSearchParams<{ vehicle?: string }>();
  const qc = useQueryClient();
  const vehicles = useVehicles();
  const selected = useSelectedVehicleId();
  useEffect(() => {
    if (!vehicle || !vehicles.data || selected.data === vehicle) return;
    if (vehicles.data.some((v) => v.id === vehicle)) selectVehicle(qc, vehicle).catch(() => {});
  }, [vehicle, vehicles.data, selected.data, qc]);
}
