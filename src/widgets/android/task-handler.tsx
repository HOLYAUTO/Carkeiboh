/**
 * Android のウィジェットを描く（置いたとき・大きさを変えたとき・30分ごと・アプリが記録を変えたとき）。
 * アプリを開いていなくても、Android がこの関数を裏で呼ぶ。材料はアプリが端末に覚えておいたもの（src/lib/widget/sync.ts）。
 * iPhone と違い先の分をまとめて渡す仕組みが無いので、呼ばれた時刻でその場で作る（1時間ごとの切り替えは最大30分遅れる）。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { vehicleView, type WidgetVehicleSnapshot, type WidgetVehicleView } from '../../lib/widget/content';
import { STORAGE_KEYS } from '../../lib/storage-keys';
import { ANDROID_WIDGETS, IjilogAndroidWidget } from './IjilogAndroidWidget';

/** アプリで選んでいるクルマの、いまの表示（無ければ覚えている最初の1台） */
export async function currentWidgetView(now = new Date()): Promise<WidgetVehicleView | null> {
  try {
    const [raw, selected] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEYS.widgetSnapshots),
      AsyncStorage.getItem(STORAGE_KEYS.selectedVehicleId),
    ]);
    const snapshots = raw ? (JSON.parse(raw) as Record<string, WidgetVehicleSnapshot>) : {};
    const snapshot = (selected && snapshots[selected]) || Object.values(snapshots)[0];
    return snapshot ? vehicleView(snapshot, now) : null;
  } catch {
    return null;
  }
}

export function renderAndroidWidget(view: WidgetVehicleView | null, widgetName: string, width: number, height: number) {
  return <IjilogAndroidWidget view={view} content={ANDROID_WIDGETS[widgetName] ?? 'auto'} width={width} height={height} />;
}

export async function widgetTaskHandler({ widgetInfo, widgetAction, renderWidget }: WidgetTaskHandlerProps) {
  if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return;
  const view = await currentWidgetView();
  renderWidget(renderAndroidWidget(view, widgetInfo.widgetName, widgetInfo.width, widgetInfo.height));
}
