# ストアのスクリーンショット

App Store・Google Play に載せるスクリーンショットと、その撮り直し方。

## 1. 今のスクリーンショット（2026-12-12 に形を決定、2026-12-19 に最新の画面で撮り直し）

`docs/store/screenshots/` の 5 枚。App Store の 6.9 インチ（1290×2796）の大きさ。この順に上げる。
App Store Connect に「iPhone 6.1インチまたは6.3インチディスプレイ」の欄しか出ていないときは、同じ中身の `ijilog-63-1〜5.png`（1206×2622）を上げる。この欄が受け付けるのは 1179×2556・1206×2622 だけで、1290×2796 は「サイズが無効です」になる（2026-12-31 に分かった）
Google Play 用は、同じ中身で画面を縮めた `play-ijilog-1〜5.png`（1242×2208、9:16）。Google Play のスマートフォンのスクリーンショットは 9:16 でないと「サイズが無効です」になる（2026-12-31 に、1290×2796 と 1290×2560 の両方で出た）

| # | ファイル | 見出し | 映している画面 |
| --- | --- | --- | --- |
| 1 | `ijilog-1.png` | 次のオイル交換が ひと目で分かる | ホーム（次のオイル交換までのメーター） |
| 2 | `ijilog-2.png` | クルマの維持費を 自動でまとめる | 維持費（今年・内訳を開いた形） |
| 3 | `ijilog-3.png` | 燃費も 給油の記録から自動で | 維持費の「給油・燃費」（詳細・推移を開いた形） |
| 4 | `ijilog-4.png` | レシートを 撮るだけで記録 | 記録する |
| 5 | `ijilog-5.png` | 車検・保険の期限を 通知でお知らせ | 通知（右上のベルから開く画面） |

- 中身はデモのデータ（N-BOX・2026 年の給油・駐車場・保険など。`scripts/store-screenshots/fixtures.js`）。実在の人・車・お店のデータは使っていない
- デモのデータの「今日」は 2026-12-12 に固定している（撮り直しても同じ数字になる）
- iPad 版は出していない（`app.json` の `supportsTablet: false`）ので、iPad の画像は要らない
- 文字の少ない形（画面の一部だけを大きく見せる形）も試したが、画面ごと見せる今の形に決めた（2026-12-18）

**欄ごとに上げる画像**（中身はどれも同じ 5 枚。大きさだけ違う。どれも `compose.py` で一緒に作る）

| ストア | 欄 | 画像 | 大きさ |
| --- | --- | --- | --- |
| App Store | iPhone 6.9 インチ | `ijilog-1〜5.png` | 1290×2796 |
| App Store | iPhone 6.1・6.3 インチ | `ijilog-63-1〜5.png` | 1206×2622 |
| App Store | iPad 13 インチ（求められたときだけ。アプリは iPhone だけの対応で `supportsTablet: false`） | `ijilog-ipad-1〜5.png` | 2064×2752 |
| App Store | iPhone Duo の外側の画面＝閉じたとき（2027 年 4 月から、iOS 27.1 SDK 以降のビルドで必須。それまでは任意） | `ijilog-duo-outer-1〜5.png` | 1398×2034 |
| App Store | iPhone Duo の内側の画面＝開いたとき（同上） | `ijilog-duo-inner-1〜5.png` | 2007×2853 |
| App Store | iPhone Duo（見出しなしの、画面そのままの形。上の2つの代わりに使える） | 外側 `ijilog-duo-outer-screen-1〜5.png`、内側 `ijilog-duo-inner-screen-1〜5.png` | 上と同じ |
| Google Play | スマートフォン | `play-ijilog-1〜5.png` | 1242×2208（9:16） |
| Google Play | 7 インチ・10 インチのタブレット（任意） | `play-tablet-ijilog-1〜5.png` | 1440×2560（9:16） |

**Google Play のフィーチャーグラフィック**（2026-12-30 に作成）：`play-feature-graphic.png`（1024×500、透過なしの PNG）。
ロゴ（`assets/icon.png`）、「クルマの家計簿」、App Store のサブタイトルと同じひとこと、上の 1 枚目のホームの画面を並べたもの。
スクリーンショットを撮り直すと、一緒に作り直される（`feature_graphic.py`）

**2026-12-12 に分かったこと**：App Store Connect の 1.0.1 のスクリーンショットに、Ledra の業務アプリの画面（「Ledra Motors（デモ）」「NFCタグ在庫不足」「会計」）が入っていて、TestFlight の「プレビュー」にもそれが出ていた。
スクリーンショットはビルドや `eas metadata:push` では送られず、画面で手で上げるもの。上げる前に、イジログの画面かを必ず見る。

## 2. 上げ方

- App Store：App Store Connect → イジログ → 配信 → 提出するバージョン →「プレビューとスクリーンショット」に、1〜5 の順で上げる（前の画像は消す）。6.9 インチの欄には `ijilog-*.png`、6.1・6.3 インチの欄には `ijilog-63-*.png`。Google Play 用の `play-ijilog-*.png` は上げない
- Google Play：Play Console →「ストアでの表示」→「メインのストアの掲載情報」の「スマートフォンのスクリーンショット」に、`play-ijilog-1〜5.png` を 1〜5 の順に上げる（App Store 用の `ijilog-*.png` は大きさが合わず上げられない）。「フィーチャー グラフィック」に `play-feature-graphic.png` を上げる

## 3. 撮り直し方

アプリの画面が変わったら撮り直す。iPhone の実機やシミュレーターは要らない（Linux でも撮れる）。

```sh
./scripts/store-screenshots/run.sh   # docs/store/screenshots/ を上書きする
./scripts/store-screenshots/run.sh /tmp/shots   # 別の場所に書き出して見比べる
```

要るもの：Node.js、Playwright と Chromium（`require('playwright')` が動くこと）、Python 3 と Pillow。

しくみ：

1. リポジトリを作業用のフォルダに写し、アプリを **Web 版** として組み立てる（`react-native-web` などは作業用のコピーにだけ入れる。リポジトリの `package.json` は変えない）
2. Web で動かない部品（課金の `expo-iap`、通知の一部）は、何もしない代わりのものに差し替える（`metro.config.js`・`web-shims/`。作業用のコピーにだけ置く）
3. ブラウザ（Chromium）で iPhone の画面の大きさ（430×878pt）に開いて撮る（`capture.js`）。
   Supabase の接続先は架空の `demo.supabase.co` にしてあり、問い合わせはすべて `capture.js` が受けて `fixtures.js` のデモデータを返す。**本番の Supabase には何も送らない**
4. 上の時計の表示・見出し・背景を付けて書き出す（`compose.py`。App Store の 6.9 インチ・6.3 インチと Google Play 用の3つの大きさ）
5. 1 枚目から Google Play のフィーチャーグラフィックを作る（`feature_graphic.py`）

気をつけること：

- 書体はアプリと同じもの（M PLUS 2・Saira）を使うので、見た目は実機とほぼ同じ。上の時計・電波・電池の表示は画像に描き足したもの
- カメラ・地図・ウィジェットはブラウザでは動かないので撮れない
- 画面を縮めずに貼る（撮るときの倍率 2.3 で、仕上がりの幅 989px にちょうど合わせている）。縮めると文字がにじむ
- 内訳などはふだん畳んである（2026-12-19〜）。見せたい欄は `SHOTS` の `click` に、押す文字を順に並べて開く（例：`['今年', '内訳']`）
- 見出しは `compose.py`、撮る画面と位置は `capture.js` の `SHOTS` で変える。見出しに書くことは、アプリでできること（`docs/store/store-listing.md` の説明文）と合わせる
- 画面が変わってスクロールの位置がずれたら、`SHOTS` の `scroll` を直す
