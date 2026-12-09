# 家族での共有の設計案（開発構想 7章）

2026-12-08 作成。**2026-12-08 にこの案のとおり実装した**（社内資料/要確認一覧.md 147。マイグレーション `20261208000143_family_sharing.sql`、`src/app/family/`、`src/lib/data/family.ts`）。

案から変えたところ：
- 招待コードは**8文字**（運営スタッフの招待コードと同じ、I・O・0・1 を除く英数字）にした。6桁の数字は推測されやすいため。24時間・1回だけ有効は案のとおり
- 課金は決まっていないため、**仮に無料**（複数台プランが無くても共有できる）にした。共有されたクルマは家族の側の台数に数えない
- 通知：「通知を受け取る」にしたメンバーにも、期限・オイル・消耗品・納車記念日・走行距離の節目を送る（`notify-dispatch`）。誕生日は持ち主本人だけ

## やりたいこと

- 1台のクルマを、家族（別のアカウント）が**見る**・**記録する**
- クルマの持ち主（オーナー）は1人。招待・権限の変更・共有の解除・クルマを手放す・削除はオーナーだけ
- 家族は自分のアカウントのまま、共有されたクルマを「クルマの切り替え」に出して使う

## 決めた方針（案）

| 項目 | 案 | 理由 |
| --- | --- | --- |
| 権限 | `viewer`（見るだけ）・`editor`（記録の追加・自分が入れた記録の修正・削除） | 見るだけと記録する、の2つで足りる。車両の設定・期限・周期の変更はオーナーだけ |
| 招待 | オーナーが6桁の招待コード（24時間・1回だけ有効）を作り、家族がアプリで入れる | メールアドレスを集めない。運営スタッフの招待コード（#86）と同じ形 |
| 人数 | 1台につきオーナーのほか4人まで（**仮**） | |
| 課金 | 共有は**複数台プランの特典**にする案と、無料にする案がある（**決めること**）。家族の側は、共有されたクルマを台数の上限に数えない | |
| 記録の持ち主 | 記録の `user_id` は今までどおり**車両のオーナー**にする。だれが入れたかは新しい列 `created_by` に持つ | 外部キー `(vehicle_id, user_id) → vehicles` とアカウント削除の連鎖を変えずに済む |
| 通知 | 期限・オイルなどの通知は、`notify` を選んだメンバーにも送る（既定はオーナーだけ） | |
| 個人情報 | 車検証の記載内容（所有者・使用者の氏名・住所、`vehicle_certificates`）、写真のうち車検証、決まった支出のローン、確定申告のまとめは**共有しない**（オーナーだけ） | 家族でも、名義や仕事の経費は見せたくないことがある |
| 手放す・アカウント削除 | オーナーが手放したら共有は終わる（家族からは見えなくなる）。オーナーがアカウントを削除したら、記録ごと消える（今と同じ）。家族のアカウント削除では、家族が入れた記録は**消さずに残す**（`created_by` を null にする） | |

## DB

```sql
create table public.vehicle_members (
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  notify boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (vehicle_id, user_id)
);

create table public.vehicle_invites (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  code_hash text not null,            -- コードそのものは持たない
  role text not null check (role in ('viewer', 'editor')),
  expires_at timestamptz not null,
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- 記録の表（oil_changes・expenses・wear_checks・odometer_readings・meter_replacements・
-- consumable_records・tire_storages）に、だれが入れたか
alter table public.oil_changes add column created_by uuid default auth.uid() references auth.users (id) on delete set null;
-- …ほかの表も同じ
```

### 権限を調べる関数（RLS から呼ぶ）

```sql
-- 見られるか：オーナー、またはメンバー（手放していない・休止していないクルマ）
create function public.can_view_vehicle(p_vehicle_id uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vehicles v where v.id = p_vehicle_id and v.user_id = (select auth.uid()))
      or exists (select 1 from public.vehicle_members m join public.vehicles v on v.id = m.vehicle_id
                  where m.vehicle_id = p_vehicle_id and m.user_id = (select auth.uid())
                    and v.status = 'active' and v.plan_suspended_at is null);
$$;
-- 記録できるか：オーナー、または editor
create function public.can_edit_vehicle(p_vehicle_id uuid) returns boolean …;
```

- `security definer` の関数は `vehicle_members` を RLS を通さずに読むので、**関数の中で必ず `auth.uid()` で絞る**。`revoke execute … from anon` もする（20261208000001 と同じ考え方）

### RLS の書き換え（表ごと）

| 表 | 読む | 足す | 直す・消す |
| --- | --- | --- | --- |
| vehicles | オーナー・メンバー（メンバーは見るだけ） | オーナー | オーナー |
| oil_changes・expenses・wear_checks・odometer_readings・meter_replacements・consumable_records・tire_storages | `can_view_vehicle` | `can_edit_vehicle`。`user_id` は**トリガーで車両のオーナーに置き換える**（家族が自分の ID を入れて、外部キーで失敗しないように） | オーナー、または `created_by = auth.uid()` の editor。Ledra から来た記録は今までどおりだれも直せない |
| deadlines・consumable_settings | `can_view_vehicle` | オーナー | オーナー |
| notification_log | オーナー・`notify` のメンバー（自分あての分だけ） | サーバー | サーバー |
| vehicle_certificates・recurring_expenses・recurring_expense_occurrences・ledra_links | オーナーだけ（今のまま） | — | — |
| storage（vehicle-photos） | オーナー・メンバー（愛車の写真だけ。パスに vehicle_id を入れているので、関数で調べる） | オーナー | オーナー |
| vehicle_members | オーナー・本人 | 招待コードを入れる RPC（`accept_vehicle_invite`）だけ | オーナー（外す・権限を変える）・本人（抜ける） |
| vehicle_invites | オーナー | オーナー（RPC `create_vehicle_invite` でコードを作り、ハッシュだけ保存） | オーナー（取り消す） |

- 既存の `ensure_vehicle_active`・`guard_vehicle_release`・`enforce_vehicle_limit` は、`current_user = 'authenticated'` と車両の状態で判断しているので、そのまま使える。`enforce_vehicle_limit` はオーナーの台数だけを数える（今のまま）
- ビュー `odometer_points` は `security_invoker` なので、元の表の RLS がそのまま効く
- 試験（`tests/rls/rls.test.ts`）に、「viewer は足せない」「editor は他人の入れた記録を直せない」「共有を外したら見えない」「手放したら見えない」「車検証は家族から見えない」「招待コードは1回・24時間だけ」を足す

## アプリ

- 「クルマの切り替え・追加」に、共有されたクルマを「家族から共有」として出す（`useVehicles` の取得を `user_id = 自分` から「見られるクルマ」に変える。今は RLS が本人だけに絞っているので、取得の条件はそのままでも RLS で広がる点に注意）
- 「設定 → 家族で共有」：招待コードを作る・メンバーの一覧・権限の変更・外す。家族の側は「共有をやめる」
- 記録の一覧に「入れた人」を出す（自分以外が入れたとき）
- 共有されたクルマでは、車両の設定・期限・車検証・決まった支出・確定申告のまとめの入口を出さない
- エラーコード：招待コードが違う・期限切れ・人数の上限・オーナーだけができる操作、を新しく作る

## プライバシーポリシー

- 家族に共有したとき、そのクルマの記録・維持費・写真が家族から見えること、共有しない情報（車検証の名義・住所など）、共有の解除のしかたを書く

## 決めること

1. 共有を複数台プランの特典にするか、無料にするか
2. 1台あたりの人数（仮に4人）
3. 家族が入れた記録の金額を、オーナーの維持費・確定申告のまとめにそのまま入れてよいか
4. 家族への通知（期限・オイル）の既定をオフにしてよいか
