@echo off
rem Double-click to run Jia on this computer. The first run installs what it needs (Python and Node.js must be installed).
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start.ps1
pause
