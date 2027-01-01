/**
 * リコール・改善対策を調べるページへの案内（開発構想 7章、docs/recall-design.md の段階 1）。
 * アプリからは何も送らない。車台番号は利用者がメーカーのサイトに自分で入れる。
 *
 * URL は 2027-01-01 に開いて確かめた（ホンダ・マツダ・スズキ・いすゞは、前の URL が 403・404 だったので、各社のトップページのリンク先に直した）。
 * スバルはこの開発環境からのアクセスを断られ（403）、確かめられていない。マツダは www2 のページで、中身は確かめていない。
 * URL が変わったら、ここを直す（社内資料/要確認一覧.md 143）。
 */

export type RecallLink = {
  /** 画面に出す名前 */
  label: string;
  url: string;
};

export type MakerRecallLink = RecallLink & {
  /** 車検証の「車名」や車両の名前に含まれていたら、このメーカーと見なす言い方 */
  aliases: readonly string[];
};

/** 国土交通省のリコール情報検索（車名・型式で調べる） */
export const MLIT_RECALL_SEARCH: RecallLink = {
  label: '国土交通省のリコール情報検索',
  url: 'https://www.mlit.go.jp/jidosha/carinf/rcl/recall_searchinfo.html',
};

/** メーカーごとのリコール等の対象車両の検索（車台番号で調べる）。並びは画面に出す順 */
export const MAKER_RECALL_LINKS: readonly MakerRecallLink[] = [
  { label: 'トヨタ', url: 'https://toyota.jp/recall/', aliases: ['トヨタ', 'TOYOTA'] },
  { label: 'レクサス', url: 'https://lexus.jp/recall/', aliases: ['レクサス', 'LEXUS'] },
  { label: '日産', url: 'https://www.nissan.co.jp/RECALL/search.html', aliases: ['日産', 'ニッサン', 'NISSAN'] },
  { label: 'ホンダ', url: 'https://www.honda.co.jp/recall/', aliases: ['ホンダ', '本田', 'HONDA'] },
  { label: 'マツダ', url: 'https://www2.mazda.co.jp/service/recall/', aliases: ['マツダ', 'MAZDA'] },
  { label: 'スバル', url: 'https://www.subaru.co.jp/recall/', aliases: ['スバル', 'SUBARU'] },
  { label: 'スズキ', url: 'https://www.suzuki.co.jp/recall/', aliases: ['スズキ', 'SUZUKI'] },
  { label: 'ダイハツ', url: 'https://www.daihatsu.co.jp/info/recall/', aliases: ['ダイハツ', 'DAIHATSU'] },
  { label: '三菱', url: 'https://www.mitsubishi-motors.co.jp/support/recall/', aliases: ['三菱', 'ミツビシ', 'MITSUBISHI'] },
  { label: 'いすゞ', url: 'https://www.isuzu.co.jp/recall/input', aliases: ['いすゞ', 'イスズ', 'ISUZU'] },
];

/** 全角英数を半角に、英字を大文字にそろえる */
function normalize(text: string): string {
  return text.replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).toUpperCase();
}

/**
 * 車検証の「車名」（無ければ車両の名前）からメーカーを推し量る。
 * 当てはまらない・名前が空なら null（推測で決めない）
 */
export function findMakerRecallLink(...names: (string | null | undefined)[]): MakerRecallLink | null {
  for (const name of names) {
    if (!name?.trim()) continue;
    const text = normalize(name);
    const hit = MAKER_RECALL_LINKS.find((m) => m.aliases.some((a) => text.includes(normalize(a))));
    if (hit) return hit;
  }
  return null;
}

/** 画面に出す順：当てはまったメーカーを先頭に、残りはいつもの順 */
export function orderedMakerRecallLinks(first: MakerRecallLink | null): MakerRecallLink[] {
  if (!first) return [...MAKER_RECALL_LINKS];
  return [first, ...MAKER_RECALL_LINKS.filter((m) => m !== first)];
}
