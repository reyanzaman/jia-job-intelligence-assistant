# Install (first run only) and start Jia on this computer, then open it in the browser.
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1        (Ctrl+C to stop)
$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created .env. Open it, fill in LLM_API_KEY and JSEARCH_KEY, then run this script again." -ForegroundColor Yellow
    exit 1
}
if (-not (Test-Path ".venv")) {
    Write-Host "Installing the Python parts (first run only)..."
    python -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw "Python 3.12 is needed: https://www.python.org/downloads/" }
    & .venv\Scripts\python -m pip install -q -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw "Installing the Python packages failed; see above." }
}
if (-not (Test-Path "web\.next\BUILD_ID")) {
    Write-Host "Installing and building the web app (first run only, a few minutes)..."
    & npx -y pnpm@10 --dir web install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { throw "Node.js 22 is needed: https://nodejs.org" }
    & npx -y pnpm@10 --dir web build
    if ($LASTEXITCODE -ne 0) { throw "The web app build failed; see above." }
}

$api = Start-Process .venv\Scripts\python.exe -ArgumentList "-m uvicorn unlockd.server:app --port 8000" -NoNewWindow -PassThru
try {
    Start-Job { Start-Sleep 8; Start-Process "http://localhost:3000" } | Out-Null
    Write-Host "`n  Jia is starting at http://localhost:3000  (Ctrl+C to stop)`n" -ForegroundColor Green
    & npx -y pnpm@10 --dir web start
}
finally { taskkill /PID $api.Id /T /F | Out-Null }
