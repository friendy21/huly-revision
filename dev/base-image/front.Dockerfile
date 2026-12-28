# Phase D (2026-12-19): pin BASE_VERSION, drop apt cache, bump sharp.
ARG BASE_VERSION=latest
FROM hardcoreeng/base:${BASE_VERSION}

# The front runs from /app (pods/front/Dockerfile) and loads sharp from there, so install the
# modules in /app, as upstream does. base uses /usr/src/app, where Node would not find them.
WORKDIR /app
RUN npm install --ignore-scripts=false --verbose bufferutil sharp@v0.35.0 utf-8-validate snappy --unsafe-perm
