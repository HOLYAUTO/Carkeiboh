-- 掲載店の種類（2026-12-05 決定：競合他社の掲載は宣伝広告として費用をいただく）
--   own：株式会社たにぐち自動車の自社の店舗（広告ではない。掲載料なし。「PR」を付けない）
--   ad ：競合他社などの整備工場（宣伝広告。掲載料をいただき、一覧・詳細に「PR・広告」と出す）
-- アプリからの掲載の申し込み（shop_applications）を承認した店舗は、既定の ad になる
alter table public.shops
  add column listing_kind text not null default 'ad' check (listing_kind in ('own', 'ad'));
