#!/usr/bin/env bash
# Build the full hardcoreeng/* base image set. Phase D (2026-12-19): passes
# BASE_VERSION to child images (rekoni/front) so they pin against the matching
# base build instead of :latest.
set -euo pipefail

# Default version if not set
VERSION=${VERSION:-"latest"}
BASE_BUILD_ARG="--build-arg BASE_VERSION=${VERSION}"

docker build -t hardcoreeng/base:${VERSION}         -f base.Dockerfile    ${DOCKER_EXTRA:-} .
docker build -t hardcoreeng/base-slim:${VERSION}    -f slim.Dockerfile    ${DOCKER_EXTRA:-} .
docker build -t hardcoreeng/rekoni-base:${VERSION}  -f rekoni.Dockerfile  ${DOCKER_EXTRA:-} ${BASE_BUILD_ARG} .
docker build -t hardcoreeng/print-base:${VERSION}   -f print.Dockerfile   ${DOCKER_EXTRA:-} ${BASE_BUILD_ARG} .
docker build -t hardcoreeng/front-base:${VERSION}   -f front.Dockerfile   ${DOCKER_EXTRA:-} ${BASE_BUILD_ARG} .
docker build -t hardcoreeng/preview-base:${VERSION} -f preview.Dockerfile ${DOCKER_EXTRA:-} .
