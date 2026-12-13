# Pip v2 for the judges: run everything on this laptop and publish it through Cloudflare quick tunnels.
#   powershell -ExecutionPolicy Bypass -File scripts\demo-up.ps1          (Ctrl+C to stop everything)
#   -NoClassroom   skip OpenMAIC (Pip's own classroom still works; only the optional interactive class is hidden)
#   -Dev           run the web app in dev mode instead of a production build
param([switch]$NoClassroom, [switch]$Dev)
$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
$Logs = Join-Path $Root "data\logs"
New-Item -ItemType Directory -Force $Logs | Out-Null
$procs = @()

# Load .env into this process only (values are never printed).
Get-Content (Join-Path $Root ".env") | Where-Object { $_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$' } | ForEach-Object {
    $null = $_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$'; [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim('"'), "Process") }
if (-not $env:DEMO_PASSCODE) { throw "Set DEMO_PASSCODE in .env first: the public link must be locked." }

# The real cloudflared.exe: Start-Process on the npm shim would open cloudflared.ps1 in an editor instead.
$Cloudflared = (Get-Command cloudflared.exe -ErrorAction SilentlyContinue).Source
if (-not $Cloudflared) { $Cloudflared = Join-Path $env:APPDATA "npm\node_modules\cloudflared\bin\cloudflared.exe" }
if (-not (Test-Path $Cloudflared)) { throw "cloudflared.exe not found. Install it: npm i -g cloudflared" }

function Start-Tunnel([int]$Port, [string]$Name) {
    $log = Join-Path $Logs "tunnel-$Name.log"
    Remove-Item $log -ErrorAction SilentlyContinue
    $p = Start-Process $Cloudflared -ArgumentList "tunnel --no-autoupdate --url http://127.0.0.1:$Port --logfile `"$log`"" -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep 1
        $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($m) { return @{ Proc = $p; Url = $m.Matches[0].Value } }
    }
    throw "Tunnel for $Name did not come up; see $log"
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
    $env:PIP_PUBLIC = "1"
    $env:PIP_ALLOW_AUTOFILL = "1"

    if (-not $NoClassroom) {
        $t2 = Start-Tunnel 3100 "classroom"; $procs += $t2.Proc
        $env:OPENMAIC_URL = "http://localhost:3100"
        $env:OPENMAIC_PUBLIC_URL = $t2.Url
        $env:OPENMAIC_ACCESS_CODE = $env:DEMO_PASSCODE   # Pip's server logs in with it
        $env:ACCESS_CODE = $env:DEMO_PASSCODE            # OpenMAIC locks its public link with the same passcode
        $procs += Start-Process powershell -ArgumentList "-ExecutionPolicy Bypass -File `"$Root\scripts\openmaic-up.ps1`"" -WindowStyle Minimized -PassThru
    }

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
    if (-not $NoClassroom) { Wait-Http "http://127.0.0.1:3100" 240 }
    Write-Host "Waiting for the public link to go live (new links take ~30-60 s)..."
    try { Wait-Http $t1.Url 180 } catch { Write-Host "Public link is slow to resolve; it usually starts working within a few minutes." -ForegroundColor Yellow }

    Write-Host ""
    Write-Host "  Pip is live for the judges" -ForegroundColor Green
    Write-Host "  Link:      $($t1.Url)"
    if (-not $NoClassroom) { Write-Host "  Classroom: $($env:OPENMAIC_PUBLIC_URL)  (Pip links to it; same passcode)" }
    Write-Host "  Passcode:  the DEMO_PASSCODE in .env"
    Write-Host "  Logs:      $Logs"
    Write-Host "  Keep this window open and the laptop on power + Wi-Fi. Ctrl+C stops everything."
    $t1.Url | Set-Content (Join-Path $Logs "public-url.txt")
    while ($true) {
        Start-Sleep 30
        try { Invoke-WebRequest "$($t1.Url)/api/info" -UseBasicParsing -TimeoutSec 15 | Out-Null }
        catch { Write-Host "$(Get-Date -Format t)  public link not answering; check Wi-Fi (cloudflared reconnects by itself)" -ForegroundColor Yellow }
    }
}
finally {
    foreach ($p in $procs) { if ($p -and -not $p.HasExited) { taskkill /PID $p.Id /T /F | Out-Null } }
    [Win32.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null
    Write-Host "Stopped."
}
