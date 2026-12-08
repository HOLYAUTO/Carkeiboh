/**
 * 車検証の写真を撮る・選んで、読み取る（read-vehicle-certificate）。写真は読み取りだけに使い、保存しない。
 * 「設定 → 車検証」と、車両の登録（初回設定・車両の追加）の両方から使う。
 */
import { Alert } from 'react-native';
import type { CertificateDraft } from '@shared/certificate-draft.ts';
import { pickPhotos } from './photo';
import { invokeFunction } from './supabase';

/** 車検証の写真は細かい字が多いので、レシートより大きめにして送る */
const PHOTO_MAX_SIDE = 2000;

/** 撮る・選ぶ。やめたら null。読み取りに失敗したら例外（呼び出し元で alertError） */
export async function readCertificatePhoto(source: 'camera' | 'library', onStart?: () => void): Promise<CertificateDraft | null> {
  const [photo] = await pickPhotos(source, { maxSide: PHOTO_MAX_SIDE, compress: 0.8 });
  if (!photo) return null;
  onStart?.();
  return invokeFunction<CertificateDraft>('read-vehicle-certificate', { image: photo.base64 });
}

/** 撮るか選ぶかを聞く */
export function chooseCertificatePhotoSource(onChoose: (source: 'camera' | 'library') => void) {
  Alert.alert('車検証を写真で読み取る', '車検証（電子車検証は「自動車検査証記録事項」）の全体が写るように撮ってください。写真は読み取りだけに使い、保存しません。', [
    { text: 'キャンセル', style: 'cancel' },
    { text: 'アルバムから選ぶ', onPress: () => onChoose('library') },
    { text: '撮影する', onPress: () => onChoose('camera') },
  ]);
}
