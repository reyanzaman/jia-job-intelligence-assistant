@echo off
rem Stops JIA, its web app and the public link.
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object CommandLine -match 'demo-up' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; Get-NetTCPConnection -LocalPort 8000,3000 -State Listen -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -EA SilentlyContinue }; Get-Process ngrok -EA SilentlyContinue | Stop-Process -Force; Write-Host 'JIA stopped.'"
pause
