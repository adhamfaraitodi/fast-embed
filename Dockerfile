FROM oven/bun:1-slim

WORKDIR /app

# Install Python + yt-dlp + gallery-dl + curl_cffi (metadata-only --dump-json fallback).
# Intentionally NO ffmpeg: this bot never downloads, stores, or transcodes media.
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    ca-certificates \
  && pip3 install --no-cache-dir --break-system-packages yt-dlp gallery-dl curl_cffi \
  && rm -rf /var/lib/apt/lists/*

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY tsconfig.json ./
COPY src ./src

ENV NODE_ENV=production
EXPOSE 3000

CMD ["bun", "src/index.ts"]
