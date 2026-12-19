-- 定期実行の登録例（環境ごとに値が違うためマイグレーションには入れない）。
-- 事前に Vault に project_url と cron_secret を登録し、拡張 pg_cron と pg_net を有効にしておく。
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<CRON_SECRET と同じ値>', 'cron_secret');

-- Ledra からのオイル交換記録の取得：1時間ごと（2026-10-23 確定）
select cron.schedule(
  'ledra-sync-hourly',
  '7 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/ledra-sync',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

-- 事前通知：毎日 日本時間 9:00（= UTC 0:00）（2026-10-23 確定）
select cron.schedule(
  'notify-dispatch-daily',
  '0 0 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/notify-dispatch',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 300000
  );
  $$
);

-- お知らせのプッシュ通知：10分ごと（公開日時を過ぎた「通知する」のお知らせを送る。新しい掲載の申し込みも運営スタッフに知らせる）
select cron.schedule(
  'announce-dispatch-10min',
  '*/10 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/announce-dispatch',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 300000
  );
  $$
);

-- 複数台プランの定期購入の照合：毎日 日本時間 4:17（= UTC 19:17）。ストアからの通知が届かなかった場合の取りこぼしを防ぐ
select cron.schedule(
  'billing-reconcile-daily',
  '17 19 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/billing-reconcile',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 300000
  );
  $$
);

-- 利用記録（広告・整備工場の操作・入力の計測）を2年で消す：毎日 日本時間 4:41（= UTC 19:41）。プライバシーポリシー 第11項
select cron.schedule(
  'usage-log-retention-daily',
  '41 19 * * *',
  $$ select public.purge_old_usage_logs(); $$
);

-- リコール情報の取り込み：1時間ごと（docs/recall-design.md の段階 2）。今年の届出の一覧と、古い年の一覧を1ページずつ順に見て、
-- まだ読んでいない報道発表を1回に20件まで読む。国交省のサイトに負荷をかけないよう、件数と間隔を絞っている
select cron.schedule(
  'recall-import-hourly',
  '23 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/recall-import',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);

-- ガソリンスタンドの一覧の取り込み：3分ごと（migrations/20261219000001・20261219000002）。
-- 届いた Overpass の返事を区画ごとに入れ、まだの（または30日たった）1度ごとの大区画を1件ずつ問い合わせる
-- （同時に何件も送ると Overpass に「混んでいる」で断られる）。日本のまわりの704区画を、はじめは1〜2日かけて取り込み、
-- その後は30日ごとに取り直す
select cron.schedule(
  'fuel-station-import-3min',
  '*/3 * * * *',
  $$ select public.fuel_station_import_tick(1); $$
);
