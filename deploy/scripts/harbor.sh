#!/usr/bin/env bash
# Auraplex: Harbor steps for the Deploy workflow.
#
#   deploy/scripts/harbor.sh login          # uses HARBOR_USERNAME and HARBOR_PASSWORD
#   deploy/scripts/harbor.sh next-tag       # prints the next release tag: highest vN in Harbor + 1
#   deploy/scripts/harbor.sh has-tag v9     # fails unless every image has :v9 in Harbor
#   deploy/scripts/harbor.sh push v10       # pushes $LOCAL_PREFIX/<name>:v10 as <registry>/<name>:v10
#   deploy/scripts/harbor.sh logout
#
# HARBOR_REGISTRY is <host>:<port>/<project> (see harbor_registry in images.sh). It is a
# GitHub secret, so the Harbor address stays out of this repository and its logs.
# Pushing uses regctl, which uploads in 50 MB pieces: the Harbor address goes through
# Cloudflare, which refuses requests over 100 MB.
set -euo pipefail
cd "$(dirname "$0")/../.."
source deploy/scripts/images.sh

REGISTRY="$(harbor_registry)"
HOST="${REGISTRY%%/*}"
REGCTL="${REGCTL:-regctl}"
LOCAL_PREFIX="${LOCAL_PREFIX:-auraplex.local/huly}"
CHUNK=52428800 # 50 MB

names () {
  for line in "${IMAGES[@]}"; do
    read -r _ _ _ name <<< "$line"
    echo "$name"
  done
}

login () {
  : "${HARBOR_USERNAME:?set HARBOR_USERNAME}" "${HARBOR_PASSWORD:?set HARBOR_PASSWORD}"
  "$REGCTL" registry login "$HOST" -u "$HARBOR_USERNAME" --pass-stdin <<< "$HARBOR_PASSWORD"
  "$REGCTL" registry set "$HOST" --blob-chunk "$CHUNK" --blob-max "$CHUNK"
}

logout () {
  "$REGCTL" registry logout "$HOST" > /dev/null 2>&1 || true
}

next_tag () {
  local max=0 read_any=no name tags tag n
  for name in $(names); do
    if ! tags="$("$REGCTL" tag ls "$REGISTRY/$name" 2> /dev/null)"; then
      echo "Could not list the tags of $name (new repository?)" >&2
      continue
    fi
    read_any=yes
    while read -r tag; do
      if [[ "$tag" =~ ^v([0-9]+)$ ]]; then
        n=$((10#${BASH_REMATCH[1]}))
        if [ "$n" -gt "$max" ]; then max="$n"; fi
      fi
    done <<< "$tags"
  done
  if [ "$read_any" != yes ]; then
    echo "Could not read any tags from $REGISTRY. Check HARBOR_REGISTRY and the Harbor login." >&2
    exit 1
  fi
  echo "v$((max + 1))"
}

has_tag () {
  local tag="${1:?usage: harbor.sh has-tag <tag>}" missing=0 name
  for name in $(names); do
    if "$REGCTL" manifest head "$REGISTRY/$name:$tag" > /dev/null 2>&1; then
      echo "Found $name:$tag"
    else
      echo "$name:$tag is not in Harbor"
      missing=1
    fi
  done
  [ "$missing" = 0 ]
}

push () {
  local tag="${1:?usage: harbor.sh push <tag>}" name tmp
  [[ "$tag" =~ ^v[0-9]+$ ]] || { echo "The tag must look like v10, got: $tag"; exit 1; }

  # Check everything first, so a problem stops the release before anything is pushed.
  # A tag is never pushed twice: running jobs and rollbacks rely on it staying the same.
  for name in $(names); do
    docker image inspect "$LOCAL_PREFIX/$name:$tag" > /dev/null 2>&1 \
      || { echo "No local image $LOCAL_PREFIX/$name:$tag. Run build-images.sh $tag first."; exit 1; }
    if "$REGCTL" manifest head "$REGISTRY/$name:$tag" > /dev/null 2>&1; then
      echo "$name:$tag is already in Harbor, and tags are never reused."
      exit 1
    fi
  done

  tmp="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/harbor-push.XXXXXX")"
  # Expand the path now: the EXIT trap runs after push() returns, when its local tmp is gone
  # (and set -u would fail the script on it).
  trap "rm -rf -- '$tmp'" EXIT
  for name in $(names); do
    echo "Pushing $name:$tag ..."
    docker save "$LOCAL_PREFIX/$name:$tag" -o "$tmp/image.tar"
    "$REGCTL" image import "$REGISTRY/$name:$tag" "$tmp/image.tar"
    rm -f "$tmp/image.tar"
    "$REGCTL" manifest head "$REGISTRY/$name:$tag" > /dev/null \
      || { echo "$name:$tag is not in Harbor after the push."; exit 1; }
    # Harbor has it now. The layers stay on this host through hardcoreeng/<image>:latest.
    docker rmi "$LOCAL_PREFIX/$name:$tag" > /dev/null
    echo "Pushed $name:$tag"
  done
}

case "${1:-}" in
  login) login ;;
  logout) logout ;;
  next-tag) next_tag ;;
  has-tag) has_tag "${2:-}" ;;
  push) push "${2:-}" ;;
  *) sed -n '2,8p' "$0"; exit 1 ;;
esac
