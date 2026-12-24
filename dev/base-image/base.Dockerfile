# Auraplex base image — pre-builds native Node addons into a cached layer.
# Phase D (2026-12-19): pinned OS suffix, added cleanup, parameterized Node LTS.
ARG NODE_VERSION=22
ARG DEBIAN_SUFFIX=bookworm
FROM node:${NODE_VERSION}-${DEBIAN_SUFFIX}

RUN apt-get update \
    && apt-get install -y --no-install-recommends libjemalloc2 dumb-init \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

ENV LD_PRELOAD=libjemalloc.so.2
ENV MALLOC_CONF=dirty_decay_ms:1000,narenas:2,background_thread:true

WORKDIR /usr/src/app
ENV NODE_ENV=production
RUN npm install --ignore-scripts=false --verbose bufferutil utf-8-validate snappy msgpackr msgpackr-extract --unsafe-perm
