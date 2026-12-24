# Auraplex slim base — Debian 12 bookworm-slim. Phase D (2026-12-19).
ARG NODE_VERSION=22
ARG DEBIAN_SUFFIX=bookworm-slim
FROM node:${NODE_VERSION}-${DEBIAN_SUFFIX}

RUN apt-get update \
    && apt-get install -y --no-install-recommends libjemalloc2 dumb-init ca-certificates \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

ENV LD_PRELOAD=libjemalloc.so.2
ENV MALLOC_CONF=dirty_decay_ms:1000,narenas:2,background_thread:true

WORKDIR /usr/src/app
ENV NODE_ENV=production
