@echo off
REM Page served on this PC, all data from the team's Azure server. Needs only Python (no installs).
cd /d "%~dp0static"
set AZURE=http://52.246.252.154:8001
start "" "http://localhost:8002/index.html?api=%AZURE%"
where py >nul 2>nul && (py -3 -m http.server 8002) || (python -m http.server 8002)
