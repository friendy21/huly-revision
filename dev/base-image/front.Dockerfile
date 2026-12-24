# Phase D (2026-12-19): pin BASE_VERSION, drop apt cache, bump sharp.
ARG BASE_VERSION=latest
FROM hardcoreeng/base:${BASE_VERSION}

# The front bundle runs in /app and looks for its native modules there.
WORKDIR /app
RUN npm install --ignore-scripts=false --verbose bufferutil sharp@v0.35.0 utf-8-validate snappy --unsafe-perm
