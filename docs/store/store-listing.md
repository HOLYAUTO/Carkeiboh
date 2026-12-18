# ストアに載せる文面（App Store・Google Play）

App Store Connect・Play Console の「ストアの掲載情報」に入れる文面。字数は各欄の上限に収めてある（`python3` で数えた。下の表）。

- 位置情報の書き方は、アプリの中の説明（`src/app/fuel-detect.tsx`）・プライバシーポリシー（`社内資料/法務/プライバシーポリシー下書き.md` 第6項）・
  Google Play の申告（`docs/store/play-location-declaration.md`）とそろえてある。どれかを変えたら、ほかもあわせて直す
- 料金は利用規約（https://www.holy-inc.jp/ijilog/terms 第4条・特定商取引法に基づく表記）と同じにする。複数台プラン 月額500円（税込）、復旧の事務手数料 1,000円（税込）。
  ストアの商品の価格を変えたら、ここと利用規約もあわせて直す
- 「必ず」「No.1」「税理士いらず」のような言い切り・比べる表現は使わない。税の計算は「目安」と書く
- 【要確認】のところは、決まってから埋める

## 0. App Store へまとめて入れる（`store.config.json`）

App Store Connect の入力の多くは、リポジトリの `store.config.json`（EAS Metadata）からまとめて送れる。
文面はこのファイル（1章・2章・4章）から作ってあるので、**ここを直したら `store.config.json` も同じに直す**。

**パソコンが無くても**、GitHub の「Actions」タブ →「EAS Metadata」→「Run workflow」から実行できる（スマホのブラウザでもよい）。

- 「確認だけ」：書式を確かめ、今の App Store Connect の内容との違いを実行結果の Summary に出す（何も変えない）
- 「送る」：App Store Connect へ送る。「審査中のバージョンが無いことを確かめた」にチェックを入れないと止まる

パソコンで実行するとき（Mac でも Windows でもよい。Node.js が要る）：

```sh
npx eas-cli@latest metadata:lint   # 書式の確認（送らない）
npx eas-cli@latest metadata:pull   # 今の App Store Connect の内容を書き出して見比べる（上書きされるので、先に差分を確認する）
npx eas-cli@latest metadata:push   # App Store Connect へ送る
```

- 送るもの：アプリ名・サブタイトル・概要・キーワード・プロモーションテキスト・このバージョンの新機能（`releaseNotes`）・サポート URL・プライバシーポリシーの URL・カテゴリ（ライフスタイル／ファイナンス）・著作権・年齢制限の回答（4章の内容）・App Review の連絡先とメモ（4章）
- 送らないもの：スクリーンショット（`docs/store/screenshots.md`）、App 内課金、App のプライバシー（データの収集）、使用許諾契約（EULA）。これらは画面で入れる。Google Play も対象外
- **`store.config.json` に書いていない欄は、空にされる**（スクリーンショット・カテゴリ・年齢制限・App Review は除く）。2026-12-09、プロモーションテキストだけを書いて送ったら、1.0.1 の概要・著作権・サポート URL・サブタイトル・キーワードが空になった（すぐに戻した）。一部の欄だけ変えたいときも、`metadata:pull` で今の内容を書き出し、それに手を入れて全部の欄を送る
- **`releaseNotes`（このバージョンの新機能）はバージョンごとに書き換える**。書かないと英語の既定文（Bug fixes and improved stability）が入る
- `apple.version` は書かない（書くと、その番号の「提出準備中」のバージョンが無いとき、提出準備中のバージョンの番号を書き換えるか、新しく作ってしまう）。送り先は、そのとき「提出準備中」のバージョン
- 配信中のバージョンの欄は、このしくみでは変えられない（送り先は提出準備中のバージョン）。今どのバージョンが配信中かは、App Store Connect の「配信中」の表示で確かめる
- **審査中のバージョンには送らない**（審査中は多くの欄を変えられず、通っても内容が混ざる）。審査が終わってから、または次のバージョンを作ってから送る
- App Store Connect の認証は、EAS に登録済みの App Store Connect API キー（`eas submit` と同じもの）を使う。パソコンで実行してキーが見つからないときは Apple ID でのログインを求められる
- App Review の連絡先は、運営の窓口（株式会社HOLY・堀越）にしてある。変えるときは `apple.review` を直す

## 1. アプリ名・短い説明

| 欄 | 上限 | 文面 | 字数 |
| --- | --- | --- | --- |
| アプリ名（両ストア） | App Store 30字・Google Play 30字 | イジログ - クルマの家計簿 | 14 |
| サブタイトル（App Store） | 30字 | オイル交換の目安と維持費をひと目で | 17 |
| 簡単な説明（Google Play） | 80字 | オイル交換の目安・車検の期限・維持費がひと目で分かる、クルマの家計簿。写真で入力、税金も自動で計算。 | 50 |
| プロモーションテキスト（App Store） | 170字 | 2台目まで無料で登録できるようになりました。3台目からは複数台プランで、台数の上限なく登録できます。距離の単位（km・mile）も、クルマごとに選べます。 | 77 |
| キーワード（App Store） | 100字 | 車,家計簿,維持費,燃費,給油,オイル交換,車検,自動車税,重量税,整備,記録,ガソリン,確定申告,経費,メンテナンス,走行距離,タイヤ | 68 |

## 2. 概要（App Store）・詳しい説明（Google Play）（両ストア共通・4000字まで）

```
イジログは、株式会社たにぐち自動車がつくった、クルマの家計簿アプリです。
オイル交換の目安、車検や保険の期限、毎月の維持費が、ひと目で分かります。
計算はアプリにおまかせ。入力した数字と、計算したあとの数字だけをお見せします。

■ 次のオイル交換が分かる
・前回の交換と走行距離から、次の交換の目安をホームに表示します
・オイル・フィルター・タイヤ・ブレーキの記録を残せます
・走行距離は、これまでの走り方から今の距離を見積もって入れておきます（確かめてから保存）
・距離の単位は km・mile をクルマごとに選べます（メーターが mile の輸入車にも）

■ 期限を忘れない
・車検・点検・保険などの期限を登録すると、近づいたときに通知でお知らせします
・車検証の満了日を入れると、車検の期限も自動で登録します

■ 入力はかんたん
・レシートやメーターを撮るだけで、金額・日付・走行距離を読み取ります
・レシートをまとめて撮って、一度に登録できます
・話しかけて入力することもできます
・掛けカードの月の明細を撮ると、給油をまとめて登録できます（登録ずみと思われる給油は、はじめから外しておきます）
・保険・ローン・駐車場・自動車税など、毎月・毎年決まった支出は、時期が来たら下書きを用意します
・ホーム画面のアイコンを長押しすると、「給油を記録」「レシートを撮る」をすぐ開けます

■ 給油の記録を忘れない（知らせ方を選べます）
・アプリを開いたときに知らせる：ガソリンスタンドでアプリを開くと、スタンド名を入れた給油の記録をすぐ開けます
・スタンドを出たら通知する：スタンドに数分いて出たときに「給油しましたか？」とお知らせします（位置情報を「常に許可」にしたときだけ）
・使わない：位置情報は使いません
位置情報は端末の中だけで使い、正確な位置はサーバーに送りません。あとから設定でいつでも変えられます。

■ 維持費と燃費をまとめる
・給油・整備・税金・保険など、項目ごと・月ごとの維持費をグラフで表示します
・給油の記録から燃費を計算します
・かけ（掛けカード）で払った給油は、税抜の金額を入れると消費税を足して税込にします

■ 税金と確定申告
・車検証の内容から、自動車税（種別割）と自動車重量税の目安を自動で計算します
・自家用・事業用、乗用・貨物・軽自動車、13年超の重課にも対応します
・仕事で使う割合（家事按分）を入れると、経費にできる額を計算します
・1年分の経費の集計と、明細の表（CSV）を作れます。確定申告の準備にお使いください
※税金の計算は目安です。申告や納税の内容は、ご自身または税理士などの専門家にご確認ください

■ 車検証をまるごと記録
・車検証を撮ると、記載内容を読み取って記録します
・氏名・住所・車台番号は、伏せて表示します（見たいときだけ表示）

■ 整備工場とつながる
・近くの整備工場を探して、ルート検索や電話での予約ができます
・連携した整備工場で受けたオイル交換・タイヤ・ブレーキ・整備・車検の記録を、自動で取り込めます（QRコードを読み取って連携。いつでも解除できます）

■ 複数台プラン
・2台目までは無料でお使いいただけます
・3台以上のクルマをまとめて登録したいときは、複数台プラン（台数の上限なし・月額500円（税込）・1か月ごとの自動更新）をご利用ください
・お支払いは購入の確定時にストアのアカウントに請求されます。期間が終わる24時間前までに解約しない限り、自動的に更新されます。解約はストアのアカウントの設定から行えます

■ プライバシー
・外部の広告配信サービスは使っていません。アプリ内の広告には「PR」と広告主の名前を表示します
・アカウントは、アプリの設定からいつでも削除できます

利用規約（EULA）：https://www.holy-inc.jp/ijilog/terms
プライバシーポリシー：https://www.holy-inc.jp/ijilog/privacy

ガソリンスタンドの場所：© OpenStreetMap contributors
```

## 3. 新しいバージョンの内容（このバージョンの新機能）

```
・ガソリンスタンドでの給油の記録をお知らせできるようになりました（アプリを開いたとき／スタンドを出たとき。知らせ方は設定で選べます）
・掛けカードの月の明細を撮って、給油をまとめて登録できるようになりました
・レシートをまとめて撮って登録できるようになりました
・毎月・毎年決まった支出の下書きを用意するようになりました
・自動車税・自動車重量税の自動計算と、確定申告用のまとめを追加しました
・車検証の記載内容を記録できるようになりました（個人情報は伏せて表示）
```

## 4. App Store の審査へのメモ（App Review Information → Notes）

「常に許可」の位置情報について、審査で聞かれやすいので先に書いておく。

```
Background location is used only by the optional "Notify me when I leave a gas station" feature
(Settings > 給油の記録のしかた > スタンドを出たら通知する).
The app registers up to 19 nearby gas stations with region monitoring (geofencing) and shows a local
notification "Did you refuel?" when the user stayed 2–60 minutes at a station and then left.
Precise location never leaves the device; only a ~5 km grid cell name is sent to our server to download
the list of nearby gas stations (OpenStreetMap data).
Before requesting "Always" permission, the app shows an in-app explanation and asks for consent.
The default choice is "When I open the app" (when-in-use only), and the user can choose "Off".

Sign-in: No demo account is needed. An account is created on first sign-in.
Please use "Sign in with Apple", or enter any email address you can receive and type the 6-digit code sent to it.
After signing in, register a vehicle (name and current odometer reading are enough) to see the home screen,
reminders and costs. The "Multi-vehicle plan" (auto-renewable subscription) is needed only to register a second vehicle.
```

## 5. あわせて入れるところ

| ストア | 欄 | 入れるもの |
| --- | --- | --- |
| 両方 | プライバシーポリシーの URL | https://www.holy-inc.jp/ijilog/privacy（アプリの `EXPO_PUBLIC_PRIVACY_URL` と同じ）。App Store は「App 情報」、Google Play は「アプリのコンテンツ → プライバシー ポリシー」 |
| App Store | 利用規約（EULA） | 自動更新のサブスクリプションがあるため必須（ガイドライン 3.1.2）。**2章の最後の「利用規約（EULA）：https://www.holy-inc.jp/ijilog/terms」を、App Store Connect の「概要」に必ず入れる**（「配信」→「iOSアプリ」のバージョン →「プロダクトページ情報」。言語を足したら、そのすべてに入れる）。「アプリ情報 → 使用許諾契約」は「Apple 標準」のままでよい（ここは URL ではなく契約の本文を入れる欄。カスタムにするなら利用規約の全文を貼る）。2026-11-23、概要にリンクが無いとして審査が止まった（`docs/store/app-store-review.md` 5章） |
| App Store | App のプライバシー | 位置情報の分：「おおよその位置情報」を「アプリの機能」で収集・ユーザーに紐づけない（サーバーは区画と利用者を結びつけて保存しない）・トラッキングに使わない。正確な位置情報は収集しない。ほかの項目（メールアドレス・写真など）は、プライバシーポリシーの第2項にあわせて入れる |
| Google Play | データ セーフティ | `docs/store/play-location-declaration.md` の3章 |
| Google Play | 位置情報の権限 | `docs/store/play-location-declaration.md` の1章・2章 |
| 両方 | カテゴリ | **決定（2026-11-21）**：App Store はプライマリ「ライフスタイル」・セカンダリ「ファイナンス」、Google Play は「自動車・乗り物」。App Store には自動車の区分が無いため、カーライフとして「ライフスタイル」を主にし、家計簿・維持費・確定申告の面を「ファイナンス」で補う（主を「ファイナンス」にすると、銀行・家計簿の専業アプリと並び、オイル交換・期限という強みが伝わりにくい） |
