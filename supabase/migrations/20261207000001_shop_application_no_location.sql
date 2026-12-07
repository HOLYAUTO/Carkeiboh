-- 掲載の申し込みでは、店舗の位置（緯度・経度）を受け取らない（2026-12-07 決定）
-- 申し込みの画面の「現在地を使う」は端末の正確な位置を送っていたが、プライバシーポリシー第6項と
-- ストアへの申告（正確な位置は送らない・収集しない）と食い違うため、アプリからボタンを外した。
-- 古い版のアプリから送られても残らないよう、保存の前に消す。列は残す（古い版が列を指定して送っても失敗させないため）。
-- 店舗の位置は、承認のときにスタッフが住所から調べて入れる（approve_shop_application の引数）
create or replace function public.shop_applications_drop_location()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.latitude := null;
  new.longitude := null;
  return new;
end;
$$;

create trigger shop_applications_drop_location
  before insert or update of latitude, longitude on public.shop_applications
  for each row execute function public.shop_applications_drop_location();

-- これまでに受け取った位置も消す
update public.shop_applications set latitude = null, longitude = null where latitude is not null or longitude is not null;
