# Apple Watch 版の設計

2027-01-01 の要望で作った。できることは「記録する」と「通知を受ける」の2つに絞る（仮の値は `社内資料/要確認一覧.md` の 190〜193）。

## できること

| 画面 | 内容 |
| --- | --- |
| はじめの画面 | クルマ（2台以上なら選べる）・記録する項目（給油・走行距離・オイル交換）・iPhone に保存待ちの記録 |
| 給油 | 金額（必須）・給油量・走行距離（任意）・満タン（既定オン） |
| 走行距離 | 走行距離（必須。メーターの見込みを最初に出す） |
| オイル交換 | 走行距離（必須。見込みを最初に出す）・金額（任意） |
| 送ったあと | 「記録しました」。iPhone のイジログが保存する |

日付は今日（日本時間）。ログインしていない・クルマが無いときは、iPhone のイジログで済ませるよう案内する。

通知は、iPhone のイジログの通知がそのまま Apple Watch に届く（iOS の標準の動き。iPhone がロック中のとき）。「給油しましたか？」（`data.kind == 'fuel_visit'`）を Apple Watch で押すと、給油の入力が開く。

## しくみ

```
Apple Watch（targets/watch）                    iPhone
  記録を入れる                                    modules/ijilog-watch（Swift）
   └ WatchStore.send ── sendMessage ───────────▶  WatchBridge：端末に覚える（ijilog.watch.inbox）
        （届かなければ transferUserInfo）            └ onInbox ─▶ src/lib/watch/sync.ts
                                                                 ├ parseWatchRecord（形を確かめる）
                                                                 ├ toWatchSave → saveExpense など（ふつうの記録と同じ関数）
                                                                 ├ 確かめが要れば iPhone に通知（IJ-WATCH）
                                                                 └ finishWatchRecords（保存済みの ID を覚えて消す）
  保存待ちを消す ◀── updateApplicationContext ──  { context: クルマの一覧・メーターの見込み, done: 保存済みの ID }
```

- Apple Watch はサーバーと通信せず、ログインの情報も持たない。保存は iPhone のイジログの JS が、今のログインのまま行う（RLS もそのまま効く）
- iPhone のイジログが閉じていても、`sendMessage` は iPhone のアプリを裏で起こす。届いた記録は `UserDefaults` に覚え、JS が動いたとき（起動・裏で起こされたとき・前に出たとき）に保存する
- 同じ記録は2回受け取らない（ID で照らす。保存済みの ID は最新50件を覚える）
- 通信できない・ログインが切れたときは覚えたままにして、次に保存し直す。値の誤り・権限の誤り（IJ-DB-001・003）は保存し直さない
- ログアウトしたら、Apple Watch のクルマの一覧と保存待ちの記録を消す
- メーターの見込みは iPhone が計算して渡す（`watchMeter`：今日の見込みと1日あたりの距離）。Apple Watch はそこから今日までの日数分を足すだけ

## ファイル

| 場所 | 中身 |
| --- | --- |
| `targets/watch/` | Apple Watch のアプリ（SwiftUI）。`@bacons/apple-targets` が prebuild のときに Xcode のプロジェクトに足す（`Assets.xcassets` は prebuild のたびに作るので入れない） |
| `modules/ijilog-watch/` | iPhone 側の WatchConnectivity（Expo のローカルモジュール）。起動時に `IjilogWatchAppDelegateSubscriber` が受け取りを始める |
| `src/lib/watch/records.ts` | 届いた記録の確かめ・保存の形・Apple Watch に渡す内容（React Native に依存しない。`tests/lib/watch-records.test.ts`） |
| `src/lib/watch/sync.ts` | `useWatchSync`（`src/app/_layout.tsx` で使う） |

## ビルド

- ネイティブの追加なので、ストア用のビルドが要る（Expo Go・今の development build では動かない。`isWatchAvailable` が false になり、何もしない）
- Bundle ID は `app.ijilog.watchkitapp`、watchOS 10 以降。EAS のビルドで証明書・プロビジョニングプロファイルを作る（`extra.eas.build.experimental.ios.appExtensions` に自動で入る）
- 版（`MARKETING_VERSION`）は iPhone のアプリと同じになる
