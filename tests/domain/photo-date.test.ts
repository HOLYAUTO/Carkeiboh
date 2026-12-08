import { describe, expect, it } from 'vitest';
import { checkPhotoDate, exifTakenOn } from '../../supabase/functions/_shared/domain/photo-date.ts';

describe('EXIF の撮影日', () => {
  it('Android（最上位）と iOS（{Exif}）の DateTimeOriginal を読む', () => {
    expect(exifTakenOn({ DateTimeOriginal: '2026:11:03 10:22:11' })).toBe('2026-11-03');
    expect(exifTakenOn({ '{Exif}': { DateTimeOriginal: '2026:11:04 08:00:00' } })).toBe('2026-11-04');
  });
  it('撮影日が無ければ DateTimeDigitized、DateTime の順に見る', () => {
    expect(exifTakenOn({ '{TIFF}': { DateTime: '2026:10:01 00:00:00' } })).toBe('2026-10-01');
  });
  it('読めない・無いときは null', () => {
    expect(exifTakenOn(null)).toBeNull();
    expect(exifTakenOn({ DateTimeOriginal: '0000:00:00 00:00:00' })).toBeNull();
    expect(exifTakenOn({})).toBeNull();
  });
});

describe('撮影日と記録の照合', () => {
  const today = '2026-12-08';
  it('撮影日が無ければ照合しない', () => {
    expect(checkPhotoDate({ takenOn: null, recordDate: '2026-12-01', hasOdo: true, today })).toEqual([]);
  });
  it('レシートの日付より前に撮られた写真は知らせる', () => {
    const w = checkPhotoDate({ takenOn: '2026-11-01', recordDate: '2026-11-05', hasOdo: false, today });
    expect(w.map((x) => x.code)).toEqual(['taken_before_record']);
  });
  it('ためておいたレシートを後から撮るのは普通なので、知らせない', () => {
    expect(checkPhotoDate({ takenOn: '2026-12-08', recordDate: '2026-10-01', hasOdo: false, today })).toEqual([]);
  });
  it('8日以上前のメーターの写真は古い写真として知らせる', () => {
    expect(checkPhotoDate({ takenOn: '2026-11-30', recordDate: null, hasOdo: true, today }).map((x) => x.code)).toEqual(['old_meter_photo']);
    expect(checkPhotoDate({ takenOn: '2026-12-01', recordDate: '2026-12-01', hasOdo: true, today })).toEqual([]);
  });
  it('メーターの写真の撮影日と記録の日付が2日以上違えば知らせる', () => {
    expect(checkPhotoDate({ takenOn: '2026-12-06', recordDate: '2026-12-03', hasOdo: true, today }).map((x) => x.code)).toEqual(['meter_date_differs']);
  });
  it('撮影日が未来（端末の時計の誤り）なら照合しない', () => {
    expect(checkPhotoDate({ takenOn: '2027-01-01', recordDate: '2026-12-08', hasOdo: true, today })).toEqual([]);
  });
});
