# セットアップと配布の手順

アカウント（Apple Developer、Google Play Console、Supabase、Expo）は株式会社HOLY 名義で作り、
将来たにぐち自動車へ移管できるよう、すべてイジログ専用にします（Ledra と共有しない）。

## 1. Supabase（イジログ専用の組織・プロジェクト）

1. 専用の組織とプロジェクトを作る（リージョンは東京）
2. マイグレーションを適用する
   ```sh
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```
3. 認証の設定（Authentication → Providers）
   - **Email**：確認コード（OTP）でログインする。メールテンプレート「Magic Link」の本文に `{{ .Token }}` を入れ、6桁のコードが届くようにする
   - **Apple**：Services ID・Key を登録。iPhone は端末のサインイン（ID トークン）、Android はブラウザ経由
   - **Google**：OAuth クライアントを登録
   - Redirect URLs に `ijilog://auth/callback` を追加
4. Edge Functions をデプロイし、secrets を設定する
   ```sh
   npx supabase functions deploy
   npx supabase secrets set LEDRA_API_BASE_URL=... LEDRA_API_KEY=... CRON_SECRET=... EXPO_ACCESS_TOKEN=... ANTHROPIC_API_KEY=...
   ```
   - `ANTHROPIC_API_KEY` は「写真で入力」（`read-record-photo`）で使う。イジログ専用の Claude API キーを発行する
5. 定期実行を登録する：拡張 `pg_cron`・`pg_net` を有効にし、Vault に `project_url`・`cron_secret` を登録してから `supabase/cron.example.sql` を実行
   - Ledra 取得：毎時（`ledra-sync`）
   - 事前通知：毎日 UTC 0:00 = 日本時間 9:00（`notify-dispatch`）
   - お知らせのプッシュ通知：10分ごと（`announce-dispatch`。掲載の申し込みのスタッフへの通知も兼ねる）
   - 複数台プランの定期購入の照合：毎日 UTC 19:17 = 日本時間 4:17（`billing-reconcile`。6章）

## 2. Expo / EAS（イジログ専用のプロジェクト）

1. `npx eas-cli@latest init` でプロジェクトを作り、`app.json` の `extra.eas.projectId` に入る ID を確認する
2. アプリID は `app.ijilog`（iOS のバンドルID・Android のパッケージ名。公開後は変更できない）
3. 環境変数（EAS の Environment variables）に `.env.example` の `EXPO_PUBLIC_*` を設定する
4. プッシュ通知の資格情報：iOS は APNs キー、Android は FCM v1 のサービスアカウントキーを EAS に登録する。Android は加えて、Firebase の `google-services.json` をリポジトリに置き、`app.json` の `android.googleServicesFile` に書く（無いと Android の端末が通知の宛先を作れない。2027-01-01 時点で未設定、社内資料/要確認一覧.md 187）
5. 開発ビルド：`npx eas-cli@latest build --profile development`
   - 音声入力（`expo-speech-recognition`）・位置情報・端末での写真の読み取り（`modules/ijilog-ocr`）はネイティブモジュールを使うため、Expo Go では動かない（音声入力は「使えません」と案内し、写真はサーバーでの読み取りだけになる）。開発ビルドで確かめる
   - Android の端末での読み取りは、Google Play 開発者サービスが日本語の文字認識モデルを取得してから使える（インストール直後に取得を始める。取得前はサーバーでの読み取りに回る）

## 3. 限定配布（TestFlight・Google Play 内部テスト）

```sh
./scripts/release-build.sh   # iOS・Android をビルドし、TestFlight と内部テストへそのまま提出（ios / android だけも可）
```

ネイティブの部品（`expo-*` など）を足したり版を上げたりしたときは、ビルドの前に `npm run check:ios-prebuilds` を流す。組み立て済みの部品が土台（expo-modules-core）より新しい版に合わせて作られていると、iPhone のアプリは起動した瞬間に落ちる（2026-12-09、expo-print 58.0.9 で起きた。`docs/error-codes.md`）。部品は `npx expo install` で入れ、SDK に合う版にする。
`release-build.sh` も iPhone を含むときはこれを流す（llvm-nm が無い Windows などでは確かめずに進むので、CI が通っていることを確かめておく）。

すでにできたビルドを提出し直すとき：

```sh
npx eas-cli@latest submit --profile production --platform ios --latest      # TestFlight
npx eas-cli@latest submit --profile production --platform android --latest  # 内部テスト（track: internal）
```

#### Android を自動で提出するための準備（最初の1回だけ）

EAS が Google Play に提出するには、Google Play のサービスアカウントの鍵（JSON）を EAS に登録しておく。鍵はリポジトリに入れない。

1. Google Cloud コンソールで、Play Console に紐づけるプロジェクトを選び、「Google Play Android Developer API」を有効にする
2. 「IAM と管理 → サービスアカウント」でサービスアカウント（例：`eas-submit`）を作り、「鍵 → 鍵を追加 → JSON」で鍵をダウンロードする
3. Play Console の「ユーザーと権限 → 新しいユーザーを招待」で、サービスアカウントのメールアドレスを招待し、イジログ（`app.ijilog`）に
   「テスト トラックへのリリース」（とアプリの情報の閲覧）の権限を付ける
4. expo.dev の cartrust / carkeibo →「Credentials → Android → app.ijilog → Google Service Account Key for Play Store Submissions」に鍵の JSON をアップロードする
   （または `npx eas-cli@latest credentials --platform android` → production → Google Service Account → Upload）
5. 最初の1回だけは、Play Console に AAB を手でアップロードしてあること（Google の API が、まだリリースの無いアプリには提出させないため）

- ストア上の販売元は HOLY と表示されるため、アプリ名・概要でたにぐち自動車のアプリであることが分かるようにする（`app.json` の `description`、App Store の概要・Google Play の説明）
- 利用規約・プライバシーポリシー（名義はたにぐち自動車、HOLY は開発・管理の委託先）の URL を、アプリ（`EXPO_PUBLIC_TERMS_URL` / `EXPO_PUBLIC_PRIVACY_URL`）とストアの両方に設定する

### 画面や計算の修正だけを配る（EAS Update）

JavaScript・画像だけの修正は、ストアの審査を通さずに配れます。端末はアプリを開いたときに更新を取りに行き、次に開いたときから新しい版になります。

```sh
./scripts/publish-update.sh "変更の内容"            # 本番に配る（eas update を直接実行しない）
DRY_RUN=1 ./scripts/publish-update.sh "変更の内容"  # 書き出しと接続先の確認だけ
```

- **配るときはスクリプトを使う**：スクリプトは接続先をイジログに固定して書き出し、中身にほかの Supabase が入っていないことを確かめてから配る。
  以前は Expo のアカウント（cartrust）に Ledra 用の共有の環境変数（`EXPO_PUBLIC_SUPABASE_URL` など）があり、`eas update` を直接実行すると
  Ledra の Supabase に向いた版が配られることがあった（2026-10-29 に起き、ログインできなくなった）。共有の環境変数は 2026-11-20 に削除したが、
  間違った接続先の版を配らないための確認として、引き続きスクリプトを使う
- EAS の環境変数はイジログのプロジェクトのものだけ（production・preview・development のどれにも `EXPO_PUBLIC_SUPABASE_URL`・`EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`・`EXPO_PUBLIC_PRIVACY_URL`・`EXPO_PUBLIC_TERMS_URL`）。
  アカウントの共有の環境変数は置かない（同じアカウントのほかのアプリの値が混ざるため）
- ビルド（`eas build`）は、念のため `eas.json` の production と preview にも接続先を書いて固定している

- ビルドの種類（`eas.json` の `development` / `preview` / `production`）ごとに、同じ名前の channel の更新を受け取る
- 更新を受け取れるのは `expo-updates` を入れた後のビルドだけ。それより前に配ったビルドには届かない
- `runtimeVersion` は `fingerprint`。ネイティブのライブラリや `app.json` を変えるとこの値が変わり、古いビルドには配られなくなる（作り直したビルドにだけ届く）。ネイティブ部分が合わない更新を配ってアプリが落ちるのを防ぐため
- `app.json` を変えたときや、ネイティブのライブラリを足したときは EAS Update ではなくビルドを作り直す
- 改行は `.gitattributes` で LF にそろえている。Windows の Git が CRLF に変えて取り込むと指紋が変わり、そのビルドに EAS Update が届かなくなる（2026-12-09、Windows で作った iOS ビルド29で起きた）。ビルドと配る環境の指紋は `npx eas-cli@latest fingerprint:compare --build-id <ビルドのID>` で比べられる

## 4. 通知の試験（完成の条件「5.4 の通知がタイミングどおりにテスト端末へ届く」）

`notify-dispatch` は日付を指定して実行できます（`CRON_SECRET` が必要）。

```sh
# 送らずに内容だけ確認
curl -X POST "$SUPABASE_URL/functions/v1/notify-dispatch" \
  -H "x-cron-secret: $CRON_SECRET" -H 'content-type: application/json' \
  -d '{"today":"2026-11-01","userId":"<テスト利用者のID>","dryRun":true}'

# 実際にテスト端末へ送る
curl -X POST "$SUPABASE_URL/functions/v1/notify-dispatch" \
  -H "x-cron-secret: $CRON_SECRET" -H 'content-type: application/json' \
  -d '{"today":"2026-11-01","userId":"<テスト利用者のID>"}'
```

同じ段階の通知は `notification_log` に記録され、二度は送られません。やり直す場合はその利用者の `notification_log` を削除してください。

## 5. 整備工場の掲載（送客）

利用者からは掲載中の店舗だけが見えます。掲載店は、運営スタッフ（7章で登録した人）がアプリの「設定 → 運営メニュー」から扱います。

### 掲載店の管理（2026-12-05 追加）

「運営メニュー → 掲載店の管理」で、すべての掲載店（非公開・掲載前・掲載終了を含む）と、今月・先月の送客の数（詳細の表示・ルート検索・電話・Webサイトを開いた回数と人数）を見られます。掲載店への報告と、掲載料の根拠に使います。

- 「新しい掲載店を登録する」：たにぐち自動車の自社の店舗や、契約済みの整備工場をアプリから登録する。種類は「たにぐち自動車の店舗」（広告ではない。「PR」を付けない）と「宣伝広告」（掲載料をいただく。「PR・広告」と表示）から選ぶ
- 位置は、Google マップで店舗を長押しすると出る「緯度, 経度」を貼り付ける（「住所で地図を開く」「位置を地図で確かめる」で確かめられる）
- 掲載をやめるときは「公開する」をオフにするか、掲載の終了日を入れる。送客の記録が消えないよう、削除はできない
- 編集は HOLY・たにぐち自動車のどちらのスタッフもできる（2026-12-07 決定）

### アプリからの申し込み（2026-12-05 追加）

掲載は宣伝広告として扱い、たにぐち自動車が掲載料をいただきます（掲載の期間ごとの前払い。たにぐち自動車の自社の店舗を除く）。

1. 整備工場の方が、ログインしたアカウントで「整備工場」タブの一番下の「掲載を申し込む」から申し込む（店舗の情報・ご担当者の連絡先。店舗の位置は受け取らない。2026-12-07 に「現在地を使う」を外した）。審査中の申し込みは1人1件まで
2. 運営スタッフ全員の端末に「整備工場の掲載の申し込みが届きました」のプッシュ通知が届く（`announce-dispatch` が10分ごとに、まだ知らせていない申し込みを1回だけ知らせる。通知を押すと審査の画面が開く）。「運営メニュー → 整備工場の掲載の申し込み」で内容を確かめ、ご担当者に連絡する（掲載料・条件）
3. 「承認して掲載店に登録する」で `shops` に登録する。店舗の位置は、Google マップで店舗を長押しして出る「緯度, 経度」を貼り付ける（「住所で地図を開く」で探せる）。「公開する」をオンにすると掲載期間中に利用者の画面に出る（オフなら登録だけ。掲載料のお支払いを確かめてから公開する）
4. 見送るときは「今回は見送る」。「申し込んだ方への連絡」に書いた文は、承認・見送りのどちらでも申し込んだ方の画面に出る

承認したあとの内容の変更・公開の切り替え・掲載の終了は、「掲載店の管理」で行います。

### SQL で直接登録する（アプリが使えないとき）

ふだんは「掲載店の管理」を使います。アプリが使えないときは、Supabase の SQL エディタ（service_role）で登録できます。

```sql
insert into public.shops (name, address, phone, latitude, longitude, business_hours, services, is_published, listing_starts_on, listing_ends_on, display_priority, listing_kind)
values ('株式会社たにぐち自動車', '（住所）', '0000-00-0000', 35.0000, 135.0000, '9:00〜18:00（日曜定休）',
        array['オイル交換', '車検', '一般整備'], true, '2026-11-01', null, 100, 'own');
```

- `listing_kind`：たにぐち自動車の自社の店舗は `'own'`（広告ではないので「PR」を付けない）。競合他社などの整備工場は `'ad'`（既定）で、**宣伝広告として掲載料をいただき**、一覧・詳細に「PR・広告」と出す（2026-12-05 決定）。アプリからの申し込みを承認した店舗は `'ad'` になる

- 緯度・経度は Google マップで店舗を長押しすると表示される値を使う
- 掲載を止めるときは `is_published = false`、契約の終わりは `listing_ends_on` に入れる
- 送客の実績（掲載店への報告用。ふだんは「掲載店の管理」で見られる）：

```sql
select s.name, r.action, count(*) as times, count(distinct r.user_id) as users
  from public.shop_referrals r join public.shops s on s.id = r.shop_id
 where r.created_at >= date_trunc('month', now() at time zone 'Asia/Tokyo')
 group by s.name, r.action order by s.name, r.action;
```

## 6. 複数台プラン（アプリ内課金）

無料プランは2台まで、3台目からは複数台プランが必要です（2026-12-09 に無料プランを1台から2台へ）。App Store / Google Play のアプリ内課金で申し込み、購入の確認はサーバー（Edge Functions）が自前で行います（外部の課金サービスは使わない）。

- 購入の流れ：アプリで購入 → `billing-verify` がストアの API に状態をたずねて `billing_purchases` に記録 → アプリが購入を完了にする
- 更新・解約・返金：ストアからの通知を `billing-notify` が受け取り、ストアの API で状態を取り直す。通知の取りこぼしは `billing-reconcile`（毎日）で補う
- プランは記録の「使える期限（`entitled_until`）」から毎回求める（`effective_plan`）。期限を過ぎれば、通知が届かなくても無料プランに戻る
- 解約後に上限を超えたら、アプリが「残すクルマを選ぶ」画面を出す。選ばなかったクルマは休止（`vehicles.plan_suspended_at`）になり、記録・お知らせ・Ledra 連携の対象外になる（データは消さない）
- 再契約すると、休止から90日以内のクルマは自動で戻る。90日を過ぎたものは、復旧の事務手数料（1回限りの購入）も要る。Ledra 連携は取り込みの位置を進めずに止めているので、戻すと止まっていた間の記録を取り込む

### ストアに登録する商品

App Store Connect と Google Play Console で、**同じ商品ID** を使う（`supabase/functions/_shared/domain/billing.ts`）。料金は仮の値（`社内資料/要確認一覧.md` 30）。

| 商品ID | 種類 | 料金（仮） |
| --- | --- | --- |
| `ijilog_plus_monthly` | 自動更新の定期購入（1か月）。Google Play は基本プランを1つ（自動更新・1か月）作る | 月額500円（税込） |
| `ijilog_restore_fee` | App Store は「消耗型」、Google Play は「1回限りのアイテム」 | 1,000円（税込） |

- App Store Connect：先に「有料 App 契約」を結び、銀行口座・税務情報を登録する。定期購入はサブスクリプショングループ「複数台プラン」を作ってその中に置く。審査用のスクリーンショットと説明も要る
- Google Play Console：収益化の設定（お支払いプロファイル）を済ませる

### サーバーの鍵と通知の設定

1. **App Store Server API の鍵**：App Store Connect → ユーザとアクセス → 統合 → 「アプリ内課金」でキーを作り、.p8 ファイルを保存する（再ダウンロードできない）
2. **Google Play の権限**：EAS Submit と同じサービスアカウントに、Play Console の「ユーザーと権限」で「財務データ、注文、解約アンケートの回答を表示」と「注文と定期購入の管理」を追加する
3. secrets を設定する
   ```sh
   npx supabase secrets set \
     APPLE_BUNDLE_ID=app.ijilog \
     APPLE_IAP_ISSUER_ID=<発行者ID> APPLE_IAP_KEY_ID=<キーID> APPLE_IAP_PRIVATE_KEY="$(cat SubscriptionKey_XXXX.p8)" \
     GOOGLE_PLAY_PACKAGE_NAME=app.ijilog GOOGLE_PLAY_SERVICE_ACCOUNT_JSON="$(cat service-account.json)" \
     BILLING_NOTIFY_SECRET=<長い乱数>
   ```
   鍵のファイルは設定したら手元から消す
4. **App Store の通知**：App Store Connect → アプリ → App 情報 → 「App Store サーバー通知」の本番・サンドボックスの両方に、次の URL（バージョン2）を入れる
   `https://<project-ref>.supabase.co/functions/v1/billing-notify?source=apple&key=<BILLING_NOTIFY_SECRET>`
5. **Google Play の通知**：サービスアカウントと同じ Google Cloud のプロジェクトで Pub/Sub のトピックを作り、`google-play-developer-notifications@system.gserviceaccount.com` にパブリッシャーの権限を付ける。そのトピックに push のサブスクリプションを作り、エンドポイントを
   `https://<project-ref>.supabase.co/functions/v1/billing-notify?source=google&key=<BILLING_NOTIFY_SECRET>` にする。Play Console → 収益化のセットアップ → 「リアルタイム デベロッパー通知」にトピック名を入れ、「テスト通知を送信」で届くことを確かめる
6. 定期実行：`supabase/cron.example.sql` の `billing-reconcile-daily` を登録する

### 試験

- iOS：TestFlight（サンドボックス）で購入すると、`billing_purchases.environment = 'sandbox'` で記録される。サンドボックスでは1か月の定期購入が5分で更新される
- Android：Play Console の「ライセンス テスト」にテスト用の Google アカウントを登録し、内部テストのビルドで購入する
- 課金を使わずに複数台プランにするとき（運営・試験用）：
  ```sql
  update public.profiles set plan = 'plus' where id = '<利用者のID>';
  ```

## 7. お知らせ・スポンサー広告（運営スタッフ）

お知らせ（アップデート・修正のお知らせ／たにぐち自動車の最新情報）とスポンサー広告は、
運営スタッフがアプリの「設定 → 運営メニュー」から登録します。Google などの外部の広告サービスは使いません。

### スタッフの登録

ふだんは、アプリの「設定 → 運営メニュー → 運営スタッフの管理」から招待コードで登録します（2026-12-08 決定）。

1. 運営スタッフが「招待コードを作る」で、所属と運営メニューに出す名前を入れてコードを作り、メッセージなどで相手に送る
2. 相手はアプリにログインし、クルマの初回登録まで済ませてから（設定画面を開くため）、
   「設定 → 運営スタッフの招待コードを入れる」でコードを入れる
3. 設定に「運営メニュー」が出る（出ないときはアプリを終了して開き直す）

- コードは7日間・1回だけ使える。使われる前なら「取り消す」で使えなくできる
- 追加・解除できるのは、HOLY のスタッフは両社、たにぐち自動車のスタッフはたにぐち自動車だけ
- 自分では外せない（誰も運営メニューに入れなくなるのを防ぐため）。外すときはほかのスタッフが行う
- 所属を変えるときは、一度外してから新しい招待コードを渡す

最初の1人を登録するとき、最後の1人を外すときは、SQL エディタ（service_role）で行います。
Apple でログインした人はメールアドレスが非公開（`…@privaterelay.appleid.com`）になるので、ログインした日時や登録した車で探します。

```sql
-- 利用者の ID を調べる（メールアドレス、または最後にログインした日時で）
select id, email, last_sign_in_at from auth.users order by last_sign_in_at desc nulls last limit 10;

insert into public.staff_members (user_id, org, display_name)
values ('<利用者のID>', 'taniguchi', '店長');   -- org は 'holy' または 'taniguchi'

-- 外すとき
delete from public.staff_members where user_id = '<利用者のID>';
```

| | HOLY | たにぐち自動車 |
| --- | --- | --- |
| アップデート・修正のお知らせ | 書ける | — |
| たにぐち自動車の最新情報 | 代わりに書ける | 書ける |
| スポンサー広告 | すべて編集できる | 自社が管理する広告を編集できる（他社の広告は見るだけ） |
| 表示・タップの数 | すべて | 自社が管理する広告の分 |
| 運営スタッフの追加・解除 | 両社 | たにぐち自動車だけ |

### お知らせの配信

- 「公開する」をオンにすると、公開の日時からホームとお知らせの一覧に出る（日時を先にすれば予約になる）
- 「プッシュ通知も送る」をオンにすると、公開の日時から10分以内に1回だけ送る（`announce-dispatch`）
  - アップデート・修正のお知らせ：通知を許可しているすべての利用者
  - たにぐち自動車の最新情報：アプリで「受け取る」を選んだ利用者だけ（既定は受け取らない）
- EAS Update で修正を配ったときは、アプリが自動で取り込み、ホームに「アプリの修正が届きました（再起動して反映する）」を出す。
  何を直したかを知らせたいときは、あわせて「アップデート・修正のお知らせ」を出す

送る前に、送り先の数だけ確かめられます。

```sh
curl -X POST "$SUPABASE_URL/functions/v1/announce-dispatch" \
  -H "x-cron-secret: $CRON_SECRET" -H 'content-type: application/json' -d '{"dryRun":true}'
```

### 広告の掲載

- 出す場所：ホーム（期限の一覧の下）、維持費（一番下）、整備工場（一覧の下）。どの場所でも「PR」と広告主の名前を必ず出す
- 同じ場所に複数の広告があるときは、表示の重みに比例した割合で出す。画面を開くたびに選び直す
- 画像は横2：縦1に切り抜き、公開バケット `sponsor-images` に置く（URL を知っていれば誰でも見られるため、広告に出せる画像だけを使う）
- 表示・タップの数は「スポンサー広告の管理」で月ごとに見られる（同じ起動のあいだに同じ画面で出した分は1回と数える）。広告主への報告用に SQL エディタで出す場合：

```sql
select a.sponsor_name, a.title, e.action, count(*) as times, count(distinct e.user_id) as users
  from public.sponsor_ad_events e join public.sponsor_ads a on a.id = e.ad_id
 where e.created_at >= date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo'
 group by a.sponsor_name, a.title, e.action order by a.sponsor_name, a.title, e.action;
```

## 8. たにぐち自動車への移管に備えて

- Supabase：専用の組織ごと移管できる（組織のオーナー変更）
- Expo：専用のプロジェクトをたにぐち自動車のアカウントへ移管できる
- App Store / Google Play：アプリの移管手続き（販売元が変わる）。アプリID は変わらない
- 秘密情報はイジログ専用に発行しているため、移管時に Ledra 側へ影響しない（Ledra の API キーは移管後に再発行を推奨）

## 9. アプリID の切り替え（app.carkeibo → app.ijilog、2026-10-31）

「カーケイボー」に他社の商標登録があるため、アプリ名だけでなく識別子も `ijilog` に変えた。
アプリID が変わるとストアでは別のアプリになるので、次の順で切り替えた。

**状況：完了（2026-12-02）**。1〜6 はすべて済み。iOS は TestFlight、Android は Google Play の内部テストに、
`app.ijilog` のビルドを EAS から申請できている（2026-12-01 にビルド番号 17 を両方に申請）。
4 と 6 は、このリポジトリや EAS からは確かめられないため、2026-12-02 に運営で済んでいることを確かめた。

1. **Expo**：済み（2026-10-31）。expo.dev のプロジェクトの表示名（Display name）を `ijilog` にした。
   slug（`carkeibo`）は expo.dev の URL に出るだけで利用者には見えないため、変えずに残す。
   `app.json` の `slug` と `extra.eas.projectId` もそのままなので、環境変数・プッシュ通知の送り先は引き継がれる
2. **Apple**：済み。App Store Connect に新しいアプリ（バンドルID `app.ijilog`、名前「イジログ」）を作り、
   その「Apple ID」`6829197837` を `eas.json` の `submit.production.ios.ascAppId` に入れた。
   - バンドルID と Sign in with Apple の設定は、`eas build` が Apple Developer に自動で作る
3. **Google**：済み。Google Play Console に新しいアプリ（パッケージ名 `app.ijilog`）を作り、最初の AAB を手でアップロードした。
   それ以後は EAS から内部テスト（`eas.json` の `submit.production.android.track: internal`）に申請できる。
   申請に使うサービスアカウントの鍵（`eas-submit@carkeibo.iam.gserviceaccount.com`）は EAS に登録してある
4. **Supabase**：済み（2026-12-02 確認）。Authentication → Providers → Apple の Client IDs を `app.ijilog,app.carkeibo` にし
   （古いアプリが残っている間は両方を入れる）、Redirect URLs に `ijilog://auth/callback` を追加した。
   設定が入っているかは、Supabase のダッシュボードで見るか、新しいアプリで「Appleでサインイン」（iPhone）と
   「Googleでログイン」ができるかで確かめられる
5. **配布と紹介用のリンク**：済み。TestFlight の公開リンク（`https://testflight.apple.com/join/j6YE2zFp`）と
   内部テストの参加リンクは、`src/lib/config.ts` に既定の値として入れてある（アプリの「アプリを紹介する」の QRコードに出る）。
   EAS の環境変数 `EXPO_PUBLIC_IOS_INSTALL_URL`・`EXPO_PUBLIC_ANDROID_INSTALL_URL` を入れると、そちらが優先される（今は入れていない）。
   ストアで一般公開したら、ストアのページのリンクに差し替える
6. **テスターの移行**：済み（2026-12-02 確認）。今のテスターに、新しいアプリを入れ直してもらった。同じ Apple ID・メールでログインすれば記録はそのまま残る。
   画面の色・選んでいたクルマの設定は端末に保存しているので、初めの状態に戻る。
   古いアプリ（`app.carkeibo`）の TestFlight の配布を止めたら、4 の Client IDs から `app.carkeibo` を外してよい
