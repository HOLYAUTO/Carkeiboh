-- 少数台数のまとめ（月ごとの PDF）で、PDF の名前に「一覧」が無く取り込めなかった105件を読み直す（20261226000001 の続き）。
-- recall-import（少数台数のまとめを届け出ごとに分けて取り込む版、2026-12-27 に v4 として配った）を配ったあとに当てる
update public.recalls
set status = 'pending', parse_error = null
where status = 'failed' and parse_error = 'no_list_pdf' and title like '%少数台数%';
