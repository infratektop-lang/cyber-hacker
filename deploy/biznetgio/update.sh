#!/usr/bin/env bash
# CYBER HACKER - pull the latest code from GitHub and restart. Player data is kept.
#   bash /opt/cyber-hacker/deploy/biznetgio/update.sh
# Allow a frontend site (e.g. Vercel) at the same time:
#   ALLOWED_ORIGINS=https://cyber-hacker.vercel.app bash /opt/cyber-hacker/deploy/biznetgio/update.sh
set -euo pipefail
APP_DIR=/opt/cyber-hacker
ENV_FILE=/etc/cyber-hacker.env
BRANCH="${BRANCH:-main}"

[ "$(id -u)" -eq 0 ] || { echo "Run as root (or with sudo)."; exit 1; }

echo "==> Updating code"
git -C "$APP_DIR" fetch --depth 1 origin "$BRANCH"
git -C "$APP_DIR" reset --hard "origin/$BRANCH"
cd "$APP_DIR"
npm ci --omit=dev --no-audit --no-fund

if [ -n "${ALLOWED_ORIGINS:-}" ]; then
  echo "==> Setting ALLOWED_ORIGINS=$ALLOWED_ORIGINS"
  sed -i '/^ALLOWED_ORIGINS=/d' "$ENV_FILE"
  echo "ALLOWED_ORIGINS=$ALLOWED_ORIGINS" >> "$ENV_FILE"
fi

echo "==> Restarting"
systemctl restart cyber-hacker
for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null; then
    echo "==> Done. Server is running ($(git -C "$APP_DIR" log --oneline -1))."
    exit 0
  fi
  sleep 1
done
echo "!! Server did not answer. Logs: journalctl -u cyber-hacker -n 50"
exit 1
