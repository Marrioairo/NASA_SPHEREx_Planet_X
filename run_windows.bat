@echo off
REM SPHEREx Time-Domain Viewer - one-click start for Windows (double-click this file)
cd /d "%~dp0"
if not defined PORT set PORT=8001
where py >nul 2>nul && (set PY=py -3) || (set PY=python)
if not exist ".venv\Scripts\python.exe" (
  echo Creating virtual environment...
  %PY% -m venv .venv || (echo Python 3.10+ is required: https://www.python.org/downloads/ & pause & exit /b 1)
)
call ".venv\Scripts\activate.bat"
echo Installing / checking dependencies...
python -m pip install -q --disable-pip-version-check -r requirements.txt || (echo pip install failed & pause & exit /b 1)
echo Opening http://localhost:%PORT%  (close this window to stop the server)
start "" "http://localhost:%PORT%"
python app.py
pause
