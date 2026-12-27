-- 少数台数のリコール（月ごとのまとめの PDF）を届け出ごとに分けて取り込む（docs/recall-design.md「少数台数のリコールの取り込み」）。
-- まとめの報道発表の行は split（分けて取り込んだ）にし、届け出ごとの行（ID は報道発表の ID＋「_s」＋連番）を parsed で作る。
-- 画面と通知は parsed の行だけを見るので、split の行は出ない。
-- 取り込めなかった105件を読み直すのは、recall-import を配ったあとの別のマイグレーションで行う（古い recall-import がまた failed にしないため）
alter table public.recalls drop constraint if exists recalls_status_check;
alter table public.recalls add constraint recalls_status_check check (status in ('pending', 'parsed', 'failed', 'split'));
