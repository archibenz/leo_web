#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "Usage: $0 <dir> [dir ...]" >&2
  exit 2
fi

compressed=0
skipped=0

for dir in "$@"; do
  if [ ! -d "$dir" ]; then
    continue
  fi

  while IFS= read -r -d '' f; do
    gzip -9 -k -f "$f"
    src_size=$(wc -c < "$f" | tr -d ' ')
    gz_size=$(wc -c < "$f.gz" | tr -d ' ')
    if [ "$gz_size" -ge "$src_size" ]; then
      rm -f "$f.gz"
      skipped=$((skipped + 1))
    else
      touch -r "$f" "$f.gz"
      compressed=$((compressed + 1))
    fi
  done < <(
    find "$dir" -type f -size +1023c \( \
      -name '*.js' -o \
      -name '*.css' -o \
      -name '*.svg' -o \
      -name '*.json' -o \
      -name '*.txt' -o \
      -name '*.xml' \
    \) -print0
  )
done

echo "[precompress-static] compressed=$compressed skipped=$skipped"
