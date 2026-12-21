# Phase D (2026-12-19): pinned OS suffix, consolidated apt layer, bumped sharp.
ARG NODE_VERSION=22
ARG DEBIAN_SUFFIX=bookworm
FROM node:${NODE_VERSION}-${DEBIAN_SUFFIX}

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    dumb-init \
    libjemalloc2 \
    ffmpeg \
    poppler-utils \
    libreoffice \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/* \
    && rm -rf /usr/share/doc/* \
    && rm -rf /usr/share/man/*

ENV LD_PRELOAD=libjemalloc.so.2
ENV MALLOC_CONF=dirty_decay_ms:1000,narenas:2,background_thread:true

WORKDIR /app
ENV NODE_ENV=production
RUN npm install --ignore-scripts=false --verbose bufferutil sharp@v0.35.0 utf-8-validate snappy --unsafe-perm
