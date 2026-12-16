@echo off
rem Double-click to run JIA and publish it at the fixed public link (ngrok). Without ngrok it runs on this computer only.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\demo-up.ps1
pause
