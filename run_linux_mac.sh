#!/usr/bin/env bash
# SPHEREx Time-Domain Viewer - one-click start for Linux / macOS:  ./run_linux_mac.sh
set -e
cd "$(dirname "$0")"
export PORT="${PORT:-8001}"
PY=python3; command -v python3 >/dev/null || PY=python
if [ ! -x .venv/bin/python ]; then echo "Creating virtual environment..."; $PY -m venv .venv; fi
. .venv/bin/activate
echo "Installing / checking dependencies..."
python -m pip install -q --disable-pip-version-check -r requirements.txt
URL="http://localhost:$PORT"
( sleep 2; (command -v xdg-open >/dev/null && xdg-open "$URL") || (command -v open >/dev/null && open "$URL") || true ) >/dev/null 2>&1 &
echo "Serving on $URL  (Ctrl+C to stop)"
exec python app.py
