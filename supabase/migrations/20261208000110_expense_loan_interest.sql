-- ローン・リースの支出で、ローンかリースかと、うち利息を記録する（開発構想 2章「残価設定型ローン・リース」。要確認一覧 61・114）
-- ローンの元金は経費にならず、利息は支払利息（消費税なし）。リース料は消費税あり。
-- loan_kind が null（前からの記録・決まった支出から作った記録）は、車両の「取得・契約の形」から決める（domain/bookkeeping.ts）
alter table public.expenses
  add column loan_kind text check (loan_kind is null or loan_kind in ('loan', 'lease')),
  add column interest_yen integer check (interest_yen is null or interest_yen >= 0);

alter table public.expenses
  add constraint expenses_loan_only_for_loan_lease check ((loan_kind is null and interest_yen is null) or category = 'loan_lease'),
  add constraint expenses_interest_only_for_loan check (interest_yen is null or loan_kind = 'loan'),
  add constraint expenses_interest_within_amount check (interest_yen is null or interest_yen <= amount_yen);

comment on column public.expenses.loan_kind is 'ローン・リースの支出：loan（ローン。元金は経費外、利息は支払利息）・lease（リース料）。null は車両の取得・契約の形から決める';
comment on column public.expenses.interest_yen is 'ローンの支払いのうち利息（円）。残りは元金';
