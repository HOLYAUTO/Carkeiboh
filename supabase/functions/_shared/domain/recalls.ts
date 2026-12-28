/**
 * リコール情報（開発構想 7章、docs/recall-design.md の段階 2）。
 * 国土交通省の「リコール・改善対策の届出」の一覧（HTML）・報道発表（HTML）・届出一覧表（PDF の文字）を読み取り、
 * 登録したクルマの車検証（型式・車台番号）と照らし合わせる。
 * アプリ（@domain/recalls.ts）と Edge Functions（recall-import・notify-dispatch）の両方で使う。外部のパッケージに依存しない。
 *
 * 照らし合わせは断定しない。車台番号の範囲に入っていても、対象外の車両が含まれていることがある（届出一覧表の注意事項）。
 * 最後はメーカーのサイトで車台番号を入れて確かめてもらう。
 */
import { addDays, type IsoDate } from './dates.ts';

export type RecallKind = 'recall' | 'improvement';

export const MLIT_ORIGIN = 'https://www.mlit.go.jp';
/** 出典の書き方（公共データ利用規約に合わせ、加工したことを書く） */
export const RECALL_SOURCE_NOTE = '出典：国土交通省「リコール・改善対策の届出」（イジログで加工して作成）';

/**
 * 【要確認】届出日からこの日数のうちのリコールだけを通知する（仮の値。社内資料/要確認一覧.md 143）。
 * 取り込みを始めた時点で、何年も前の（修理済みかもしれない）届け出をまとめて通知しないため。画面には古いものも出す
 */
export const RECALL_NOTIFY_RECENT_DAYS = 60;

/** 全角の英数字・記号を半角に、英字を大文字にそろえる */
export function toAscii(text: string): string {
  return text
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/(?<=[0-9A-Za-z])[－−‐―](?=[0-9A-Za-z])/g, '-')
    .replace(/[〜~]/g, '～');
}

/** 型式を比べられる形にする（例：「ｄｂａ－ｎｈｐ１０」→「DBA-NHP10」）。空なら null */
export function normalizeModelCode(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = toAscii(value).replace(/\s+/g, '').toUpperCase();
  return v.length > 0 ? v : null;
}

/** 車台番号を「車台の記号」と「番号」に分ける（例：NHP10-1234567）。形が違えば null */
export function splitChassisNumber(value: string | null | undefined): { frame: string; number: number } | null {
  if (!value) return null;
  const m = /^([A-Z0-9]+)-0*(\d+)$/.exec(toAscii(value).replace(/\s+/g, '').toUpperCase());
  if (!m) return null;
  return { frame: m[1], number: Number(m[2]) };
}

// ---- 一覧（HTML） ----

export interface RecallListEntry {
  id: string;
  kind: RecallKind;
  url: string;
}

/**
 * 年ごとの届出の一覧（https://www.mlit.go.jp/jidosha/recall.html など）から、報道発表へのリンクを集める。
 * 表の各行は「日・リコールの届出・日・改善対策の届出」の4つの欄で、2つめがリコール、4つめが改善対策
 */
export function parseRecallListPage(html: string): RecallListEntry[] {
  const result: RecallListEntry[] = [];
  const seen = new Set<string>();
  for (const row of html.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = row.match(/<td[\s\S]*?<\/td>/gi) ?? [];
    cells.forEach((cell, i) => {
      const kind: RecallKind | null = i === 1 ? 'recall' : i === 3 ? 'improvement' : null;
      if (!kind) return;
      for (const m of cell.matchAll(/href="([^"]*\/report\/press\/(jidosha[0-9a-z_]+)\.html)"/gi)) {
        const id = m[2].toLowerCase();
        if (seen.has(id)) continue;
        seen.add(id);
        result.push({ id, kind, url: m[1].startsWith('http') ? m[1] : `${MLIT_ORIGIN}${m[1]}` });
      }
    });
  }
  return result;
}

// ---- 報道発表（HTML） ----

/** 「令和8年12月10日」「令和８年１２月１０日」「平成31年1月7日」を IsoDate にする */
export function parseJapaneseDate(text: string): IsoDate | null {
  const m = /(令和|平成)\s*(元|\d+)\s*年\s*(\d+)\s*月\s*(\d+)\s*日/.exec(toAscii(text));
  if (!m) return null;
  const n = m[2] === '元' ? 1 : Number(m[2]);
  const year = (m[1] === '令和' ? 2018 : 1988) + n;
  const month = Number(m[3]);
  const day = Number(m[4]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function stripTags(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    // &amp; は最後に戻す（先に戻すと「&amp;lt;」が「<」になってしまう）
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface RecallPressPage {
  title: string | null;
  notifiedOn: IsoDate | null;
  /** 届出一覧表の PDF。見つからなければ null */
  pdfUrl: string | null;
}

/** 報道発表のページから、題・日付・届出一覧表の PDF を取り出す */
export function parseRecallPressPage(html: string): RecallPressPage {
  const titleTag = /<title>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleTag ? stripTags(titleTag[1]).replace(/^報道発表資料：/, '').replace(/\s*-\s*国土交通省$/, '') || null : null;
  const body = stripTags(html);
  const notifiedOn = parseJapaneseDate(body);
  const pdfs = [...html.matchAll(/href="([^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: m[1], text: stripTags(m[2]) }));
  // 少数台数のまとめ（月ごと）は、PDF の名前に「一覧」が無い（「少数台数リコール届出（令和８年１１月分）」）
  const list = pdfs.find((p) => p.text.includes('一覧')) ?? (isSmallVolumeTitle(title) ? (pdfs.find((p) => p.text.includes('少数台数')) ?? pdfs[0] ?? null) : null);
  const href = list?.href ?? null;
  return {
    title: title ? title.slice(0, 200) : null,
    notifiedOn,
    pdfUrl: href ? (href.startsWith('http') ? href : `${MLIT_ORIGIN}${href.startsWith('/') ? '' : '/'}${href}`) : null,
  };
}

// ---- 届出一覧表（PDF の文字） ----

export interface VinRange {
  frame: string;
  from: number;
  to: number;
}

export interface RecallDocument {
  noticeNumber: string | null;
  maker: string | null;
  part: string | null;
  defect: string | null;
  remedy: string | null;
  modelCodes: string[];
  vinRanges: VinRange[];
}

function clip(text: string | undefined, max: number): string | null {
  const v = text?.replace(/\s+/g, ' ').trim();
  return v ? v.slice(0, max) : null;
}

/** 空白を取り除いた文で、見出し（「リ コ ー ル 届 出 番 号」のように字の間に空白がある）を探す */
function between(compact: string, start: RegExp, end: RegExp, max: number): string | null {
  const s = start.exec(compact);
  if (!s) return null;
  const rest = compact.slice(s.index + s[0].length);
  const e = end.exec(rest);
  return clip(e ? rest.slice(0, e.index) : rest.slice(0, max), max);
}

/** 届出一覧表の見出し。値の中にこれが混じっていたら、別の欄を読んでいる */
const LABEL_WORDS = ['不具合の部位', '改善措置の内容', '基準不適合', '届出者の氏名', '自動車使用者及び', '車名型式', 'リコール対象車', '発見の動機', '不具合件数', '事故の有無', '状態にあると認める'];

/** 別の欄の見出しが混じった値・数字や記号ばかりの値は捨てる（推測で埋めない） */
function clean(value: string | null): string | null {
  if (!value) return null;
  if (LABEL_WORDS.some((w) => value.includes(w))) return null;
  if (/～/.test(value) || /^[\d,.件台・\s]+/.test(value)) return null;
  return value;
}

/** 部位の後ろに続いてしまった連絡先・問い合わせ先・表の中身を切る */
function cutTail(value: string | null): string | null {
  if (!value) return null;
  const m = /連絡先|問い?合わ?せ先|TEL|電話|製作者名|製作国|「/.exec(value);
  const v = (m ? value.slice(0, m.index) : value).replace(/不具合$/, '').trim();
  return v || null;
}

/** 届出者の欄が読めないとき、文の中の会社名（国土交通省を除く）を探す */
function findCompanyName(compact: string): string | null {
  const re = /(?:株式会社|合同会社|有限会社)[A-Za-z0-9ァ-ヶー一-龠ぁ-ゞ･・]{1,20}|[A-Za-z0-9ァ-ヶー一-龠ぁ-ゞ･・]{1,40}?(?:株式会社|合同会社|有限会社)/g;
  for (const m of compact.matchAll(re)) {
    // 前に付いてしまった日付・見出し（「令和8年11月18日」「名称」など）を落とす
    // 問い合わせ先（販売会社・サービス会社）の会社名は届出者ではないので飛ばす
    if (/先[:：]?$/.test(compact.slice(Math.max(0, (m.index ?? 0) - 3), m.index ?? 0))) continue;
    const name = m[0].replace(/^.*(?:\d+日|名称|一覧表)/, '').replace(/(?:TEL|Tel|tel).*$/, '');
    if (!name || /^(?:株式会社|合同会社|有限会社)$/.test(name)) continue;
    if (/国土交通|リコール|問い?合わ?せ|不具合|連絡先/.test(name)) continue;
    return name.slice(0, 60);
  }
  return null;
}

const RANGE = /([A-Z0-9]{2,})-(\d{3,})\s*～\s*(?:([A-Z0-9]{2,})-)?(\d{3,})/g;
const SINGLE = /(?<![A-Z0-9-])([A-Z][A-Z0-9]*|[0-9]+[A-Z][A-Z0-9]*)-(\d{4,})(?![0-9A-Z-])/g;
const MODEL = /(?<![A-Za-z0-9-])([0-9A-Z]{2,4}-[A-Z0-9]*[A-Z][A-Z0-9]*)(?![A-Za-z0-9-])/g;

/**
 * 届出一覧表の文から、届出番号・届出者・不具合の部位・状況・改善措置・型式・車台番号の範囲を取り出す。
 * 国内のメーカーの「型式（例：8BL-SC83）」「車台番号（例：SC83-1000011～SC83-1007410）」の形を読む。
 * 輸入車の17けたの車台番号（例：HA7KJB4B9MB000820）は形が違うため、範囲としては読まない（型式が読めれば型式で照らし合わせる）
 */
export function parseRecallDocument(rawText: string): RecallDocument {
  const text = toAscii(rawText).replace(/\s+/g, ' ');
  const compact = text.replace(/\s+/g, '');

  const num = /(?:リコール|改善対策)届出番号(外-?)?(\d{1,6})/.exec(compact);
  const noticeNumber = num ? `${num[1] ? '外-' : ''}${num[2]}` : null;
  // 見出しと中身が別の列に並ぶ PDF では、見出しの並びが中身として読まれる。別の見出しが混じった値は捨てる
  const maker =
    clean(between(compact, /届出者の氏名又は名称/, /代表|問い?合わ?せ先|製作国|取締役/, 60)) ?? findCompanyName(compact);
  const part = clean(cutTail(between(compact, /不具合の部位[（(]部品名[)）]/, /基準不適合|不具合件数|状態にあると/, 120)));
  const defect = clean(between(compact, /(?:その原因|状況及びその原因|性能の状況及びその原因)/, /改善措置の内容/, 600));
  const remedy = clean(between(compact, /改善措置の内容/, /不具合件数|自動車使用者|事故の有無/, 600));

  // 表（車名・型式・車台番号）の部分。見出しが読めない PDF は、文の全体から探す
  const head = /車\s*名\s*(?:型\s*式|[0-9A-Z]{2,4}-)/.exec(text);
  let table = head ? text.slice(head.index) : text;

  const vinRanges: VinRange[] = [];
  table = table.replace(RANGE, (_all, frameA: string, from: string, frameB: string | undefined, to: string) => {
    if (!frameB || frameB === frameA) {
      const a = Number(from);
      const b = Number(to);
      if (b >= a) vinRanges.push({ frame: frameA, from: a, to: b });
    }
    return ' ';
  });
  table = table.replace(SINGLE, (_all, frame: string, n: string) => {
    vinRanges.push({ frame, from: Number(n), to: Number(n) });
    return ' ';
  });
  const modelCodes = [...new Set([...table.matchAll(MODEL)].map((m) => m[1]).filter((c) => !/^(TEL|FAX)-/.test(c)))];

  return { noticeNumber, maker, part, defect, remedy, modelCodes, vinRanges };
}

// ---- 少数台数のまとめ（月ごとの PDF） ----

/** 「少数台数のリコール届出の公表について（令和８年１１月分）」のような、対象100台未満の届け出を1か月分まとめた報道発表か */
export function isSmallVolumeTitle(title: string | null | undefined): boolean {
  return !!title && title.includes('少数台数');
}

export interface SmallVolumeEntry {
  /** まとめの中の順番（1から） */
  index: number;
  maker: string | null;
  notifiedOn: IsoDate | null;
  noticeNumber: string | null;
  carName: string | null;
  commonName: string | null;
  modelCodes: string[];
  units: number | null;
  part: string | null;
  defect: string | null;
}

/** 欄の値。「―」「不明」は無いものとする */
function fieldValue(v: string | undefined): string | null {
  const t = v?.replace(/\s+/g, ' ').trim();
  if (!t || /^[―－\-ー]+$/.test(t) || t === '不明') return null;
  return t.slice(0, 80);
}

/**
 * 少数台数のまとめの PDF の文から、届け出を1件ずつ取り出す。
 * 各届け出は「１．（届出者：）会社名 届出日 届出番号 車名、型式、通称名 対象台数 製作期間 11月6日 5906 車名：… 型式：… 通称名：… 23台 令和6年7月9日～… 不具合の部位等 …」の形。
 * 車台番号の範囲は書かれていない（製作期間だけ）ので、照らし合わせは型式だけになる。
 * 届出日は月日だけなので、年は報道発表の日から決める（報道発表の月より後の月なら前の年）
 */
export function parseSmallVolumeDocument(rawText: string, pressDate: IsoDate | null): SmallVolumeEntry[] {
  const text = toAscii(rawText)
    .replace(/\s+/g, ' ')
    // ページごとに入る題を取り除く
    .replace(/少数台数の(?:リコール|改善対策)届出の公表について\s*[（(][^）)]*[）)]/g, ' ')
    // 終わりの「【参考】」（月ごとの件数の表）・問い合わせ先は届け出ではない
    .replace(/\s*(?:【参考】|[（(]問い?合わ?せ先[）)]).*$/, '');
  const heads = [...text.matchAll(/(?:^|\s)(\d{1,2})\s*[．.]\s*(?:届出者\s*[:：]\s*)?([^\s．。][^．。]{0,80}?)\s*届\s*出\s*日\s*届\s*出\s*番\s*号/g)];
  const pressYear = pressDate ? Number(pressDate.slice(0, 4)) : null;
  const pressMonth = pressDate ? Number(pressDate.slice(5, 7)) : null;
  const entries = heads.map((h, i) => {
    const start = (h.index ?? 0) + h[0].length;
    const end = i + 1 < heads.length ? heads[i + 1].index ?? text.length : text.length;
    const seg = text.slice(start, end);
    // 見出しの行（車名、型式、通称名 対象台数 製作期間／輸入期間）の後ろが中身
    const bodyAt = /(?:製|輸)\s*(?:作|入)\s*期\s*間/.exec(seg);
    const body = bodyAt ? seg.slice(bodyAt.index + bodyAt[0].length) : seg;
    const dm = /^\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(外\s*-?\s*)?(\d{3,6})/.exec(body);
    let notifiedOn: IsoDate | null = null;
    if (dm && pressYear != null && pressMonth != null) {
      const month = Number(dm[1]);
      const day = Number(dm[2]);
      const year = month > pressMonth ? pressYear - 1 : pressYear;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) notifiedOn = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    const carName = fieldValue(/車\s*名\s*[:：]\s*(.+?)\s*型\s*式\s*[:：]/.exec(body)?.[1]);
    const modelText = /型\s*式\s*[:：]\s*(.+?)\s*通\s*称\s*名\s*[:：]/.exec(body)?.[1] ?? '';
    const common = /通\s*称\s*名\s*[:：]\s*(.+?)\s+(\d[\d,]*)\s*台?\s*(?:令和|平成|昭和)/.exec(body);
    const defectAt = /不具合の部位等/.exec(body);
    const defect = defectAt ? clip(body.slice(defectAt.index + defectAt[0].length), 600) : null;
    // 部位：最初の「において」「で、」の前（長すぎるときは出さない）
    const head = defect ? /^(.{2,60}?)(?:において|で、|では、)/.exec(defect)?.[1]?.trim() ?? null : null;
    return {
      index: Number(h[1]) || i + 1,
      maker: clip(h[2], 60),
      notifiedOn,
      noticeNumber: dm ? `${dm[3] ? '外-' : ''}${dm[4]}` : null,
      carName,
      commonName: fieldValue(common?.[1]),
      modelCodes: [...new Set([...modelText.matchAll(MODEL)].map((m) => m[1]))],
      units: common ? Number(common[2].replace(/,/g, '')) : null,
      part: head,
      defect,
    };
  });
  // 訂正の PDF は同じ届け出を「新」「旧」の2回載せる。同じ番号・同じ届出番号は最初（新）だけ残す（ID の重なりも防ぐ）
  const seenIndex = new Set<number>();
  const seenNotice = new Set<string>();
  return entries.filter((e) => {
    if (seenIndex.has(e.index) || (e.noticeNumber && seenNotice.has(e.noticeNumber))) return false;
    seenIndex.add(e.index);
    if (e.noticeNumber) seenNotice.add(e.noticeNumber);
    return true;
  });
}

// ---- 照らし合わせ ----

export interface RecallLike {
  id: string;
  kind: RecallKind;
  notifiedOn: IsoDate | null;
  modelCodes: string[];
  vinRanges: VinRange[];
}

export interface VehicleIdentity {
  /** 車検証の型式 */
  modelCode: string | null;
  /** 車検証の車台番号（サーバーと本人の端末の中だけで使い、外には出さない） */
  chassisNumber: string | null;
}

/**
 * in_range：車台番号が届け出の範囲に入っている（対象の可能性が高い。範囲に対象外の車両が含まれることもある）
 * model：型式が同じ（車台番号が分からない、または届け出に範囲が無い。対象かもしれない）
 */
export type RecallMatch = 'in_range' | 'model';

/**
 * クルマと届け出を照らし合わせる。車台番号が分かり、届け出に同じ車台の記号の範囲があれば、範囲で決める
 * （範囲の外なら、型式が同じでも当てはまらない）。それ以外は型式で照らし合わせる
 */
export function matchRecall(vehicle: VehicleIdentity, recall: Pick<RecallLike, 'modelCodes' | 'vinRanges'>): RecallMatch | null {
  const chassis = splitChassisNumber(vehicle.chassisNumber);
  if (chassis) {
    const ranges = recall.vinRanges.filter((r) => r.frame === chassis.frame);
    if (ranges.length > 0) return ranges.some((r) => chassis.number >= r.from && chassis.number <= r.to) ? 'in_range' : null;
  }
  const code = normalizeModelCode(vehicle.modelCode);
  if (code && recall.modelCodes.includes(code)) return 'model';
  return null;
}

/** 絞り込み（データベースで照らし合わせの候補を集める）に使う、クルマの型式と車台の記号 */
export function recallLookupKeys(vehicle: VehicleIdentity): { modelCode: string | null; frame: string | null } {
  return { modelCode: normalizeModelCode(vehicle.modelCode), frame: splitChassisNumber(vehicle.chassisNumber)?.frame ?? null };
}

export interface MatchedRecall<T extends RecallLike = RecallLike> {
  recall: T;
  match: RecallMatch;
}

/** 当てはまる届け出を、新しい順に並べる */
export function matchRecalls<T extends RecallLike>(vehicle: VehicleIdentity, recalls: T[]): MatchedRecall<T>[] {
  return recalls
    .flatMap((recall) => {
      const match = matchRecall(vehicle, recall);
      return match ? [{ recall, match }] : [];
    })
    .sort((a, b) => ((a.recall.notifiedOn ?? '') < (b.recall.notifiedOn ?? '') ? 1 : -1));
}

export const RECALL_MATCH_LABELS: Record<RecallMatch, string> = {
  in_range: '車台番号が対象の範囲に入っています',
  model: '型式が同じです（車台番号で確かめてください）',
};

export interface RecallNotification {
  kind: 'recall';
  keys: string[];
  title: string;
  body: string;
}

/**
 * 新しい届け出（届出日から RECALL_NOTIFY_RECENT_DAYS 日のうち）で当てはまるものを知らせる。1件の届け出につき1回。
 * 「確かめた」（修理を受けた・対象ではなかった）の記録があるものは知らせない
 */
export function recallNotifications(input: {
  vehicleName: string;
  today: IsoDate;
  vehicle: VehicleIdentity;
  recalls: (RecallLike & { part?: string | null })[];
  /** 確かめた記録のある届け出の ID */
  resolved: ReadonlySet<string>;
  sentKeys: ReadonlySet<string>;
}): RecallNotification[] {
  const since = addDays(input.today, -RECALL_NOTIFY_RECENT_DAYS);
  return matchRecalls(input.vehicle, input.recalls)
    .filter(({ recall }) => recall.notifiedOn != null && recall.notifiedOn >= since && recall.notifiedOn <= input.today)
    .filter(({ recall }) => !input.resolved.has(recall.id) && !input.sentKeys.has(`recall:${recall.id}`))
    .map(({ recall, match }) => {
      const what = recall.kind === 'improvement' ? '改善対策' : 'リコール';
      const part = recall.part ? `（${recall.part}）` : '';
      return {
        kind: 'recall' as const,
        keys: [`recall:${recall.id}`],
        title: `${input.vehicleName}：${what}の届け出がありました`,
        body:
          match === 'in_range'
            ? `車台番号が対象の範囲に入っています${part}。メーカーのサイトで車台番号を入れて、対象かどうかを確かめてください。`
            : `同じ型式の${what}の届け出がありました${part}。対象かもしれません。メーカーのサイトで車台番号を入れて確かめてください。`,
      };
    });
}
