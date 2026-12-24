# Pins the hardcoreeng/base version via ARG — pass BASE_VERSION=<same as VERSION>
# at build time so the two layers stay in lockstep. Phase D (2026-12-19).
ARG BASE_VERSION=latest
FROM hardcoreeng/base:${BASE_VERSION}

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       coreutils antiword poppler-utils html2text unrtf \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# Cache primer for native deps. `sharp` at 0.35.0 (Phase B).
# pdfjs-dist 4.10.38 landed in Phase C-pdfjs (2026-12-21); ESM-only, loaded via
# Node 22.12+ require(esm) from rekoni's CJS build — see
# docs/migrations/pdfjs-dist-rekoni.md. Keep the base-primer version in lockstep
# with services/rekoni/package.json to avoid install-time cache thrash.
RUN npm install --ignore-scripts=false --verbose sharp@v0.35.0 pdfjs-dist@v4.10.38 --unsafe-perm
