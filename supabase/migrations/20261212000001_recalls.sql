-- リコール情報の自動の取り込みと照らし合わせ（開発構想 7章、docs/recall-design.md の段階 2）。
-- 国土交通省の「リコール・改善対策の届出」の一覧（HTML）と、届け出ごとの「届出一覧表」（PDF）を、
-- Edge Function recall-import が定期的に読み取って recalls に入れる。
-- 登録したクルマの車検証（型式・車台番号）と照らし合わせ、当てはまりそうなものを画面と通知で知らせる。
-- 照らし合わせはアプリ（画面）とサーバー（notify-dispatch）で同じ計算（@domain/recalls.ts）を使う。
-- 社内資料/要確認一覧.md 143（国交省への確認・通知の出し方）

create table public.recalls (
  -- 国交省の報道発表のページの名前（例：jidosha08_hh_005913）
  id text primary key check (id ~ '^[a-z0-9_]{1,60}$'),
  -- recall = リコールの届出、improvement = 改善対策の届出
  kind text not null default 'recall' check (kind in ('recall', 'improvement')),
  -- pending = 見つけたがまだ読んでいない、parsed = 読み取れた、failed = 読み取れなかった（届出一覧表が無い・形が違う）
  status text not null default 'pending' check (status in ('pending', 'parsed', 'failed')),
  -- 届出日（報道発表の日付）。読む前は null
  notified_on date,
  -- 届出番号（例：5923、外-4244）
  notice_number text check (notice_number is null or char_length(notice_number) <= 20),
  -- 届出者（メーカー・輸入者）
  maker text check (maker is null or char_length(maker) <= 120),
  -- 報道発表の題（例：リコールの届出について（ホンダ　Rebel 1100　他））
  title text check (title is null or char_length(title) <= 200),
  -- 不具合の部位・状況・改善措置（届出一覧表の文）
  part text check (part is null or char_length(part) <= 200),
  defect text check (defect is null or char_length(defect) <= 1000),
  remedy text check (remedy is null or char_length(remedy) <= 1000),
  -- 対象の型式（例：8BL-SC83）。全角・空白を除き、英字は大文字にそろえる
  model_codes text[] not null default '{}',
  -- 対象の車台番号の範囲：[{ "frame": "SC83", "from": 1000011, "to": 1007410 }]
  vin_ranges jsonb not null default '[]'::jsonb check (jsonb_typeof(vin_ranges) = 'array'),
  -- 車台番号の範囲に出てくる車台の記号（例：SC83）。照らし合わせの絞り込みに使う
  frames text[] not null default '{}',
  source_url text not null check (char_length(source_url) <= 300),
  pdf_url text check (pdf_url is null or char_length(pdf_url) <= 300),
  -- 読み取れなかった理由（運営が確かめる）
  parse_error text check (parse_error is null or char_length(parse_error) <= 300),
  discovered_at timestamptz not null default now(),
  parsed_at timestamptz
);

create index recalls_model_codes_idx on public.recalls using gin (model_codes);
create index recalls_frames_idx on public.recalls using gin (frames);
create index recalls_pending_idx on public.recalls (status, discovered_at) where status = 'pending';
create index recalls_notified_idx on public.recalls (notified_on desc);

alter table public.recalls enable row level security;
revoke all on public.recalls from anon, authenticated;
-- 公開の情報なので、ログインした人はだれでも読める。書くのはサーバー（service_role）だけ
grant select on public.recalls to authenticated;
create policy "recalls: ログインした人が参照" on public.recalls for select to authenticated using (true);

-- クルマごとの「確かめた」の記録。対象でなかった・修理を受けたものを、画面と通知から外す
create table public.vehicle_recall_statuses (
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  recall_id text not null references public.recalls (id) on delete cascade,
  -- done = 修理を受けた、not_applicable = 対象ではなかった（メーカーのサイトで確かめた）
  status text not null check (status in ('done', 'not_applicable')),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (vehicle_id, recall_id)
);

alter table public.vehicle_recall_statuses enable row level security;
revoke all on public.vehicle_recall_statuses from anon, authenticated;
grant select, insert, update, delete on public.vehicle_recall_statuses to authenticated;

-- 家族で共有したクルマは、見られる人は読めて、記録もできる人は付けたり外したりできる
create policy "vehicle_recall_statuses: 見られる人が参照" on public.vehicle_recall_statuses
  for select to authenticated using (public.can_view_vehicle(vehicle_id));
create policy "vehicle_recall_statuses: 記録できる人が追加" on public.vehicle_recall_statuses
  for insert to authenticated with check (public.can_edit_vehicle(vehicle_id) and user_id = (select auth.uid()));
create policy "vehicle_recall_statuses: 記録できる人が変更" on public.vehicle_recall_statuses
  for update to authenticated using (public.can_edit_vehicle(vehicle_id)) with check (public.can_edit_vehicle(vehicle_id));
create policy "vehicle_recall_statuses: 記録できる人が削除" on public.vehicle_recall_statuses
  for delete to authenticated using (public.can_edit_vehicle(vehicle_id));
