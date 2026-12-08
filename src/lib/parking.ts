/**
 * 駐車位置のメモ（開発構想 7章）。立体駐車場の階・柱の番号を、看板の写真から端末の中で読む。
 * React Native に依存しない（試験から読むため）。写真・位置はサーバーに送らない。
 */

export interface ParkingSign {
  /** 階（例：B2、3F、屋上） */
  floor: string | null;
  /** 柱・区画の番号（例：C-12、A3） */
  spot: string | null;
}

function toHalfWidth(s: string): string {
  return s.normalize('NFKC').replace(/[‐－―ー]/g, '-').trim();
}

const FLOOR_PATTERNS: { re: RegExp; to: (m: RegExpMatchArray) => string }[] = [
  { re: /(?:地下|B)\s*(\d{1,2})\s*(?:階|F)?/i, to: (m) => `B${Number(m[1])}` },
  { re: /^(\d{1,2})\s*(?:階|F)$/i, to: (m) => `${Number(m[1])}F` },
  { re: /(?:^|[^A-Z0-9])(\d{1,2})\s*(?:階|F)(?:$|[^A-Z0-9])/i, to: (m) => `${Number(m[1])}F` },
  { re: /屋上|RF|ROOF/i, to: () => '屋上' },
];

/** 柱・区画：英字＋数字（C-12・A3・12-C）か、「柱」「区画」「No.」の後の番号 */
const SPOT_PATTERNS: RegExp[] = [
  /(?:柱|区画|番号|NO\.?)\s*[:：]?\s*([A-Z]{0,2}-?\d{1,3}(?:-?[A-Z])?)/i,
  /^([A-Z]{1,2}\s*-?\s*\d{1,3})$/i,
  /^(\d{1,3}\s*-\s*[A-Z]{1,2})$/i,
];

/** 看板から読み取った行から、階と柱・区画を探す。見つからなければ null（推測しない） */
export function parseParkingSign(rawLines: string[]): ParkingSign {
  let floor: string | null = null;
  let spot: string | null = null;
  for (const raw of rawLines) {
    const line = toHalfWidth(raw);
    if (!floor) {
      for (const p of FLOOR_PATTERNS) {
        const m = line.match(p.re);
        if (m) {
          floor = p.to(m);
          break;
        }
      }
    }
    if (!spot) {
      for (const re of SPOT_PATTERNS) {
        const m = line.match(re);
        // 「B2」「3F」は階なので柱にしない
        if (m && !/^(B\d{1,2}|\d{1,2}F)$/i.test(m[1].replace(/\s|-/g, ''))) {
          spot = m[1].replace(/\s/g, '').toUpperCase();
          break;
        }
      }
    }
  }
  return { floor, spot };
}

export interface ParkingMemo {
  latitude: number | null;
  longitude: number | null;
  /** 位置の誤差（m） */
  accuracyM: number | null;
  savedAt: string;
  floor: string | null;
  spot: string | null;
  note: string | null;
}
