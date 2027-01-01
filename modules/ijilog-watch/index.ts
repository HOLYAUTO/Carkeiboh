import { requireOptionalNativeModule, type EventSubscription } from 'expo';

/**
 * Apple Watch のイジログとのやりとり（iOS のストア用ビルドだけ。Expo Go・Android・Web では使えない）。
 * Apple Watch で入れた記録は、この iPhone が受け取って端末に覚えておき、保存し終えたら finish で消す
 */
interface IjilogWatchNative {
  isSupported(): boolean;
  setContext(json: string): void;
  getInbox(): Record<string, unknown>[];
  finish(ids: string[]): void;
  addListener(event: 'onInbox', listener: () => void): EventSubscription;
}

const native = requireOptionalNativeModule<IjilogWatchNative>('IjilogWatch');

export const isWatchAvailable = native != null && native.isSupported();

/** Apple Watch に渡す内容（クルマの一覧など）。Apple Watch が起きていなくても、次に開いたときに届く */
export function setWatchContext(json: string): void {
  if (isWatchAvailable) native!.setContext(json);
}

/** 受け取ってまだ保存していない記録（古い順） */
export function getWatchInbox(): Record<string, unknown>[] {
  return isWatchAvailable ? native!.getInbox() : [];
}

/** 保存し終えた（または保存しないと決めた）記録を消し、Apple Watch に伝える */
export function finishWatchRecords(ids: string[]): void {
  if (isWatchAvailable && ids.length > 0) native!.finish(ids);
}

/** Apple Watch から記録が届いたとき */
export function addWatchInboxListener(listener: () => void): { remove(): void } {
  if (!isWatchAvailable) return { remove() {} };
  return native!.addListener('onInbox', listener);
}
