-- 緊急時の連絡先（開発構想 7章）。保険会社の事故受付・ロードサービスなどの電話番号を登録し、すぐ電話できるようにする。
-- 医療情報（血液型・持病など）はアプリでは扱わない（端末標準のメディカル ID などに任せる。社内資料/要確認一覧.md 145）。

create table public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- 特定のクルマの連絡先（自動車保険など）。null はすべてのクルマに共通（JAF など）
  vehicle_id uuid,
  -- insurance = 保険会社（事故の受付）、road_service = ロードサービス、shop = 整備工場・販売店、other = その他
  kind text not null check (kind in ('insurance', 'road_service', 'shop', 'other')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  -- 数字・+・#・*・ハイフン・括弧・空白だけ（#8139 のような短縮番号も入れられる）
  phone text not null check (phone ~ '^[0-9+#*() -]{3,24}$' and phone ~ '[0-9]'),
  -- 証券番号・会員番号など（任意）
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (vehicle_id, user_id) references public.vehicles (id, user_id) on delete cascade
);

create index emergency_contacts_user_idx on public.emergency_contacts (user_id, kind);

create trigger emergency_contacts_set_updated_at
  before update on public.emergency_contacts
  for each row execute function public.set_updated_at();

alter table public.emergency_contacts enable row level security;
revoke all on public.emergency_contacts from anon;

create policy "emergency_contacts: 本人のみ" on public.emergency_contacts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
