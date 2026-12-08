/**
 * 写真の撮影日（EXIF）と記録の照合（開発構想 6章「別車両の ODO・古い写真・重複への対策」）。
 *
 * 写真の撮影日は端末の中で読み、サーバーには送らない。撮影日が無い写真（スクリーンショット・送られてきた写真など）は照合しない。
 * 画像だけで同じ車両だとは保証しない。走行距離は、撮影日の値として過去の記録との照合（odo.ts の checkOdoEntry）にかける。
 */
import { diffDays, formatMonthDay, isIsoDate, type IsoDate } from './dates.ts';

/**
 * メーターの写真が何日より前に撮られていたら「古い写真」と知らせるか。
 * 仮の値（社内資料/要確認一覧.md 113）
 */
export const OLD_PHOTO_DAYS = 7;

const EXIF_DATE = /^(\d{4}):(\d{2}):(\d{2})/;

/**
 * EXIF から撮影日を読む。DateTimeOriginal（撮影）→ DateTimeDigitized → DateTime（更新）の順に見る。
 * iOS は `{Exif}`・`{TIFF}` の中に、Android は最上位に入っている。時刻は端末の現地時刻なので、日付だけ使う
 */
export function exifTakenOn(exif: Record<string, unknown> | null | undefined): IsoDate | null {
  if (!exif) return null;
  const groups = [exif, exif['{Exif}'], exif['{TIFF}']].filter((g): g is Record<string, unknown> => !!g && typeof g === 'object');
  for (const key of ['DateTimeOriginal', 'DateTimeDigitized', 'DateTime']) {
    for (const g of groups) {
      const v = g[key];
      const m = typeof v === 'string' ? v.match(EXIF_DATE) : null;
      if (m) {
        const date = `${m[1]}-${m[2]}-${m[3]}`;
        if (isIsoDate(date)) return date;
      }
    }
  }
  return null;
}

export type PhotoDateWarningCode =
  /** 撮影日が、レシートの日付より前（別の写真かもしれない） */
  | 'taken_before_record'
  /** メーターの写真が古い */
  | 'old_meter_photo'
  /** メーターの写真の撮影日と、記録の日付が違う（走行距離は撮影日の値） */
  | 'meter_date_differs';

export interface PhotoDateWarning {
  code: PhotoDateWarningCode;
  message: string;
}

/**
 * 撮影日と、読み取った記録（日付・走行距離）を照合する。
 * recordDate：読み取った（または入力した）記録の日付。hasOdo：写真から走行距離を読んだか
 */
export function checkPhotoDate(input: { takenOn: IsoDate | null; recordDate: IsoDate | null; hasOdo: boolean; today: IsoDate }): PhotoDateWarning[] {
  const { takenOn, recordDate, hasOdo, today } = input;
  // 撮影日が無い・未来（端末の時計の誤り）なら照合しない
  if (!takenOn || diffDays(today, takenOn) > 1) return [];
  const warnings: PhotoDateWarning[] = [];
  if (recordDate && takenOn < recordDate && !hasOdo) {
    warnings.push({
      code: 'taken_before_record',
      message: `この写真は${formatMonthDay(takenOn)}に撮られていて、読み取った日付（${formatMonthDay(recordDate)}）より前です。別の写真ではないか確かめてください。`,
    });
  }
  if (hasOdo) {
    if (diffDays(takenOn, today) > OLD_PHOTO_DAYS) {
      warnings.push({
        code: 'old_meter_photo',
        message: `メーターの写真は${formatMonthDay(takenOn)}に撮られたものです。走行距離はその日の値として扱います。日付を確かめ、別のクルマの写真でないかも確かめてください。`,
      });
    } else if (recordDate && Math.abs(diffDays(takenOn, recordDate)) > 1) {
      warnings.push({
        code: 'meter_date_differs',
        message: `走行距離は写真を撮った日（${formatMonthDay(takenOn)}）の値です。記録の日付（${formatMonthDay(recordDate)}）と違います。`,
      });
    }
  }
  return warnings;
}
