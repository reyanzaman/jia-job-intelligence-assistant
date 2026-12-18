@echo off
rem Stops JIA, its web app and the public link. The JIA keep-alive task leaves it off until "Start Jia.cmd" runs again.
cd /d "%~dp0"
powershell -NoProfile -Command "Set-Content data\logs\stop (Get-Date -Format s); Write-Host 'Stopping JIA (up to 30 seconds)...'; for ($i = 0; $i -lt 40 -and (Test-Path data\logs\heartbeat); $i++) { Start-Sleep 1 }; if (Test-Path data\logs\heartbeat) { Write-Host 'JIA did not confirm it stopped; see data\logs\watchdog.log' } else { Write-Host 'JIA stopped.' }"
pause
