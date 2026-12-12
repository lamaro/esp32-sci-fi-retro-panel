#!/usr/bin/env bash
# Build the panel on this Mac and deploy it to the Core Pi (ssh host "core").
# The Pi runs it as the systemd service "panel" on http://core.local:3000.
# Pass --env to also copy .env.local (only needed when it changes).
set -euo pipefail
# The Pi is on Wi-Fi: -z compresses and --timeout stops a stalled copy instead of hanging.
cd "$(dirname "$0")/.."

npm run build
rsync -az --partial --timeout=180 --delete \
  --exclude '@img/sharp-darwin-arm64' --exclude '@img/sharp-libvips-darwin-arm64' \
  --exclude '.env*' --exclude '.next/static' --exclude 'public' \
  .next/standalone/ core:panel/
rsync -az --partial --timeout=180 --delete .next/static/ core:panel/.next/static/
rsync -az --partial --timeout=180 --delete public/ core:panel/public/
if [[ "${1:-}" == "--env" ]]; then
  scp -q .env.local core:panel/.env.local
  ssh core 'chmod 600 ~/panel/.env.local'
fi
ssh core 'sudo systemctl restart panel && sleep 4 && systemctl is-active panel'
echo "Panel: http://core.local:3000"
