# パスキーの設計案（開発構想 8章）

2026-12-08 作成。**2026-12-09 に試験版を実装した**（運営スタッフだけ。社内資料/要確認一覧.md 146）。

## 2026-12-09 の実装

> **RP ID は `www.holy-inc.jp` に変えた（2026-12-09）**。はじめ `holy-inc.jp` にしたが、`holy-inc.jp` は `www.holy-inc.jp` へ転送されていて、Google の Digital Asset Links の確認で「転送は許されない」と出た（Apple も転送を追わない）。まだ誰もパスキーを登録していないので、影響なく変えられた。Supabase は RP ID `www.holy-inc.jp`、Origins `https://www.holy-inc.jp,android:apk-key-hash:kXLSnfjnqRZIA92g6o79NeLi7VOUdJUv_6mnknPOjqM,android:apk-key-hash:pScLlb1lgzOUn1YSy-yojTMKTlL6dc6ZXdMIVAU8_PA`（Play のアプリ署名鍵・EAS のアップロード鍵）。以下の `holy-inc.jp` は読み替える

- 決めたこと：RP ID は `holy-inc.jp`。ベータのまま入れ、運営スタッフだけで試してから全員に出す。部品は `react-native-passkeys`（0.4.2。組み立て済みの部品を含まず、ソースから組み立てるので `scripts/check-ios-prebuilds.sh` の対象外）
- アプリ：`src/lib/passkey.ts`（登録・ログイン・一覧・削除）、`src/lib/passkey-errors.ts`（IJ-AUTH-003〜007）、設定 → 運営メニュー →「パスキー（試験中）」（`src/app/settings/passkeys.tsx`）、ログインの画面の「パスキーでログイン」（**この端末で登録したことがあるときだけ**出す）、`app.json` の `ios.associatedDomains: ["webcredentials:holy-inc.jp"]`
- ホームページ：holy-auto/holy-inc のブランチ `claude/ijilog-passkey`（`public/.well-known/apple-app-site-association`・`assetlinks.json`、`vercel.json` で `/.well-known/` を書き換えから外す）
- **残っている作業（人が行う）**
  1. Supabase のダッシュボード → Authentication → Passkeys をオンにし、Relying Party Display Name「イジログ」、ID `holy-inc.jp`、Origins `https://holy-inc.jp,android:apk-key-hash:pScLlb1lgzOUn1YSy-yojTMKTlL6dc6ZXdMIVAU8_PA`（＋ Play のアプリ署名鍵の分）を入れる。今は `passkey_disabled`
  2. holy-inc のブランチをマージして公開し、`https://holy-inc.jp/.well-known/apple-app-site-association` が**リダイレクトせずに**返ることを確かめる（Apple はリダイレクトを追わない。`holy-inc.jp` を `www` へ転送している場合は、RP ID を決め直す必要がある）
  3. Google Play Console → アプリの完全性 → アプリ署名 の「アプリ署名鍵」の SHA-256 を、`assetlinks.json` と Supabase の Origins（base64url）に足す
  4. ストア用ビルド（ネイティブの部品と Associated Domains が増えるため）

## 結論

- **技術的には使える見込み**。Supabase Auth は 2026-05 にパスキーをベータで出し、アプリが使っている `@supabase/supabase-js` 2.118 には、パスキーのサインイン・登録の API（`auth.signInWithPasskey()`・`auth.registerPasskey()`）と、その下の層の `auth.passkey.startAuthentication()`・`verifyAuthentication()`・`startRegistration()`・`verifyRegistration()` が入っている（`node_modules/@supabase/auth-js/dist/module/lib/types.d.ts` で確かめた）。本番の DB にも WebAuthn の表がある
- ただし、`signInWithPasskey()` はブラウザの `navigator.credentials` を使うため、**React Native ではそのままでは動かない**。端末のパスキー（iOS の AuthenticationServices・Android の Credential Manager）を呼ぶネイティブの部品が要る
- Expo の公式のパスキーの部品は見つからなかった。代表的なものは `react-native-passkeys`（0.4.2、Expo モジュール、peerDependencies は `expo >= 53`）。**SDK 58 で動くかは確かめられていない**（この開発環境から docs.expo.dev を開けず、ライブラリの SDK 58 での動作報告も見つからなかった）
- さらに、**RP ID のドメイン（例：holy-inc.jp）に、iOS の apple-app-site-association と Android の assetlinks.json を置く**必要があり、別のリポジトリ（holy-auto/holy-inc）の作業と、Supabase の認証の設定（RP ID・origins）の変更が要る
- そのため今回は入れず、下の手順で、開発用のビルドで試してから入れるのがよい

## 入れるときの形

### 役割

- **ログインの方式を増やす**（Apple でサインイン・メールのコードに加えて）。パスワードは使わない今の方針のまま
- **復旧の方式**：端末を替えたとき、iCloud キーチェーン・Google パスワードマネージャーで同期されたパスキーでログインできる。パスキーが無い端末では、今までどおりメールのコードで入り、入ったあとにパスキーを登録してもらう
- アプリのロック（`src/lib/app-lock.ts`、端末の顔・指紋）とは別のもの。ロックは端末の中だけ、パスキーはアカウントのログイン

### 流れ（ネイティブの部品 + Supabase の下の層の API）

```
登録（ログイン済み）
  supabase.auth.passkey.startRegistration()      → { challenge_id, options }
  react-native-passkeys の create(options)        → 端末がパスキーを作る（顔・指紋）
  supabase.auth.passkey.verifyRegistration({ challengeId, credential })

ログイン
  supabase.auth.passkey.startAuthentication()    → { challenge_id, options }
  react-native-passkeys の get(options)           → 端末がパスキーで署名
  supabase.auth.passkey.verifyAuthentication({ challengeId, credential }) → セッション
```

- 画面：ログインの画面に「パスキーでログイン」、「設定 → アカウント」に「パスキー」（登録・一覧・名前の変更・削除。`auth.passkey` の一覧・更新・削除の API を使う）
- エラー：端末が対応していない・取り消した・チャレンジの期限切れ（5分）に、それぞれ新しいエラーコード（`IJ-AUTH-0xx`）を作る

### 設定すること

| どこ | 何を |
| --- | --- |
| Supabase（本番 ympxgzyvjujnfuoyhilu）の Auth の設定 | WebAuthn の RP ID（例：`holy-inc.jp`）・RP の名前・origins（iOS は `https://holy-inc.jp`、Android は `android:apk-key-hash:<署名の SHA-256>`）。**RP ID は一度使い始めたら変えない** |
| holy-auto/holy-inc（ホームページ） | `/.well-known/apple-app-site-association` に `webcredentials.apps: ["<TeamID>.app.ijilog"]`、`/.well-known/assetlinks.json` に `app.ijilog` と署名の SHA-256（Play アプリ署名の鍵とアップロード鍵の両方） |
| `app.json` | `ios.associatedDomains: ["webcredentials:holy-inc.jp"]`。Android は compileSdk 34 以上（`expo-build-properties`） |
| 依存 | `npx expo install react-native-passkeys`（ネイティブの部品なので**ストア用の新しいビルドが要る**） |

### 試す順番

1. development build（`eas build --profile development`）に部品を入れ、SDK 58 で登録・ログインが動くか確かめる
2. 本番の RP ID を決めて設定する（ドメインを変えると、それまでのパスキーが使えなくなる）
3. 一部の利用者（スタッフ）で試してから、ログインの画面に出す

## 決めること

1. RP ID にするドメイン（`holy-inc.jp` か、イジログ用のサブドメインか）
2. ベータの機能（API が変わることがある）を本番で使い始めるか、正式版を待つか
3. `react-native-passkeys`（第三者のライブラリ）を使うか
