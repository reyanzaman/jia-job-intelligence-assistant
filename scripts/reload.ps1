# Reload the live demo after a code change, without changing the public links.
# Restarts only the API (port 8000) and the website (port 3000); the Cloudflare tunnels and the classroom keep running.
# Run it while demo-up.ps1 is running:  powershell -ExecutionPolicy Bypass -File scripts\reload.ps1
$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
$Logs = Join-Path $Root "data\logs"

# Same settings demo-up gave the API (values are never printed).
Get-Content (Join-Path $Root ".env") | Where-Object { $_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$' } | ForEach-Object {
    $null = $_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$'; [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim('"'), "Process") }
if (-not $env:DEMO_PASSCODE) { throw "Set DEMO_PASSCODE in .env first: the public link must be locked." }
$env:PIP_PUBLIC = "1"; $env:PIP_ALLOW_AUTOFILL = "1"
$classroom = Select-String -Path (Join-Path $Logs "tunnel-classroom.log") -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($classroom) {
    $env:OPENMAIC_URL = "http://localhost:3100"; $env:OPENMAIC_PUBLIC_URL = $classroom.Matches[0].Value
    $env:OPENMAIC_ACCESS_CODE = $env:DEMO_PASSCODE; $env:ACCESS_CODE = $env:DEMO_PASSCODE
}

function Stop-Port([int]$Port) {
    Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | ForEach-Object { taskkill /PID $_.OwningProcess /T /F | Out-Null }
}
function Wait-Http([string]$Url, [int]$Seconds = 120) {
    for ($i = 0; $i -lt $Seconds; $i++) { try { Invoke-WebRequest $Url -UseBasicParsing -TimeoutSec 5 | Out-Null; return } catch { Start-Sleep 1 } }
    throw "$Url did not answer within $Seconds s"
}

# Build first, while the old site keeps serving; only then swap.
$web = Join-Path $Root "web"
Write-Host "Building the web app (about a minute)..."
& npx -y pnpm@10 --dir $web build
if ($LASTEXITCODE -ne 0) { throw "The web app build failed; the old version is still live." }

Stop-Port 8000
Start-Process (Join-Path $Root ".venv\Scripts\python.exe") -ArgumentList "-W ignore -m uvicorn unlockd.server:app --port 8000" `
    -WorkingDirectory $Root -RedirectStandardOutput (Join-Path $Logs "api.log") -RedirectStandardError (Join-Path $Logs "api.err.log") -WindowStyle Hidden | Out-Null
Wait-Http "http://localhost:8000/healthz"

Stop-Port 3000
Start-Process cmd -ArgumentList "/c npx -y pnpm@10 start -p 3000 > `"$Logs\web.log`" 2>&1" -WorkingDirectory $web -WindowStyle Hidden | Out-Null
Wait-Http "http://localhost:3000"

if (Get-Process cloudflared -ErrorAction SilentlyContinue) {
  Write-Host "Reloaded. Same link: $(Get-Content (Join-Path $Logs 'public-url.txt') -ErrorAction SilentlyContinue)" -ForegroundColor Green
} else {
  # the link in public-url.txt belongs to a tunnel that has stopped, so printing it would mislead
  Write-Host "Reloaded locally (http://127.0.0.1:3000), but no public tunnel is running. Run scripts\demo-up.ps1 for a public link." -ForegroundColor Yellow
}
Write-Host "Note: these two restarted servers are not stopped by Ctrl+C in demo-up; to stop everything, close demo-up and run: Get-NetTCPConnection -State Listen -LocalPort 8000,3000 | % { taskkill /PID `$_.OwningProcess /T /F }"
