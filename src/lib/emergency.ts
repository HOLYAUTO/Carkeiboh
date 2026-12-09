/**
 * 緊急時の連絡先の電話番号の扱い（開発構想 7章）。React Native に依存しない（試験から読むため）。
 * 医療情報はアプリでは扱わない（端末標準のメディカル ID などに任せる）。
 */

/** DB の check と同じ形（数字・+・#・*・ハイフン・括弧・空白。数字を1つ以上） */
export function isValidPhone(phone: string): boolean {
  const p = phone.trim();
  return /^[0-9+#*() -]{3,24}$/.test(p) && /[0-9]/.test(p);
}

/** 全角の数字・記号を半角にそろえる */
export function normalizePhone(phone: string): string {
  return phone
    .replace(/[０-９＋＃＊（）]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[ー－―‐]/g, '-')
    .replace(/　/g, ' ')
    .trim();
}

/** 電話をかける URL。# は URL では %23 にする（#8139 のような短縮番号のため） */
export function dialUrl(phone: string): string {
  return `tel:${phone.replace(/[^0-9+#*]/g, '').replace(/#/g, '%23')}`;
}
