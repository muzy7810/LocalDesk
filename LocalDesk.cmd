@echo off
cd /d "%~dp0"
echo LocalDesk - Keep this window open. Press Ctrl+C to quit after tasks finish.
if exist "runtime\python.exe" (
  "runtime\python.exe" -B preview.py
) else (
  python -B preview.py
)
if errorlevel 1 pause
