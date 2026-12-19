# Run JIA on this laptop and publish it at ngrok's free fixed address (the same link every time). "Start Jia.cmd"
# runs this. Without ngrok installed, it runs JIA on this computer only (scripts\start.ps1, which also does the
# first-run setup). One-time ngrok setup: ngrok config add-authtoken <your token>.
#   powershell -ExecutionPolicy Bypass -File scripts\demo-up.ps1          (Ctrl+C to stop everything)
#   -Dev     run the web app in dev mode instead of a production build
#   -Background  run hidden, so closing the window doesn't take the link down ("Start Jia.cmd" uses this;
#                "Stop Jia.cmd" stops it)
#   -KeepAlive   for the scheduled task "JIA keep-alive": start JIA hidden if it isn't running, silently, no browser
# While it runs, a watchdog checks the API, the web app and the tunnel every 30 s and restarts any that stopped
# (data\logs\watchdog.log). The link stays the same because ngrok always uses the account's fixed domain.
param([switch]$Dev, [switch]$Background, [switch]$KeepAlive, [switch]$NoBrowser)
$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
$Logs = Join-Path $Root "data\logs"
New-Item -ItemType Directory -Force $Logs | Out-Null

$Ngrok = (Get-Command ngrok.exe -ErrorAction SilentlyContinue).Source
if (-not $Ngrok) { $Ngrok = Join-Path $env:USERPROFILE ".ngrok\ngrok.exe" }
$ready = (Test-Path $Ngrok) -and (Test-Path (Join-Path $Root ".env")) -and (Test-Path (Join-Path $Root ".venv")) -and (Test-Path (Join-Path $Root "web\node_modules"))
if (-not $ready) {
    Write-Host "No ngrok (or first run): starting JIA on this computer only. For a public link, install ngrok: https://ngrok.com/download" -ForegroundColor Yellow
    & (Join-Path $PSScriptRoot "start.ps1"); exit $LASTEXITCODE
}

# Load .env into this process only (values are never printed).
Get-Content (Join-Path $Root ".env") | Where-Object { $_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$' } | ForEach-Object {
    $null = $_ -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$'; [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim('"'), "Process") }
# The file data\open-demo turns the passcode off (anyone with the link can use JIA; the spend caps in .env still apply).
# Delete the file and restart JIA to ask for the passcode again.
$Open = Test-Path (Join-Path $Root "data\open-demo")
if ($Open) { $env:JIA_OPEN = "1" }  # the API then ignores DEMO_PASSCODE (an empty value would be reloaded from .env)
elseif (-not $env:DEMO_PASSCODE) { throw "Set DEMO_PASSCODE in .env before sharing, so strangers can't use your API keys." }

if ($Background -or $KeepAlive) {
    $url = Join-Path $Logs "public-url.txt"
    # The watchdog touches this file every 30 s. A file check works across sessions (the keep-alive task runs JIA in
    # a session the desktop can't see into), unlike looking for the process.
    $hb = Join-Path $Logs "heartbeat"
    $running = (Test-Path $hb) -and ((Get-Date) - (Get-Item $hb).LastWriteTime).TotalSeconds -lt 120
    $stop = Join-Path $Logs "stop"   # left by "Stop Jia.cmd": the keep-alive task leaves JIA off until it is started again
    if ($KeepAlive -and (Test-Path $stop)) { exit 0 }
    Remove-Item $stop -ErrorAction SilentlyContinue
    if ($KeepAlive) {
        if (-not $running) {
            Add-Content (Join-Path $Logs "watchdog.log") "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  keep-alive task: JIA was not running; starting it"
            Start-Process powershell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" -NoBrowser" -WindowStyle Hidden
        }
        exit 0
    }
    if ($running) { Write-Host "JIA is already running at $(Get-Content $url)" -ForegroundColor Green; Start-Process (Get-Content $url); exit 0 }
    $t0 = Get-Date
    Start-Process powershell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`"" -WindowStyle Hidden
    Write-Host "Starting JIA in the background (up to a minute)..."
    for ($i = 0; $i -lt 180; $i++) {
        Start-Sleep 1
        if ((Test-Path $url) -and (Get-Item $url).LastWriteTime -gt $t0) {
            Write-Host "`n  JIA is live at $(Get-Content $url)" -ForegroundColor Green
            Write-Host "  It keeps running after you close this window. Double-click 'Stop Jia.cmd' to stop it."
            Write-Host "  Keep the laptop on, plugged in and online. Log: data\logs\watchdog.log"
            exit 0
        }
    }
    throw "JIA did not come up within 3 minutes; see data\logs\watchdog.log and data\logs\api.err.log"
}


# ngrok gives every free account one fixed dev domain and uses it by default; NGROK_DOMAIN in .env pins it explicitly.
function Start-Tunnel {
    $log = Join-Path $Logs "ngrok-web.log"
    $url = if ($env:NGROK_DOMAIN) { " --url https://$env:NGROK_DOMAIN" } else { "" }
    $p = Start-Process $Ngrok -ArgumentList "http 3000$url --log `"$log`"" -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep 1
        if ($p.HasExited) { break }
        try { $t = (Invoke-RestMethod http://127.0.0.1:4040/api/tunnels -TimeoutSec 2).tunnels | Select-Object -First 1 } catch { $t = $null }
        if ($t) { return $t.public_url }
    }
    throw "The tunnel did not come up (is the authtoken set? ngrok config add-authtoken ...); see $log"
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

# Each part is found by what it serves (its port), so a restart also replaces copies started by hand earlier.
function Stop-Port([int]$Port) {
    Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { taskkill /PID $_.OwningProcess /T /F 2>$null | Out-Null }
}
function Test-Up([string]$Url) { try { Invoke-WebRequest $Url -UseBasicParsing -TimeoutSec 10 | Out-Null; $true } catch { $false } }
function Write-Log([string]$Msg) { $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $Msg"; Write-Host $line; Add-Content (Join-Path $Logs "watchdog.log") $line }

function Start-Api {
    Stop-Port 8000
    Start-Process (Join-Path $Root ".venv\Scripts\python.exe") -ArgumentList "-W ignore -m uvicorn unlockd.server:app --port 8000" `
        -WorkingDirectory $Root -RedirectStandardOutput (Join-Path $Logs "api.log") -RedirectStandardError (Join-Path $Logs "api.err.log") -WindowStyle Hidden | Out-Null
    Wait-Http "http://localhost:8000/healthz"
}
function Start-Web {
    Stop-Port 3000
    $cmd = if ($Dev) { "dev -p 3000" } else { "start -p 3000" }
    Start-Process cmd -ArgumentList "/c npx next $cmd >> `"$Logs\web.log`" 2>&1" -WorkingDirectory (Join-Path $Root "web") -WindowStyle Hidden | Out-Null
    Wait-Http "http://localhost:3000"
}
function Restart-Tunnel {
    Get-Process ngrok -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep 2
    Start-Tunnel
}

$Heartbeat = Join-Path $Logs "heartbeat"
$StopFlag = Join-Path $Logs "stop"   # "Stop Jia.cmd" creates it; a file works across sessions, a process kill doesn't
Remove-Item $StopFlag -ErrorAction SilentlyContinue
try {
    Set-Content $Heartbeat (Get-Date -Format s)   # claims the slot at once, so a second start in the next minute backs off
    $env:JIA_PUBLIC = "1"   # the API refuses to start in public mode without a passcode
    $web = Join-Path $Root "web"
    # Rebuild when there is no build yet or any source file is newer than it, so the judges never see stale code.
    $buildId = Join-Path $web ".next\BUILD_ID"
    $newest = Get-ChildItem (Join-Path $web "app"), (Join-Path $web "components"), (Join-Path $web "lib") -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $Dev -and (-not (Test-Path $buildId) -or $newest.LastWriteTime -gt (Get-Item $buildId).LastWriteTime)) {
        Write-Host "Building the web app (about a minute)..."
        & npx -y pnpm@10 --dir $web build
        if ($LASTEXITCODE -ne 0) { throw "The web app build failed; see the output above." }
    }
    Start-Api
    Start-Web
    $link = Restart-Tunnel
    Write-Log "JIA is live at $link"
    $link | Set-Content (Join-Path $Logs "public-url.txt")
    Write-Host $(if ($Open) { "  Passcode:  none (data\open-demo is set): anyone with the link can use it" } else { "  Passcode:  the DEMO_PASSCODE in .env" })
    Write-Host "  Keep this window open and the laptop on power + Wi-Fi. Ctrl+C stops everything." -ForegroundColor Green
    if (-not $NoBrowser) { Start-Process $link }

    # Watchdog: local checks every 30 s (they don't count against ngrok's free request limit). Two misses in a row
    # trigger a restart, so one slow answer during a busy AI call doesn't.
    $miss = @{ api = 0; web = 0; tunnel = 0 }
    while ($true) {
        Set-Content $Heartbeat (Get-Date -Format s)
        for ($i = 0; $i -lt 6 -and -not (Test-Path $StopFlag); $i++) { Start-Sleep 5 }
        if (Test-Path $StopFlag) { Write-Log "Stop requested; shutting JIA down"; break }
        $miss.api = if (Test-Up "http://localhost:8000/healthz") { 0 } else { $miss.api + 1 }
        $miss.web = if (Test-Up "http://localhost:3000") { 0 } else { $miss.web + 1 }
        $miss.tunnel = if (Test-Up "http://127.0.0.1:4040/api/tunnels") { 0 } else { $miss.tunnel + 1 }
        foreach ($k in @("api", "web", "tunnel")) {
            if ($miss[$k] -lt 2) { continue }
            Write-Log "$k is not answering; restarting it"
            try {
                switch ($k) { "api" { Start-Api } "web" { Start-Web } "tunnel" { $null = Restart-Tunnel } }
                Write-Log "$k is back"; $miss[$k] = 0
            } catch { Write-Log "$k restart failed: $($_.Exception.Message); trying again in 30 s" }
        }
    }
}
finally {
    Remove-Item $Heartbeat -ErrorAction SilentlyContinue
    Stop-Port 8000; Stop-Port 3000
    Get-Process ngrok -ErrorAction SilentlyContinue | Stop-Process -Force
    [Win32.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null
    Write-Host "Stopped."
}
