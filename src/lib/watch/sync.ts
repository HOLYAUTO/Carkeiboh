/**
 * Apple Watch とのやりとり（iPhone のストア用ビルドだけ。中身の形は ./records.ts）。
 * - Apple Watch で入れた記録：iPhone が受け取って端末に覚えておき（modules/ijilog-watch）、ここでふつうの記録と同じ関数で保存する。
 *   ログインしていない・通信できないあいだは覚えたままにして、次にアプリを開いたときに保存し直す
 * - クルマの一覧とメーターの見込みを、Apple Watch に渡す（ログアウトしたら消す）
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { addWatchInboxListener, finishWatchRecords, getWatchInbox, isWatchAvailable, setWatchContext } from '../../../modules/ijilog-watch';
import { useAuth } from '../auth';
import {
  fetchVehicleRecords,
  saveExpense,
  saveOdoReading,
  saveOilChange,
  toVehicleBundle,
  useSelectedVehicleId,
  useVehicleBundle,
  useVehicles,
  type VehicleRow,
} from '../data';
import { codeOf, withCode, type ErrorCode } from '../error-codes';
import { STORAGE_KEYS } from '../storage-keys';
import {
  buildWatchContext,
  parseWatchRecord,
  SIGNED_OUT_CONTEXT,
  toWatchSave,
  watchMeter,
  watchRecordRef,
  watchRecordWarnings,
  type WatchSave,
  type WatchVehicle,
} from './records';

type Meters = Record<string, WatchVehicle['meter']>;

async function readMeters(): Promise<Meters> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.watchMeters);
    return raw ? (JSON.parse(raw) as Meters) : {};
  } catch {
    return {};
  }
}

async function runSave(save: WatchSave): Promise<string> {
  switch (save.type) {
    case 'oil':
      return (await saveOilChange(save.input)).id;
    case 'odometer':
      return (await saveOdoReading(save.input)).id;
    case 'expense':
      return (await saveExpense(save.input)).id;
  }
}

/** iPhone に知らせる（Apple Watch では聞き返せないため）。押すと、その記録を開く */
async function notify(title: string, body: string, ref?: string) {
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data: ref ? { kind: 'watch_record', ref } : { kind: 'watch_record' } },
    trigger: null,
  }).catch(() => {});
}

function notifyProblem(code: ErrorCode, message: string) {
  return notify('Apple Watch の記録', withCode(message, code));
}

/** 保存し直しても通らない失敗（値の誤り・権限）。覚えている記録から外す */
const PERMANENT: readonly ErrorCode[] = ['IJ-DB-001', 'IJ-DB-003'];

/** ログインしているあいだ、Apple Watch の記録を保存し、クルマの一覧を Apple Watch に渡す */
export function useWatchSync() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const vehicles = useVehicles();
  const selected = useSelectedVehicleId();
  const { bundle } = useVehicleBundle();
  const qc = useQueryClient();

  // Apple Watch に渡す内容
  useEffect(() => {
    if (!isWatchAvailable) return;
    if (!userId) {
      setWatchContext(JSON.stringify(SIGNED_OUT_CONTEXT));
      AsyncStorage.removeItem(STORAGE_KEYS.watchMeters).catch(() => {});
      return;
    }
    const all = vehicles.data;
    if (!all) return;
    (async () => {
      const meters = await readMeters();
      // 手放した・共有をやめたクルマの見込みは消す
      for (const id of Object.keys(meters)) if (!all.some((v) => v.id === id)) delete meters[id];
      if (bundle.data) meters[bundle.data.vehicle.id] = watchMeter(bundle.data);
      await AsyncStorage.setItem(STORAGE_KEYS.watchMeters, JSON.stringify(meters)).catch(() => {});
      setWatchContext(JSON.stringify(buildWatchContext(all, meters, bundle.data?.vehicle.id ?? selected.data ?? null)));
    })().catch(() => {});
  }, [userId, vehicles.data, bundle.data, selected.data]);

  // Apple Watch で入れた記録を保存する
  const running = useRef(false);
  const again = useRef(false);
  const reported = useRef(new Set<string>());
  useEffect(() => {
    const list: VehicleRow[] | undefined = vehicles.data;
    if (!isWatchAvailable || !userId || !list) return;

    const processInbox = async () => {
      if (running.current) {
        again.current = true;
        return;
      }
      running.current = true;
      try {
        do {
          again.current = false;
          const done: string[] = [];
          let saved = false;
          for (const item of getWatchInbox()) {
            const record = parseWatchRecord(item);
            if (!record) {
              if (typeof item.id === 'string') done.push(item.id);
              await notifyProblem('IJ-WATCH-001', 'Apple Watch から届いた記録の内容を読めなかったため、保存しませんでした。iPhone で記録し直してください。');
              continue;
            }
            const vehicle = list.find((v) => v.id === record.vehicleId);
            if (!vehicle) {
              done.push(record.id);
              await notifyProblem('IJ-WATCH-002', 'Apple Watch で選んだクルマが見つからなかったため、記録を保存しませんでした。iPhone で記録し直してください。');
              continue;
            }
            try {
              const target = toVehicleBundle(vehicle, await fetchVehicleRecords(vehicle.id));
              const warnings = watchRecordWarnings(record, target);
              const save = toWatchSave(record, target);
              const id = await runSave(save);
              done.push(record.id);
              saved = true;
              if (warnings.length > 0) {
                await notify('Apple Watch の記録を確かめてください', `${vehicle.name}：${warnings.join(' ')}`, watchRecordRef(save, id));
              }
            } catch (e) {
              // 通信できない・ログインが切れたときは覚えたままにして、あとで保存し直す
              const code = codeOf(e, 'IJ-WATCH-003');
              if (code === 'IJ-NET-001' || code === 'IJ-AUTH-001') continue;
              if (PERMANENT.includes(code)) done.push(record.id);
              if (!reported.current.has(record.id)) {
                reported.current.add(record.id);
                await notifyProblem(
                  code,
                  PERMANENT.includes(code)
                    ? 'Apple Watch の記録を保存できませんでした。iPhone で記録し直してください。'
                    : 'Apple Watch の記録を保存できませんでした。アプリを開くと、もう一度保存します。',
                );
              }
            }
          }
          finishWatchRecords(done);
          if (saved) await qc.invalidateQueries();
        } while (again.current);
      } finally {
        running.current = false;
      }
    };

    processInbox().catch(() => {});
    const inbox = addWatchInboxListener(() => {
      processInbox().catch(() => {});
    });
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') processInbox().catch(() => {});
    });
    return () => {
      inbox.remove();
      app.remove();
    };
  }, [userId, vehicles.data, qc]);
}
