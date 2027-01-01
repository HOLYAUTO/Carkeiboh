/* eslint-disable */
// ストアのスクリーンショット用（docs/store/screenshots.md）。Web 版のアプリを iPhone の画面の大きさで開き、5 枚の画面を撮る
// 使い方：node capture.js <Web 版の URL> <書き出し先のフォルダ>
// Supabase への問い合わせはすべてここで受け、fixtures.js のデモデータを返す（本番には何も送らない）
const { chromium, devices } = require('playwright');
const path = require('path');
const fixtures = require('./fixtures.js');

// 撮る画面。scroll は画面の上からの位置（pt）、click は先に押す文字（並びなら順に押す）
const SHOTS = [
  { name: 'raw1', path: '/', scroll: 155 },
  { name: 'raw2', path: '/costs', click: ['今年', '内訳'] },
  { name: 'raw3', path: '/costs', click: ['今年', '給油の詳細・燃費の推移'], scroll: 945 },
  { name: 'raw4', path: '/record' },
  { name: 'raw5', path: '/notifications' },
];
// 仕上がりの画面の幅（989px）＝ 430pt × 2.3。縮めずに貼るので文字がにじまない
const SCALE = 2.3;
// 上の時計の表示（54pt）を足して 932pt になる高さ
const HEIGHT = 878;
// 撮る画面の大きさ（pt）と倍率。prefix は撮った画面のファイル名の頭
// iPhone Duo は、外側の画面（1398×2034）と内側の画面（2007×2853）をそのままの大きさで撮る（上の時計の表示の分を引いた高さ）
const DEVICES = [
  { prefix: 'raw', width: 430, height: HEIGHT, scale: SCALE },
  { prefix: 'duo-outer-raw', width: 466, height: 620, scale: 3 },
  { prefix: 'duo-inner-raw', width: 669, height: 867, scale: 3 },
];
// デモデータの「今日」
const NOW = '2026-12-12T10:30:00+09:00';

const UID = '11111111-1111-4111-8111-111111111111';
const VID = '22222222-2222-4222-8222-222222222222'; // fixtures.js のデモのクルマ
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = Math.floor(Date.parse(NOW) / 1000) + 86400 * 365;
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', aud: 'authenticated', exp, email: 'demo@example.com' })}.demo`;
const user = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'demo@example.com', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const session = { access_token: jwt, token_type: 'bearer', expires_in: 86400 * 365, expires_at: exp, refresh_token: 'demo', user };

async function shoot(browser, base, out, shot, dev) {
  const ctx = await browser.newContext({ ...devices['iPhone 15 Pro Max'], viewport: { width: dev.width, height: dev.height }, deviceScaleFactor: dev.scale, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  // 日付をデモデータの「今日」に固定する
  await ctx.addInitScript(`{const T=${Date.parse(NOW)};const D=Date;const off=T-D.now();class FD extends D{constructor(...a){if(a.length)super(...a);else super(D.now()+off)}static now(){return D.now()+off}};globalThis.Date=FD;}`);
  // ログイン済み・給油の記録のしかたは選んだあと・車検証の勧め（#138）は閉じたあと、にしておく
  await ctx.addInitScript(([s, vid]) => {
    localStorage.setItem('sb-demo-auth-token', s);
    localStorage.setItem('ijilog.fuelDetectMode', 'off');
    localStorage.setItem('ijilog.fuelPromptDismissed', '1');
    localStorage.setItem('ijilog.certificatePromptDismissed.' + vid, '1');
  }, [JSON.stringify(session), VID]);
  await ctx.route(/demo\.supabase\.co/, async (route) => {
    const r = route.request();
    const u = new URL(r.url());
    if (u.pathname.startsWith('/auth/v1/user')) return route.fulfill({ json: user });
    const f = fixtures(r.method(), u);
    if (f !== null && f !== undefined) return route.fulfill({ json: f });
    const single = (r.headers()['accept'] || '').includes('vnd.pgrst.object');
    return route.fulfill(single ? { status: 406, json: { code: 'PGRST116', message: 'no rows' } } : { json: [] });
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + shot.path, { waitUntil: 'networkidle' });
  await p.waitForTimeout(5000);
  // click は1つか、順に押す文字の並び（例：期間を選んでから、畳んだ欄を開く）
  for (const text of [].concat(shot.click || [])) {
    await p.getByText(text, { exact: true }).first().click();
    await p.waitForTimeout(1500);
  }
  if (shot.scroll) {
    await p.evaluate((y) => {
      const els = [...document.querySelectorAll('div')].filter((e) => e.scrollHeight > e.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(e).overflowY));
      els.sort((a, b) => b.clientHeight - a.clientHeight);
      if (els[0]) els[0].scrollTop = y;
    }, shot.scroll);
    await p.waitForTimeout(500);
  }
  // Web は「入りきらない数字を小さくする」（adjustsFontSizeToFit）が効かず「1,3…」と切れるので、ここで小さくする
  await p.evaluate(() => {
    for (const el of document.querySelectorAll('div[dir="auto"]')) {
      const cs = getComputedStyle(el);
      if (cs.textOverflow !== 'ellipsis' || cs.whiteSpace !== 'nowrap') continue;
      let f = parseFloat(cs.fontSize);
      const min = f * 0.5;
      while (el.scrollWidth > el.clientWidth + 0.5 && f > min) { f -= 0.5; el.style.fontSize = `${f}px`; }
    }
  });
  await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(out, `${shot.name.replace('raw', dev.prefix)}.png`) });
  await ctx.close();
  if (errors.length) throw new Error(`${shot.path}: ${errors.join(' / ')}`);
  console.log(`撮影：${shot.name.replace('raw', dev.prefix)}（${shot.path}）`);
}

(async () => {
  const [base, out] = process.argv.slice(2);
  const browser = await chromium.launch();
  try {
    for (const dev of DEVICES) for (const shot of SHOTS) await shoot(browser, base.replace(/\/$/, ''), out, shot, dev);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
