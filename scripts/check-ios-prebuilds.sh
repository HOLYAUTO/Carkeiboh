#!/usr/bin/env bash
# iPhone のビルドに入る「組み立て済みの部品」（node_modules/*/prebuilds の xcframework）が、
# 同じく組み立て済みの土台（expo-modules-core の ExpoModulesCore）に無い関数を呼んでいないかを確かめる。
#
# 呼んでいると、アプリは起動した瞬間に落ちる（dyld の「Symbol not found」。JavaScript が動く前なので画面も出ない）。
# 2026-12-09、expo-print 58.0.9（新しい土台に合わせて組み立てられていた）でビルド 29〜31 が起動直後に落ちた
# （docs/error-codes.md の「起きたことの記録」）。部品の版を上げたら、ストアに出すビルドの前にこれを流す。
#
# 使い方: ./scripts/check-ios-prebuilds.sh    # 先に npm ci しておく。llvm-nm（LLVM）が要る
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# llvm-nm が無ければ、版の付いた名前（llvm-nm-18 など。GitHub Actions の Ubuntu）を探す
NM="$(command -v llvm-nm || compgen -c llvm-nm- | sort -V | tail -1 || true)"
if [ -z "$NM" ]; then
  echo "llvm-nm が見つからないため確かめられません（LLVM を入れてください）。" >&2
  exit 2
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# 端末用（ios-arm64）の本体を取り出す（シミュレーター用・dSYM は除く）
binary_of() {
  find "$1" -type f -path "*/ios-arm64/$2.framework/$2" | head -1
}

while IFS= read -r tarball; do
  name="$(basename "$tarball" .tar.gz)"
  mkdir -p "$WORK/$name"
  tar -xzf "$tarball" -C "$WORK/$name"
done < <(find "$ROOT/node_modules" -path '*/prebuilds/output/release/xcframeworks/*.tar.gz')

CORE="$(binary_of "$WORK/ExpoModulesCore" ExpoModulesCore)"
if [ -z "$CORE" ]; then
  echo "組み立て済みの ExpoModulesCore が見つかりません（npm ci を済ませてください）。" >&2
  exit 2
fi
"$NM" -gU --defined-only "$CORE" | awk '{print $NF}' | sort -u > "$WORK/core.defined"

failed=0
for dir in "$WORK"/*/; do
  name="$(basename "$dir")"
  [ "$name" = ExpoModulesCore ] && continue
  bin="$(binary_of "$dir" "$name")"
  [ -n "$bin" ] || continue
  "$NM" -u "$bin" | awk '{print $NF}' | grep '15ExpoModulesCore' | sort -u > "$WORK/$name.needed" || true
  missing="$(comm -23 "$WORK/$name.needed" "$WORK/core.defined")"
  if [ -n "$missing" ]; then
    failed=1
    echo "NG $name：土台（expo-modules-core）に無い関数を呼んでいます。この部品の版を、土台に合う版に戻してください。"
    echo "$missing" | sed 's/^/   /'
  else
    echo "OK $name"
  fi
done

exit "$failed"
