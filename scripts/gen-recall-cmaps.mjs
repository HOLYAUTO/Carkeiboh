// リコール届出一覧表（PDF）の日本語の文字を読むための CMap を、recall-import に同梱するファイルに書き出す。
// 使い方: npm pack pdfjs-dist@4.6.82 && tar xzf pdfjs-dist-4.6.82.tgz package/cmaps && node scripts/gen-recall-cmaps.mjs package/cmaps
// （unpdf 0.12.1 が使う pdf.js と同じ版。CMap は Adobe のもので、ライセンスは同じフォルダーの LICENSE）
import { readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
if (!dir) throw new Error('CMap のフォルダーを渡してください');
// 国交省の PDF で使われている日本語の CMap（足りないものは関数の中でネットから取る）
const NAMES = ['90ms-RKSJ-H', '90ms-RKSJ-V', '90msp-RKSJ-H', '90msp-RKSJ-V', 'Adobe-Japan1-UCS2', 'UniJIS-UCS2-H', 'UniJIS-UCS2-V', 'UniJIS-UTF16-H', 'UniJIS-UTF16-V', 'H', 'V'];
const license = readFileSync(`${dir}/LICENSE`, 'utf8').trim().split('\n').map((l) => ` * ${l}`.trimEnd()).join('\n');
const entries = NAMES.map((n) => `  '${n}': '${readFileSync(`${dir}/${n}.bcmap`).toString('base64')}',`).join('\n');
writeFileSync(
  'supabase/functions/recall-import/cmaps.ts',
  `// scripts/gen-recall-cmaps.mjs で作るファイル。手で直さない。\n/**\n * pdf.js（pdfjs-dist 4.6.82）の日本語の CMap（バイナリ、base64）。\n *\n${license}\n */\nexport const BUNDLED_CMAPS: Record<string, string> = {\n${entries}\n};\n`,
);
