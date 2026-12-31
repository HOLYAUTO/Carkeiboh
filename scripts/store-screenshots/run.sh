#!/usr/bin/env bash
# ストアのスクリーンショットを撮り直す（docs/store/screenshots.md）。
# アプリを Web 版として作業用のコピーに組み立て、デモデータで開いて撮り、見出しを付けて docs/store/screenshots/ に書き出す。
# 使い方：./scripts/store-screenshots/run.sh [書き出し先のフォルダ]
# 要るもの：Node.js・Playwright と Chromium（require('playwright') が動くこと）・Python 3 と Pillow
# 本番の Supabase には何も送らない（接続先は架空の demo.supabase.co にし、問い合わせはすべて capture.js が受ける）
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
HERE="$ROOT/scripts/store-screenshots"
OUT="${1:-$ROOT/docs/store/screenshots}"
WORK="$(mktemp -d)"
PORT=8091
SERVER_PID=""
cleanup() {
  # npx の下で動く serve 本体も止める（npx だけ止めると、消した作業用の場所を出し続けて次の回が 404 になる）
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    pkill -f "serve -s -l $PORT $WORK/web" 2>/dev/null || true
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "作業用のコピーを作る：$WORK/app"
mkdir -p "$WORK/app" "$WORK/raw"
# コミットしていない変更も含める（.gitignore のもの＝ .env・node_modules などは含めない）
(cd "$ROOT" && git ls-files -co --exclude-standard -z | tar --null -T - -cf -) | tar -xf - -C "$WORK/app"
cd "$WORK/app"
npm ci --no-audit --no-fund
# Web 版に要る部品は、作業用のコピーにだけ入れる（リポジトリの package.json は変えない）
npx expo install react-native-web react-dom @expo/metro-runtime
cp "$HERE/metro.config.js" metro.config.js
cp -r "$HERE/web-shims" web-shims

echo "Web 版を組み立てる"
EXPO_PUBLIC_SUPABASE_URL=https://demo.supabase.co EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=demo \
  npx expo export -p web --output-dir "$WORK/web"

echo "撮る"
if curl -sf "http://localhost:$PORT/" >/dev/null; then
  echo "ポート $PORT がすでに使われています。前の回の serve が残っていないか確かめてください" >&2
  exit 1
fi
npx -y serve -s -l "$PORT" "$WORK/web" >/dev/null 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 30); do curl -sf "http://localhost:$PORT/" >/dev/null && break; sleep 1; done
node "$HERE/capture.js" "http://localhost:$PORT" "$WORK/raw"

echo "見出しを付ける"
python3 "$HERE/compose.py" "$WORK/raw" "$OUT" "$WORK/app/node_modules/@expo-google-fonts/m-plus-2"

echo "Google Play のフィーチャーグラフィックを作る"
python3 "$HERE/feature_graphic.py" "$ROOT" "$OUT" "$WORK/app/node_modules/@expo-google-fonts/m-plus-2"
