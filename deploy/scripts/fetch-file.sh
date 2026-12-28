#!/usr/bin/env bash
# Auraplex: download a file that must match a SHA-256, resuming after every dropped
# connection (the CI server's connection drops every few minutes).
#
#   deploy/scripts/fetch-file.sh <url> <file> <sha256>
set -euo pipefail

URL="${1:?usage: fetch-file.sh <url> <file> <sha256>}"
OUT="${2:?usage: fetch-file.sh <url> <file> <sha256>}"
SUM="${3:?usage: fetch-file.sh <url> <file> <sha256>}"

matches () { echo "$SUM  $OUT" | sha256sum -c --status 2> /dev/null; }
size () { stat -c %s "$OUT" 2> /dev/null || echo 0; }

stuck=0
for try in $(seq 1 40); do
  if matches; then
    exit 0
  fi
  before="$(size)"
  if curl -fsSL -C - --connect-timeout 30 --speed-limit 1000 --speed-time 60 -o "$OUT" "$URL"; then
    matches && exit 0
    echo "The download does not match its checksum; starting over."
    rm -f "$OUT"
    continue
  fi
  # No progress three times in a row: the partial file is bad (for example complete but
  # corrupt, so the server refuses to resume it). Start over.
  if [ "$(size)" = "$before" ]; then stuck=$((stuck + 1)); else stuck=0; fi
  if [ "$stuck" -ge 3 ]; then
    rm -f "$OUT"
    stuck=0
  fi
  echo "Download dropped at $(size) bytes (try $try of 40), resuming in 10 s ..."
  sleep 10
done
echo "Could not download $URL"
exit 1
