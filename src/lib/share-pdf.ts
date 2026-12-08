/**
 * HTML を端末の中で PDF にして、共有の画面を開く（expo-print・expo-sharing）。
 * PDF は端末の一時フォルダにでき、サーバーには送らない。
 * ネイティブの部品なので、これを入れたストア用のビルド（development build を含む）でだけ動く。
 */
import { AppError } from './error-codes';

/** A4（72dpi で 595×842） */
const A4 = { width: 595, height: 842 };

export async function sharePdf(html: string, dialogTitle: string): Promise<void> {
  let uri: string;
  // 部品の無い古いビルドでも画面が開けるよう、使うときに読み込む
  const [Print, Sharing] = await Promise.all([import('expo-print'), import('expo-sharing')]).catch((e) => {
    throw new AppError('IJ-PDF-001', 'PDF を作れませんでした。アプリを最新の版にしてお試しください。', e instanceof Error ? e.message : String(e));
  });
  try {
    ({ uri } = await Print.printToFileAsync({ html, ...A4 }));
  } catch (e) {
    throw new AppError('IJ-PDF-001', 'PDF を作れませんでした。アプリを最新の版にしてお試しください。', e instanceof Error ? e.message : String(e));
  }
  if (!(await Sharing.isAvailableAsync().catch(() => false))) {
    throw new AppError('IJ-PDF-002', 'この端末では PDF を共有できません。');
  }
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle });
}
