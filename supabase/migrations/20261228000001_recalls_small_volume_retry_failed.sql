-- 少数台数のまとめのうち、同じ番号の届け出が2回読めて（訂正の PDF の「新」「旧」・見出しの取り違え）行を作れなかった2件を読み直す。
-- recall-import v5（同じ番号・届出番号を1件にまとめる版、2026-12-28 に配った）を配ったあとに当てる
update public.recalls
set status = 'pending', parse_error = null
where status = 'failed' and title like '%少数台数%' and id in ('jidosha08_hh_004847', 'jidosha08_hh_004686');
