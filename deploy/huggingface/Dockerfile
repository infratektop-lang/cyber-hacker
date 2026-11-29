# CYBER HACKER game server for a Hugging Face Docker Space.
# This Space only needs THIS file + README.md: the game code is cloned from GitHub at build time.
# After pushing new code to GitHub: Space → Settings → "Factory rebuild".
FROM node:24-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ARG REPO_URL=https://github.com/infratektop-lang/cyber-hacker.git
ARG REPO_BRANCH=main

WORKDIR /app
RUN git clone --depth 1 --branch "$REPO_BRANCH" "$REPO_URL" . \
 && npm ci --omit=dev \
 && mkdir -p /app/database/data \
 && chown -R node:node /app

# Hugging Face runs containers as uid 1000 (the "node" user in this image)
USER node

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=7860 \
    TRUST_PROXY=true \
    FRAME_ANCESTORS=https://huggingface.co

EXPOSE 7860
CMD ["node", "backend/server.js"]
