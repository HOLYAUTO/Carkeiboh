// リコール情報の取り込み（1時間ごと、pg_cron から呼ぶ。docs/recall-design.md の段階 2）。
// 1. 国交省の届出の一覧（今年の分と、古い年の分を1回に1ページずつ順に）から、まだ知らない報道発表を見つけて recalls に入れる
// 2. 読んでいない報道発表を新しい順に少しずつ読み、届出一覧表（PDF）から型式・車台番号の範囲を取り出す
// サイトに負荷をかけないよう、1回に読む数を絞り、読むたびに少し待つ。読み取れなかったものは failed にして運営が確かめる
import { extractText, getDocumentProxy } from 'npm:unpdf@0.12.1';
import { parseRecallDocument, parseRecallListPage, parseRecallPressPage, MLIT_ORIGIN, type RecallListEntry } from '../_shared/domain/recalls.ts';
import { handle, HttpError, json, readJson, requireCronSecret, requirePost } from '../_shared/http.ts';
import { adminClient } from '../_shared/supabase.ts';
import { BUNDLED_CMAPS } from './cmaps.ts';

interface Body {
  /** 1回に読む報道発表の数（既定 20、最大 60） */
  limit?: number;
  /** 試験用：見つけるだけで読まない */
  discoverOnly?: boolean;
}

/** 名乗り（連絡先などの個人の情報は入れない） */
const USER_AGENT = 'IjilogRecallImporter/1.0 (+https://www.holy-inc.jp/)';
const WAIT_MS = 700;
/** 古い年の一覧は令和2年（2020年）の分から。それより前のクルマは車検証の読み取りの対象外が多い */
const OLDEST_REIWA = 2;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return await res.text();
}

/** 同梱していない CMap を取りに行く先（pdf.js と同じ版） */
const CMAP_FALLBACK_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/cmaps/';

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** ネットから取った CMap（同じ呼び出しの中で何度も取りに行かない） */
const fetchedCMaps = new Map<string, Uint8Array>();

/** CMap を取れなかった。届け出の読み取りの失敗ではないので、次の回に読み直す */
class CMapUnavailable extends Error {}
/** この PDF で取れなかった CMap（pdf.js は CMap の失敗を警告にして文字を空にするため、ここで覚えておく） */
const failedCMaps = new Set<string>();

/**
 * 日本語のフォント（90ms-RKSJ など）の文字を読むための CMap を pdf.js に渡す。
 * 渡さないと、その PDF の文字が空になる（届出者・型式が読めず no_models になっていた）
 */
class CMapReader {
  constructor(_options: unknown) {}
  async fetch({ name }: { name: string }) {
    const bundled = BUNDLED_CMAPS[name];
    if (bundled) return { cMapData: fromBase64(bundled), compressionType: 1 };
    let data = fetchedCMaps.get(name);
    if (!data) {
      try {
        const res = await fetch(`${CMAP_FALLBACK_URL}${encodeURIComponent(name)}.bcmap`, { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = new Uint8Array(await res.arrayBuffer());
      } catch (e) {
        failedCMaps.add(name);
        throw new CMapUnavailable(`CMap ${name}: ${e instanceof Error ? e.message : e}`);
      }
      fetchedCMaps.set(name, data);
    }
    return { cMapData: data, compressionType: 1 };
  }
}

async function fetchPdfText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  failedCMaps.clear();
  const pdf = await getDocumentProxy(new Uint8Array(await res.arrayBuffer()), {
    CMapReaderFactory: CMapReader,
    cMapUrl: 'bundled/',
    cMapPacked: true,
  } as Parameters<typeof getDocumentProxy>[1]);
  const { text } = await extractText(pdf, { mergePages: true });
  if (failedCMaps.size > 0) throw new CMapUnavailable(`CMap ${[...failedCMaps].join(',')} を取れませんでした`);
  return Array.isArray(text) ? text.join(' ') : text;
}

/** 今年の一覧と、古い年の一覧のうち今回読む1ページ（1時間ごとに順番に回す） */
function listPages(now: Date): string[] {
  const reiwa = now.getUTCFullYear() - 2018;
  const older: string[] = [];
  for (let n = reiwa - 1; n >= OLDEST_REIWA; n--) older.push(`${MLIT_ORIGIN}/jidosha/recall_R${n}.html`);
  const pages = [`${MLIT_ORIGIN}/jidosha/recall.html`];
  if (older.length > 0) pages.push(older[Math.floor(now.getTime() / 3_600_000) % older.length]);
  return pages;
}

Deno.serve(
  handle(async (req) => {
    requirePost(req);
    requireCronSecret(req);
    const body = await readJson<Body>(req).catch(() => ({}) as Body);
    if (body.limit != null && !Number.isFinite(Number(body.limit))) throw new HttpError(400, 'invalid_limit');
    const limit = Math.min(Math.max(Math.floor(Number(body.limit ?? 20)), 1), 60);
    const admin = adminClient();
    const summary = { discovered: 0, parsed: 0, failed: 0, pages: [] as string[] };

    // 1. 見つける
    for (const page of listPages(new Date())) {
      let entries: RecallListEntry[];
      try {
        entries = parseRecallListPage(await fetchText(page));
      } catch (e) {
        console.error('recall-import list', page, e);
        continue;
      }
      summary.pages.push(page);
      // 一覧の形が変わって何も読めなくなったら、気づけるように残す
      if (entries.length === 0) console.warn('recall-import: 一覧から報道発表を見つけられません', page);
      for (let i = 0; i < entries.length; i += 200) {
        const rows = entries.slice(i, i + 200).map((e) => ({ id: e.id, kind: e.kind, source_url: e.url }));
        const { data, error } = await admin.from('recalls').upsert(rows, { onConflict: 'id', ignoreDuplicates: true }).select('id');
        if (error) throw error;
        summary.discovered += data?.length ?? 0;
      }
      await sleep(WAIT_MS);
    }
    if (body.discoverOnly) return json(summary);

    // 2. 読む（新しい報道発表から）
    const { data: pending, error } = await admin
      .from('recalls')
      .select('id, source_url')
      .eq('status', 'pending')
      .order('id', { ascending: false })
      .limit(limit);
    if (error) throw error;

    for (const row of pending ?? []) {
      const update: Record<string, unknown> = { parsed_at: new Date().toISOString() };
      try {
        const press = parseRecallPressPage(await fetchText(row.source_url as string));
        await sleep(WAIT_MS);
        update.title = press.title;
        update.notified_on = press.notifiedOn;
        update.pdf_url = press.pdfUrl;
        if (!press.pdfUrl) {
          update.status = 'failed';
          update.parse_error = 'no_list_pdf';
        } else {
          const pdfText = await fetchPdfText(press.pdfUrl);
          const doc = parseRecallDocument(pdfText);
          await sleep(WAIT_MS);
          update.status = 'parsed';
          update.notice_number = doc.noticeNumber;
          update.maker = doc.maker;
          update.part = doc.part;
          update.defect = doc.defect;
          update.remedy = doc.remedy;
          update.model_codes = doc.modelCodes.slice(0, 500);
          update.vin_ranges = doc.vinRanges.slice(0, 1000);
          update.frames = [...new Set(doc.vinRanges.map((r) => r.frame))].slice(0, 500);
          // 型式も車台番号も読めないもの（輸入車・建設機械など）は、照らし合わせられないことを残す
          // 文字の入っていない PDF（紙を読み込んだ画像だけのもの）は no_text として分ける
          update.parse_error = pdfText.trim() === '' ? 'no_text' : doc.modelCodes.length === 0 && doc.vinRanges.length === 0 ? 'no_models' : null;
        }
      } catch (e) {
        console.error('recall-import item', row.id, e);
        // CMap を取れなかっただけなら、読み取りの失敗にせず、次の回に読み直す
        if (e instanceof CMapUnavailable) continue;
        update.status = 'failed';
        update.parse_error = String(e instanceof Error ? e.message : e).slice(0, 300);
      }
      const { error: upErr } = await admin.from('recalls').update(update).eq('id', row.id);
      if (upErr) throw upErr;
      if (update.status === 'parsed') summary.parsed++;
      else summary.failed++;
    }

    console.log('recall-import', summary);
    return json(summary);
  }),
);
