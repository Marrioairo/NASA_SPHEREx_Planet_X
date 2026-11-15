@echo off
REM Pre-compute the challenge targets into data\benchmarks (needs internet once). Run run_windows.bat first.
cd /d "%~dp0"
call ".venv\Scripts\activate.bat" || (echo Run run_windows.bat once first & pause & exit /b 1)
python tools\build_benchmarks.py %*
pause
