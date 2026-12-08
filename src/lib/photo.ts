/**
 * 写真を撮る・アルバムから選んで、縮めた JPEG の base64 にする（読み取り用。写真は保存しない）。
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';
import type { IsoDate } from '@domain/dates.ts';
import { exifTakenOn } from '@domain/photo-date.ts';
import { withCode } from './error-codes';

export interface PickedPhoto {
  uri: string;
  base64: string;
  /** 撮影日（EXIF）。古い写真・別の写真の照合に使い、サーバーには送らない。読めなければ null */
  takenOn: IsoDate | null;
}

/** source が camera なら1枚、library なら multiple のとき複数（最大 limit 枚） */
export async function pickPhotos(source: 'camera' | 'library', opts: { maxSide: number; multiple?: boolean; limit?: number; compress?: number }): Promise<PickedPhoto[]> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      if (!permission.canAskAgain)
        Alert.alert('カメラを使えません', withCode('設定でカメラの使用を許可してください。', 'IJ-PERM-001'), [
          { text: 'キャンセル', style: 'cancel' },
          { text: '設定を開く', onPress: () => Linking.openSettings() },
        ]);
      return [];
    }
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 1,
    // 撮影日だけを読む（位置情報などほかの EXIF は使わない。縮めた JPEG には EXIF を残さない）
    exif: true,
    ...(source === 'library' && opts.multiple ? { allowsMultipleSelection: true, selectionLimit: opts.limit ?? 10 } : {}),
  };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return [];
  const out: PickedPhoto[] = [];
  for (const asset of result.assets.slice(0, opts.limit ?? 10)) {
    const context = ImageManipulator.manipulate(asset.uri);
    if (Math.max(asset.width, asset.height) > opts.maxSide) {
      context.resize(asset.width >= asset.height ? { width: opts.maxSide } : { height: opts.maxSide });
    }
    const image = await context.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: opts.compress ?? 0.75, base64: true });
    if (saved.base64) out.push({ uri: saved.uri, base64: saved.base64, takenOn: exifTakenOn(asset.exif) });
  }
  return out;
}
