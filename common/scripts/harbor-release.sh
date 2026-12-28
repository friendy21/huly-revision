#!/usr/bin/env bash
# Auraplex: build all Huly images from one commit and push them to the company Harbor
# under one new tag, refusing anything that could give mixed versions.
#
#   bash common/scripts/harbor-release.sh build            # build every image from the current commit
#   bash common/scripts/harbor-release.sh check            # only run the checks, push nothing
#   bash common/scripts/harbor-release.sh push v3          # check, then push everything as :v3
#   bash common/scripts/harbor-release.sh push v3 --yes    # same, without the confirmation question
#
# Log in first (in a normal terminal): docker login <harbor host>
# Pushing uses regctl, which uploads in 50 MB pieces (the Harbor address goes through
# Cloudflare, which refuses requests over 100 MB). Set REGCTL or keep it in ../tools/regctl/.
set -euo pipefail
cd "$(dirname "$0")/../.."

# The Harbor address stays out of this public repo: it is read from a local, git-ignored file.
REGISTRY="${HARBOR_REGISTRY:-$(tr -d '\r\n ' < common/scripts/harbor-registry.local 2> /dev/null || true)}"
[ -n "$REGISTRY" ] || { echo "Missing common/scripts/harbor-registry.local (one line: <harbor host>:<port>/<project>)"; exit 1; }
REGCTL="${REGCTL:-}"
if [ -z "$REGCTL" ]; then
  for c in regctl ../tools/regctl/regctl-windows-amd64.exe ../tools/regctl/regctl; do
    if command -v "$c" > /dev/null 2>&1 || [ -x "$c" ]; then REGCTL="$c"; break; fi
  done
fi

# local image             | name in Harbor        | rush package                         | must carry the version
IMAGES=(
  "hardcoreeng/front                front                 @hcengineering/pod-front             yes"
  "hardcoreeng/transactor           server                @hcengineering/pod-server            yes"
  "hardcoreeng/workspace            workspace             @hcengineering/pod-workspace         yes"
  "hardcoreeng/account              account               @hcengineering/pod-account           no"
  "hardcoreeng/collaborator         collaborator          @hcengineering/pod-collaborator      no"
  "hardcoreeng/preview              preview               @hcengineering/pod-preview           no"
  "hardcoreeng/whatsapp             whatsapp              @hcengineering/pod-whatsapp          no"
  "hardcoreeng/love                 love                  @hcengineering/pod-love              no"
  "hardcoreeng/fulltext             fulltext              @hcengineering/pod-fulltext          no"
  "hardcoreeng/link-preview         link-preview          @hcengineering/pod-link-preview      no"
  "hardcoreeng/print                print                 @hcengineering/pod-print             no"
  "hardcoreeng/process              process               @hcengineering/pod-process           no"
  "hardcoreeng/datalake             datalake              @hcengineering/pod-datalake          no"
  "hardcoreeng/prospects-recognizer prospects-recognizer  @hcengineering/prospects-recognizer  no"
  "hardcoreeng/prospect-mail        prospect-mail         @hcengineering/prospect-mail         no"
)

red () { printf '\033[31m%s\033[0m\n' "$*"; }
green () { printf '\033[32m%s\033[0m\n' "$*"; }
fail () { red "✗ $*"; exit 1; }

COMMIT="$(git rev-parse HEAD)"
SHORT="${COMMIT:0:10}"
VERSION="$(tr -d '"\r\n ' < common/scripts/version.txt)"

build () {
  local args=()
  for line in "${IMAGES[@]}"; do
    read -r _ _ pkg _ <<< "$line"
    args+=(--to "$pkg")
  done
  echo "Building all images from commit $SHORT (version $VERSION)..."
  node common/scripts/install-run-rush.js docker:build -p 2 "${args[@]}" || true
  echo "Build finished. Next run: bash common/scripts/harbor-release.sh check"
}

check () {
  local problems=0
  echo "== Checking the code =="
  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    red "✗ There are uncommitted changes. Images must come from a committed version."; problems=1
  else green "✓ All code is committed: $SHORT"; fi
  if [ -z "$(git branch -r --contains "$COMMIT" 2>/dev/null)" ]; then
    red "✗ This commit is not on GitHub yet, so the release cannot be matched to the code. Push it first."; problems=1
  else green "✓ This commit is on GitHub"; fi
  echo "Version (common/scripts/version.txt): $VERSION"

  echo "== Checking the images =="
  for line in "${IMAGES[@]}"; do
    read -r local remote _ needs <<< "$line"
    local img="$local:$COMMIT"
    if ! docker image inspect "$img" > /dev/null 2>&1; then
      red "✗ $remote: no image built from $SHORT ($img). Run build first."; problems=1; continue
    fi
    if [ "$needs" = "yes" ]; then
      local found
      found="$(docker run --rm --entrypoint sh "$img" -c "grep -oE '\"0\.[0-9]+\.[0-9]{3}\"' bundle.js | tr -d '\"' | sort -u" 2> /dev/null | tr '\n' ' ')"
      if [ "$(echo "$found" | xargs)" != "$VERSION" ]; then
        red "✗ $remote: the image contains version [$(echo "$found" | xargs)], expected only $VERSION"; problems=1; continue
      fi
      green "✓ $remote: built from $SHORT, version $VERSION"
    else
      green "✓ $remote: built from $SHORT"
    fi
  done
  [ "$problems" = 0 ] || fail "Checks failed, nothing was pushed."
  green "All checks passed."
}

push () {
  local tag="${1:-}" yes="${2:-}"
  [[ "$tag" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] || fail "Give a new tag, for example: push v3"
  [ -n "$REGCTL" ] || fail "regctl (chunked upload tool) not found. Put it in ../tools/regctl/ or set REGCTL."
  check
  "$REGCTL" registry set "${REGISTRY%%/*}" --blob-chunk 52428800 --blob-max 52428800 > /dev/null
  echo "== Checking that Harbor has no :$tag yet =="
  for line in "${IMAGES[@]}"; do
    read -r _ remote _ _ <<< "$line"
    if "$REGCTL" manifest head "$REGISTRY/$remote:$tag" > /dev/null 2>&1; then
      fail "Harbor already has $remote:$tag. Tags cannot be reused, pick a new one."
    fi
  done
  green "✓ :$tag is a new tag"
  if [ "$yes" != "--yes" ]; then
    read -r -p "Push ${#IMAGES[@]} images to $REGISTRY with tag :$tag? (y/N) " answer
    [ "$answer" = "y" ] || fail "Cancelled, nothing was pushed."
  fi
  for line in "${IMAGES[@]}"; do
    read -r local remote _ _ <<< "$line"
    echo "Pushing $remote:$tag..."
    local tmp
    tmp="$(mktemp -d)"
    docker save "$local:$COMMIT" -o "$tmp/image.tar" || { rm -rf "$tmp"; fail "Could not export $local:$COMMIT."; }
    "$REGCTL" image import "$REGISTRY/$remote:$tag" "$tmp/image.tar" --name "$COMMIT" > /dev/null       || { rm -rf "$tmp"; fail "Pushing $remote:$tag failed (check login and permissions); the remaining images were not pushed."; }
    rm -rf "$tmp"
    "$REGCTL" manifest head "$REGISTRY/$remote:$tag" > /dev/null || fail "$remote:$tag cannot be found in Harbor after pushing."
    green "✓ $remote:$tag"
  done
  echo
  green "All images pushed. Send this to the person in charge:"
  echo "------------------------------------------------------------"
  echo "New release pushed to Harbor: tag ${tag}"
  echo "Code: GitHub commit ${SHORT}, version ${VERSION} (front and server checked: both ${VERSION})"
  echo "Images:"
  for line in "${IMAGES[@]}"; do
    read -r _ remote _ _ <<< "$line"
    echo "  $REGISTRY/$remote:$tag"
  done
  echo "Please switch ALL Huly jobs to :${tag} together, redeploy, then run"
  echo "upgrade-workspace <workspace> --force for existing workspaces."
  echo "Check: <site>/config.json should show \"VERSION\":\"${VERSION}\""
  echo "------------------------------------------------------------"
}

case "${1:-}" in
  build) build ;;
  check) check ;;
  push) push "${2:-}" "${3:-}" ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
