# Share Jia online: run everything on this laptop and publish it through ngrok's free fixed address
# (the same link on every restart). One-time setup: ngrok config add-authtoken <your token>.
#   powershell -ExecutionPolicy Bypass -File scripts\demo-up.ps1          (Ctrl+C to stop everything)
#   -Dev           run the web app in dev mode instead of a production build
param([switch]$Dev)
$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
$Logs = Join-Path $Root "data\logs"
New-Item -ItemType Directory -Force $Logs | Out-Null
$procs = @()

# Load .env into this process only (values are never printed).
Get-Content (Join-Path $Root ".env") | Where-Object { $_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$' } | ForEach-Object {
    $null = $_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$'; [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim('"'), "Process") }
if (-not $env:DEMO_PASSCODE) { Write-Host "No DEMO_PASSCODE in .env: the public link is open, so anyone with it can use your API keys (the spending caps still apply)." -ForegroundColor Yellow }

$Ngrok = (Get-Command ngrok.exe -ErrorAction SilentlyContinue).Source
if (-not $Ngrok) { $Ngrok = Join-Path $env:USERPROFILE ".ngrok\ngrok.exe" }
if (-not (Test-Path $Ngrok)) { throw "ngrok.exe not found. Get it from https://ngrok.com/download" }

# ngrok gives every free account one fixed dev domain and uses it by default; NGROK_DOMAIN in .env pins it explicitly.
function Start-Tunnel([int]$Port, [string]$Name) {
    $log = Join-Path $Logs "ngrok-$Name.log"
    Remove-Item $log -ErrorAction SilentlyContinue
    $url = if ($env:NGROK_DOMAIN) { " --url https://$env:NGROK_DOMAIN" } else { "" }
    $p = Start-Process $Ngrok -ArgumentList "http $Port$url --log `"$log`"" -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep 1
        if ($p.HasExited) { break }
        try { $t = (Invoke-RestMethod http://127.0.0.1:4040/api/tunnels -TimeoutSec 2).tunnels | Select-Object -First 1 } catch { $t = $null }
        if ($t) { return @{ Proc = $p; Url = $t.public_url } }
    }
    throw "Tunnel for $Name did not come up (is the authtoken set? ngrok config add-authtoken ...); see $log"
}

function Wait-Http([string]$Url, [int]$Seconds = 120) {
    for ($i = 0; $i -lt $Seconds; $i++) {
        try { Invoke-WebRequest $Url -UseBasicParsing -TimeoutSec 5 | Out-Null; return } catch { Start-Sleep 1 }
    }
    throw "$Url did not answer within $Seconds s"
}

# Keep Windows awake while the demo runs (no admin needed).
Add-Type -Namespace Win32 -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[Win32.Power]::SetThreadExecutionState([uint32]2147483651) | Out-Null   # ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED

try {
    $env:JIA_PUBLIC = "1"
    $env:JIA_ALLOW_AUTOFILL = "1"

    $procs += Start-Process (Join-Path $Root ".venv\Scripts\python.exe") -ArgumentList "-W ignore -m uvicorn unlockd.server:app --port 8000" `
        -WorkingDirectory $Root -RedirectStandardOutput (Join-Path $Logs "api.log") -RedirectStandardError (Join-Path $Logs "api.err.log") -WindowStyle Hidden -PassThru
    Wait-Http "http://localhost:8000/healthz"

    $web = Join-Path $Root "web"
    $cmd = if ($Dev) { "dev -p 3000" } else { "start -p 3000" }
    # Rebuild when there is no build yet or any source file is newer than it, so the judges never see stale code.
    $buildId = Join-Path $web ".next\BUILD_ID"
    $newest = Get-ChildItem (Join-Path $web "app"), (Join-Path $web "components"), (Join-Path $web "lib") -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $Dev -and (-not (Test-Path $buildId) -or $newest.LastWriteTime -gt (Get-Item $buildId).LastWriteTime)) {
        Write-Host "Building the web app (about a minute)..."
        & npx -y pnpm@10 --dir $web build
        if ($LASTEXITCODE -ne 0) { throw "The web app build failed; see the output above." }
    }
    $procs += Start-Process cmd -ArgumentList "/c npx -y pnpm@10 $cmd > `"$Logs\web.log`" 2>&1" -WorkingDirectory $web -WindowStyle Hidden -PassThru
    Wait-Http "http://localhost:3000"

    $t1 = Start-Tunnel 3000 "web"; $procs += $t1.Proc
    try { Wait-Http $t1.Url 60 } catch { Write-Host "Public link is slow to answer; it usually starts working within a minute." -ForegroundColor Yellow }

    Write-Host ""
    Write-Host "  Jia is live" -ForegroundColor Green
    Write-Host "  Link:      $($t1.Url)"
    Write-Host "  Passcode:  $(if ($env:DEMO_PASSCODE) { "the DEMO_PASSCODE in .env" } else { "none (open link)" })"
    Write-Host "  Logs:      $Logs"
    Write-Host "  Keep this window open and the laptop on power + Wi-Fi. Ctrl+C stops everything."
    $t1.Url | Set-Content (Join-Path $Logs "public-url.txt")
    while ($true) {
        Start-Sleep 300   # every 5 min: free ngrok counts each request against its monthly limit
        try { Invoke-WebRequest "$($t1.Url)/api/info" -UseBasicParsing -TimeoutSec 15 | Out-Null }
        catch { Write-Host "$(Get-Date -Format t)  public link not answering; check Wi-Fi (ngrok reconnects by itself)" -ForegroundColor Yellow }
    }
}
finally {
    foreach ($p in $procs) { if ($p -and -not $p.HasExited) { taskkill /PID $p.Id /T /F | Out-Null } }
    [Win32.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null
    Write-Host "Stopped."
}
