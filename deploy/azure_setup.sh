#!/usr/bin/env bash
# Install / update the SPHEREx Time-Domain Viewer on an Ubuntu/Debian VM as a service on port 8001.
# Run INSIDE the VM, from the project folder:   sudo bash deploy/azure_setup.sh
# Optional: SPHEREX_WRITE_TOKEN=<secret> sudo -E bash deploy/azure_setup.sh   (protects candidate edits)
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-8001}"
RUN_USER="${SUDO_USER:-$(whoami)}"
echo "→ App: $APP_DIR  user: $RUN_USER  port: $PORT"

apt-get update -y
apt-get install -y python3 python3-venv python3-pip
sudo -u "$RUN_USER" python3 -m venv "$APP_DIR/.venv"
sudo -u "$RUN_USER" "$APP_DIR/.venv/bin/pip" install -q --upgrade pip
sudo -u "$RUN_USER" "$APP_DIR/.venv/bin/pip" install -q -r "$APP_DIR/requirements.txt"

cat > /etc/systemd/system/spherex-viewer.service <<UNIT
[Unit]
Description=SPHEREx Time-Domain Viewer
After=network-online.target
Wants=network-online.target

[Service]
User=$RUN_USER
WorkingDirectory=$APP_DIR
Environment=PORT=$PORT
Environment=SPHEREX_WRITE_TOKEN=${SPHEREX_WRITE_TOKEN:-}
ExecStart=$APP_DIR/.venv/bin/gunicorn -w 1 --threads 16 --timeout 300 -b 0.0.0.0:$PORT app:app
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now spherex-viewer
systemctl restart spherex-viewer

# local firewall (Azure's NSG must ALSO allow the port, see deploy/AZURE.md)
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow "$PORT"/tcp; fi

sleep 3
if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null; then
  echo "OK Running. Open http://<VM public IP>:$PORT   (logs: journalctl -u spherex-viewer -f)"
else
  echo "ERROR Not answering yet — check: journalctl -u spherex-viewer -n 50"; exit 1
fi
