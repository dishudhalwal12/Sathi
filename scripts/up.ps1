# ---------------------------------------------------------------------------
# Saathi — one-command Docker setup (Windows).
#
#   .\scripts\up.ps1              # build if needed, start everything, wait healthy
#   .\scripts\up.ps1 -NoBuild     # reuse images already on this machine
#   .\scripts\up.ps1 -Fresh       # wipe the database volume first
#   .\scripts\up.ps1 -Down        # stop the stack
#
# Or double-click scripts\up.cmd — same thing without PowerShell policy prompts.
#
# Nothing else is needed: no .env, no API keys, no Python/Node. The api image
# bakes Whisper + Kokoro, compose applies the database schema, and the
# deterministic receptionist books without an LLM key.
# ---------------------------------------------------------------------------
[CmdletBinding()]
param(
    [switch]$NoBuild,
    [switch]$Fresh,
    [switch]$NoOpen,
    [switch]$Down
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

function Info($message) { Write-Host "> $message" -ForegroundColor Magenta }
function Ok($message) { Write-Host "OK $message" -ForegroundColor Green }
function Warn($message) { Write-Host "! $message" -ForegroundColor Yellow }
function Fail($message) {
    Write-Host "X $message" -ForegroundColor Red
    exit 1
}

# ── Docker present and running ──────────────────────────────────────────────
$docker = Get-Command docker.exe -ErrorAction SilentlyContinue
if (-not $docker) {
    $candidates = @(
        (Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin'),
        (Join-Path $env:LOCALAPPDATA 'Docker\bin')
    )
    foreach ($candidate in $candidates) {
        if (Test-Path (Join-Path $candidate 'docker.exe')) {
            $env:PATH = "$candidate;$env:PATH"
            $docker = Get-Command docker.exe -ErrorAction SilentlyContinue
            break
        }
    }
}
if (-not $docker) {
    Fail "Docker is not installed. Install Docker Desktop with WSL2, then run this again: https://www.docker.com/products/docker-desktop/"
}

& docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Fail "Docker Desktop is not running (or still starting). Open it, wait for 'Engine running', then re-run this script."
}

& docker compose version *> $null
if ($LASTEXITCODE -ne 0) {
    Fail "Docker Compose v2 is required — it ships with Docker Desktop, so update Docker Desktop."
}

if ($Down) {
    Info "stopping the Saathi stack"
    & docker compose down --remove-orphans
    Ok "stopped (the database volume is kept; use -Fresh next time to reset it)"
    exit 0
}

# ── Ports: never fight a foreign process (dev server, local Postgres) ───────
function Test-PortBusy([int]$Port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        if (-not $async.AsyncWaitHandle.WaitOne(300)) { return $false }
        $client.EndConnect($async)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Get-FreePort([int]$Preferred, [string]$Label) {
    $port = $Preferred
    while (Test-PortBusy $port) {
        Warn "port $port is in use by another program ($Label); trying $($port + 1)"
        $port = $port + 1
        if ($port -gt 65000) { Fail "no free port left — stop something and re-run" }
    }
    return $port
}

# Always start from a clean slate: this also removes containers left behind by
# an older compose file, which would otherwise keep holding :3000/:8000.
Info "stopping any previous Saathi containers"
& docker compose down --remove-orphans --timeout 10 *> $null

# Compose ignores containers from an older compose file that lack a config
# hash (they were created with fixed container_name before this setup); they
# would keep holding :3000/:8000, so remove them by their legacy names.
foreach ($legacy in @('saathi-api', 'saathi-web', 'saathi-db')) {
    & docker rm -f $legacy *> $null
}

if ($Fresh) {
    Info "removing the database volume"
    & docker compose down -v --remove-orphans *> $null
}

$apiPort = $env:API_PORT
$webPort = $env:WEB_PORT
if (-not $apiPort) { $apiPort = Get-FreePort 8000 'API' }
if (-not $webPort) { $webPort = Get-FreePort 3000 'web' }
$env:API_PORT = "$apiPort"
$env:WEB_PORT = "$webPort"
$env:NEXT_PUBLIC_API_URL = "http://localhost:$apiPort"
$env:NEXT_PUBLIC_APP_URL = "http://localhost:$webPort"

if ($NoBuild) {
    Info "starting the stack from existing images"
    & docker compose up -d
} else {
    Info "starting the stack (first run builds images and bakes ~600 MB of models)"
    & docker compose up -d --build
}
if ($LASTEXITCODE -ne 0) {
    Start-Sleep -Seconds 1
    & docker compose logs --no-color --tail=80
    Fail "docker compose up failed — the logs above say why"
}

function Test-Url([string]$Url) {
    # System proxy settings must not intercept localhost (common on work laptops).
    try {
        $request = [System.Net.WebRequest]::Create($Url)
        $request.Proxy = $null
        $request.Timeout = 3000
        $response = $request.GetResponse()
        $status = [int]$response.StatusCode
        $response.Close()
        return ($status -ge 200 -and $status -lt 400)
    } catch {
        return $false
    }
}

function Wait-Health([string]$Url, [int]$TimeoutSeconds) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-Url $Url) { return $true }
        Start-Sleep -Seconds 2
    }
    return $false
}

Info "waiting for the API to become healthy (models warm once)..."
if (-not (Wait-Health "http://localhost:$apiPort/api/health" 600)) {
    & docker compose logs --no-color --tail=80
    Fail "the API did not become healthy within 10 minutes — logs above"
}

Info "waiting for the web app..."
if (-not (Wait-Health "http://localhost:$webPort/" 180)) {
    & docker compose logs --no-color --tail=80
    Fail "the web app did not answer within 3 minutes — logs above"
}

try {
    $client = New-Object System.Net.WebClient
    $client.Proxy = $null
    $health = $client.DownloadString("http://localhost:$apiPort/api/health") | ConvertFrom-Json
    if (-not $health.stt_ready) { Warn "speech-to-text is not ready yet (models still warming?)" }
    if (-not $health.tts_ready) { Warn "text-to-speech is not ready yet (models still warming?)" }
} catch {
    Warn "could not read /api/health — the stack is up, so check the logs if something looks off"
}

Ok "Saathi is running"
Write-Host ""
Write-Host "  Web app      http://localhost:$webPort"
Write-Host "  API docs     http://localhost:$apiPort/docs"
Write-Host "  Health       http://localhost:$apiPort/api/health"
Write-Host "  Logs         docker compose logs -f"
Write-Host "  Stop         .\scripts\up.ps1 -Down"
Write-Host "  Reset        .\scripts\up.ps1 -Fresh"
Write-Host ""

if (-not $NoOpen) {
    Start-Process "http://localhost:$webPort"
}
