-- トリガー用の関数を、API（/rest/v1/rpc/...）から呼べないようにする（Supabase のセキュリティ診断の指摘）
-- トリガーの関数は DB が表を書き換えるときに自動で動くもので、利用者が直接呼ぶものではない。
-- 直接呼んでもエラーになるだけで実害はないが、security definer の handle_new_user・enforce_vehicle_limit を含め、
-- 呼べる権限を外しておく（トリガーが動くときには EXECUTE の権限は確かめられないので、動きは変わらない）。
-- 対象は public にある、戻り値が trigger の関数すべて（このマイグレーションの時点のもの）
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end;
$$;
