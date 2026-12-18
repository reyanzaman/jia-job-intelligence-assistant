@echo off
rem Double-click to run JIA in the background at the fixed public link (ngrok). "Stop Jia.cmd" stops it.
rem Without ngrok it runs on this computer only, in this window.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\demo-up.ps1 -Background
pause
