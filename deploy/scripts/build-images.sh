#!/usr/bin/env bash
# Auraplex: build the images the Nomad "app" group runs, all from one commit, and tag
# them locally as auraplex.local/huly/<name>:<tag>. "harbor.sh push <tag>" then pushes
# them to Harbor. The image list is in images.sh.
#
#   deploy/scripts/build-images.sh v10                # incremental (Rush skips unchanged packages)
#   REBUILD=true deploy/scripts/build-images.sh v10   # rebuild everything
set -euo pipefail
cd "$(dirname "$0")/../.."
source deploy/scripts/images.sh

TAG="${1:?usage: build-images.sh <tag>}"
PREFIX="${LOCAL_PREFIX:-auraplex.local/huly}"

# 1. Base images. The Dockerfiles start from Auraplex base images that are not on
#    Docker Hub, so build any that this host does not have yet (first run only).
dockerfiles=()
for line in "${IMAGES[@]}"; do
  read -r dir _ _ _ <<< "$line"
  dockerfiles+=("$dir/Dockerfile")
done
mapfile -t bases < <(grep -hoE '^FROM hardcoreeng/[a-z-]+:[A-Za-z0-9._-]+' "${dockerfiles[@]}" | cut -d' ' -f2 | sort -u)

build_base () { # <name> <dockerfile> <version> [docker build args...]
  local name="$1" file="$2" version="$3"
  shift 3
  local ref="hardcoreeng/$name:$version"
  if docker image inspect "$ref" > /dev/null 2>&1; then
    echo "Base image $ref is present."
    return
  fi
  echo "Building base image $ref ..."
  (cd dev/base-image && docker build -t "$ref" -f "$file" "$@" .)
}

for ref in "${bases[@]}"; do
  name="${ref#hardcoreeng/}"; name="${name%%:*}"
  version="${ref##*:}"
  case "$name" in
    base) build_base base base.Dockerfile "$version" ;;
    base-slim) build_base base-slim slim.Dockerfile "$version" ;;
    # front-base starts from base, so build that first.
    front-base)
      build_base base base.Dockerfile "$version"
      build_base front-base front.Dockerfile "$version" --build-arg "BASE_VERSION=$version"
      ;;
    *) echo "Unknown base image $ref: add it to deploy/scripts/build-images.sh"; exit 1 ;;
  esac
done

# 2. Install and build. docker_build.sh tags each image <image> and <image>:$DOCKER_VERSION.
node common/scripts/install-run-rush.js install

args=()
for line in "${IMAGES[@]}"; do
  read -r _ pkg _ _ <<< "$line"
  args+=(--to "$pkg")
done
command="docker:build"
[ "${REBUILD:-false}" = "true" ] && command="docker:rebuild"

# Rush's build cache needs git 2.35 or newer to hash the source files, and stops the build
# otherwise. Ubuntu 22.04 ships git 2.34. With an older git, build without the cache: Rush then
# rebuilds every package, which is slower but works. Update git to get incremental builds back.
git_version="$(git version | awk '{print $3}')"
if ! printf '%s\n' 2.35.0 "$git_version" | sort -V -C; then
  message="git $git_version is older than 2.35, so the Rush build cache is off and every package is rebuilt. Update git on this host to build only what changed."
  if [ "${GITHUB_ACTIONS:-}" = "true" ]; then echo "::warning::$message"; else echo "$message"; fi
  export RUSH_BUILD_CACHE_ENABLED=0
fi
# Rush shows only each step's stderr here. A step's full output, including webpack's errors
# (which go to stdout), is in <project>/rush-logs/. When the build fails, print it for the steps
# that report errors, newest first.
started="$(mktemp)"
echo "Memory before the build:"
free -h || true
if ! DOCKER_VERSION="$TAG" node common/scripts/install-run-rush.js "$command" -p 2 "${args[@]}"; then
  echo "Full output of the steps that report errors (from <project>/rush-logs/):"
  shown=0
  while IFS= read -r log; do
    grep -qE 'ERROR in |ERROR:|Error:|error TS[0-9]|Module not found|\[ERROR\]' "$log" || continue
    echo "======== $log (last 150 lines) ========"
    tail -n 150 "$log"
    shown=$((shown + 1))
    [ "$shown" -lt 10 ] || break
  done < <(find . -path ./common/temp -prune -o -path '*/rush-logs/*.log' ! -name '*.error.log' -newer "$started" -printf '%T@ %p\n' 2>/dev/null | sort -rn | cut -d' ' -f2-)
  echo "Memory after the failed build:"
  free -h || true
  # A step killed by a signal (out of memory, crash) fails with "Exit code: 1" and no message; the
  # kernel log shows it where sudo needs no password, as on GitHub's machines.
  sudo -n dmesg 2>/dev/null | grep -iE 'killed process|out of memory|segfault|traps:|general protection' | tail -10 || true
  exit 1
fi
rm -f "$started"

# 3. Tag for "harbor.sh push". When Rush found nothing changed in a package it skips the docker
#    build, so the newest image (<image>:latest) is still the right one.
for line in "${IMAGES[@]}"; do
  read -r _ _ image name <<< "$line"
  source="$image:$TAG"
  if ! docker image inspect "$source" > /dev/null 2>&1; then
    source="$image:latest"
    docker image inspect "$source" > /dev/null 2>&1 \
      || { echo "No image for $name. Run the Deploy workflow by hand with 'Rebuild every image' ticked."; exit 1; }
    echo "$name unchanged, reusing $source"
  fi
  docker tag "$source" "$PREFIX/$name:$TAG"
  # Drop the extra per-commit tag docker_build.sh adds; the image keeps its other tags.
  if [ "$source" = "$image:$TAG" ]; then
    docker rmi "$image:$TAG" > /dev/null
  fi
  echo "Ready: $PREFIX/$name:$TAG"
done
