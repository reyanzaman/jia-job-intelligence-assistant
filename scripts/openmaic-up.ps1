# Start the local OpenMAIC classroom generator for Pip on http://localhost:3100.
#   powershell -ExecutionPolicy Bypass -File scripts\openmaic-up.ps1          # start (builds first if no build exists)
#   powershell -ExecutionPolicy Bypass -File scripts\openmaic-up.ps1 -Build   # force a fresh production build
# Pip's .env is loaded into this process only; values are never printed.
param([switch]$Build)
# Continue, not Stop: Windows PowerShell 5.1 turns docker/pnpm stderr progress into errors. Exit codes are checked below.
$ErrorActionPreference = 'Continue'

$root = Split-Path -Parent $PSScriptRoot
$app  = Join-Path $root 'vendor\openmaic'
$pipEnv = Join-Path $root '.env'

# Keys OpenMAIC reads for itself: Pip's values must not override vendor/openmaic/.env.local.
$skip = '^(PORT|HOSTNAME|NODE_ENV|DATABASE_URL|ACCESS_CODE|ALLOWED_FRAME_ANCESTORS|OPENMAIC_.*|OWNER_.*|PERSISTENCE_.*|NEXT_.*)$'

if (Test-Path $pipEnv) {
  foreach ($line in Get-Content $pipEnv) {
    if ($line -match '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
      $name = $Matches[1]; $value = $Matches[2].Trim()
      if ($name -match $skip) { continue }
      if ($value.Length -ge 2 -and (($value[0] -eq '"' -and $value[-1] -eq '"') -or ($value[0] -eq "'" -and $value[-1] -eq "'"))) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      Set-Item -Path "env:$name" -Value $value
    }
  }
} else {
  Write-Warning "No $pipEnv; expecting LLM_API_KEY in the environment."
}

# openmaic.yml uses OpenAI (the same key and models as Pip) and references ${OPENAI_API_KEY}.
if (-not $env:OPENAI_API_KEY) { $env:OPENAI_API_KEY = $env:LLM_API_KEY }
if (-not $env:OPENAI_API_KEY) { throw "OpenMAIC needs Pip's OpenAI key: set LLM_API_KEY in .env. Pip uses its own course meanwhile." }
Write-Host 'Loaded Pip .env (values hidden); OPENAI_API_KEY set for OpenMAIC.'

# Database: OpenMAIC's dev PostgreSQL container on 127.0.0.1:5434 (5432/5433 are local PostgreSQL services).
$env:OPENMAIC_DB_PORT = '5434'
Push-Location $app
try {
  docker compose -p openmaic-dev-db -f docker-compose.db.yml up -d --wait postgres
  if ($LASTEXITCODE -ne 0) { throw 'Could not start the OpenMAIC database container (is Docker Desktop running?).' }

  if ($Build -or -not (Test-Path (Join-Path $app '.next\BUILD_ID'))) {
    npx -y pnpm@10 build
    if ($LASTEXITCODE -ne 0) { throw 'OpenMAIC build failed.' }
  }

  # Loopback only: single-user mode without ACCESS_CODE must not be reachable from the network.
  npx -y pnpm@10 start -p 3100 -H 127.0.0.1
} finally {
  Pop-Location
}
