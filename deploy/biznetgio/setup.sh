#!/usr/bin/env bash
# CYBER HACKER - one-shot server setup for a Biznet Gio NEO Lite VPS (Ubuntu 22.04 / 24.04).
#
# Run as root on the VPS:
#   curl -fsSL https://raw.githubusercontent.com/infratektop-lang/cyber-hacker/main/deploy/biznetgio/setup.sh | bash
#
# Optional settings (put them before "bash", e.g. "... | DOMAIN=game.example.my.id bash"):
#   DOMAIN           your own domain pointing to this VPS. Default: <ip>.sslip.io (free, no purchase needed)
#   ALLOWED_ORIGINS  extra sites allowed to use this server, e.g. https://cyber-hacker.vercel.app
#   NO_HTTPS=1       skip the Let's Encrypt certificate (plain http only)
#
# Safe to run again: it updates the code and keeps player data.
set -euo pipefail

REPO="${REPO:-https://github.com/infratektop-lang/cyber-hacker.git}"
BRANCH="${BRANCH:-main}"
APP_DIR=/opt/cyber-hacker
DATA_DIR=/var/lib/cyber-hacker
ENV_FILE=/etc/cyber-hacker.env
APP_USER=cyberhacker
PORT=3000

say()  { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*"; }

[ "$(id -u)" -eq 0 ] || { echo "Run as root (or with sudo)."; exit 1; }
export DEBIAN_FRONTEND=noninteractive

say "Installing system packages"
apt-get update -y
apt-get install -y ca-certificates curl git nginx ufw certbot python3-certbot-nginx

say "Installing Node.js 24"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node -v

say "Creating service user and folders"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$DATA_DIR"
chown -R "$APP_USER:$APP_USER" "$DATA_DIR"
chmod 750 "$DATA_DIR"

say "Downloading game code ($BRANCH)"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --depth 1 origin "$BRANCH"
  git -C "$APP_DIR" reset --hard "origin/$BRANCH"
else
  rm -rf "$APP_DIR"
  git clone --depth 1 --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
cd "$APP_DIR"
npm ci --omit=dev --no-audit --no-fund

say "Working out the public address"
IP="$(curl -4 -fsS --max-time 10 https://api.ipify.org || true)"
[ -n "$IP" ] || IP="$(hostname -I | awk '{print $1}')"
if [ -z "${DOMAIN:-}" ]; then
  DOMAIN="$(echo "$IP" | tr '.' '-').sslip.io"
fi
echo "IP: $IP   Domain: $DOMAIN"

say "Writing settings to $ENV_FILE"
# keep a previously set ALLOWED_ORIGINS unless a new one is given
if [ -z "${ALLOWED_ORIGINS:-}" ] && [ -f "$ENV_FILE" ]; then
  ALLOWED_ORIGINS="$(sed -n 's/^ALLOWED_ORIGINS=//p' "$ENV_FILE")"
fi
cat > "$ENV_FILE" <<EOF
NODE_ENV=production
PORT=$PORT
HOST=127.0.0.1
TRUST_PROXY=loopback
DB_DIR=$DATA_DIR
PUBLIC_DOMAIN=$DOMAIN
ALLOWED_ORIGINS=${ALLOWED_ORIGINS:-}
EOF
chmod 640 "$ENV_FILE"

say "Installing the systemd service"
cat > /etc/systemd/system/cyber-hacker.service <<EOF
[Unit]
Description=CYBER HACKER game server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$APP_USER
Group=$APP_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=/usr/bin/node backend/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA_DIR

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable cyber-hacker >/dev/null
systemctl restart cyber-hacker

say "Configuring Nginx (reverse proxy + WebSocket)"
cat > /etc/nginx/sites-available/cyber-hacker <<EOF
map \$http_upgrade \$connection_upgrade { default upgrade; '' close; }

server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN $IP;
    client_max_body_size 1m;

    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_read_timeout 3600s;
    }
}
EOF
ln -sf /etc/nginx/sites-available/cyber-hacker /etc/nginx/sites-enabled/cyber-hacker
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

say "Firewall: allow SSH, HTTP, HTTPS only"
ufw allow OpenSSH >/dev/null
ufw allow 'Nginx Full' >/dev/null
ufw --force enable >/dev/null
ufw status | sed 's/^/   /'

SCHEME=http
if [ "${NO_HTTPS:-}" != "1" ]; then
  say "Requesting a free HTTPS certificate (Let's Encrypt) for $DOMAIN"
  if certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect; then
    SCHEME=https
  else
    warn "HTTPS certificate failed. The game still works on http://$DOMAIN"
    warn "Check that ports 80/443 are open in the Biznet Gio panel (Security Group), then run this script again."
  fi
fi

say "Checking the server"
ok=""
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null; then ok=1; break; fi
  sleep 1
done
if [ -z "$ok" ]; then
  warn "Server did not answer. Logs: journalctl -u cyber-hacker -n 50"
  exit 1
fi

printf '\n\033[1;32m================================================================\033[0m\n'
printf '  CYBER HACKER is online:  \033[1;37m%s://%s\033[0m\n' "$SCHEME" "$DOMAIN"
printf '  Vercel SERVER_URL value: %s://%s\n' "$SCHEME" "$DOMAIN"
printf '  Player data:             %s\n' "$DATA_DIR"
printf '  Update later:            bash %s/deploy/biznetgio/update.sh\n' "$APP_DIR"
printf '\033[1;32m================================================================\033[0m\n\n'
