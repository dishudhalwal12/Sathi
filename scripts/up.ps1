# ---------------------------------------------------------------------------
# Saathi - one-click Docker setup (Windows).
#
#   .\scripts\up.ps1              # pull the API image, build web, start, open
#   .\scripts\up.ps1 -Rebuild     # force a local build of both images
#   .\scripts\up.ps1 -NoPull      # never contact the registry (offline demo)
#   .\scripts\up.ps1 -Fresh       # wipe the database volume first
#   .\scripts\up.ps1 -Down        # stop the stack
#
# Double-click scripts\up.cmd (or START-WINDOWS.cmd in the repo root) - same
# thing without PowerShell policy prompts.
#
# Nothing else is needed: no .env, no API keys, no Python/Node, no WSL setup
# beyond what Docker Desktop installs itself.
# ---------------------------------------------------------------------------
[CmdletBinding()]
param(
    [switch]$NoBuild,
    [switch]$Rebuild,
    [switch]$NoPull,
    [switch]$Fresh,
    [switch]$NoOpen,
    [switch]$Down,
    [switch]$Pause
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

# Escape hatch for offline demos / air-gapped laptops.
if ($env:SAATHI_LOCAL_BUILD -eq '1') { $NoPull = $true }

function Info($message) { Write-Host "> $message" -ForegroundColor Magenta }
function Ok($message) { Write-Host "OK $message" -ForegroundColor Green }
function Warn($message) { Write-Host "! $message" -ForegroundColor Yellow }
function Step($message) { Write-Host "  $message" -ForegroundColor DarkGray }
function Fail($message) {
    Write-Host ""
    Write-Host "SETUP FAILED: $message" -ForegroundColor Red
    Write-Host ""
    Write-Host "Copy these if you need help:" -ForegroundColor Yellow
    Write-Host "  docker version"
    Write-Host "  docker compose version"
    Write-Host "  docker info"
    if ($Pause) { Read-Host "Press Enter to close" }
    exit 1
}

# -- 1. Docker CLI -----------------------------------------------------------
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
    $desktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if (-not (Test-Path $desktop)) {
        Warn "Docker Desktop is not installed. Opening the download page..."
        Start-Process 'https://www.docker.com/products/docker-desktop/' -ErrorAction SilentlyContinue
        Fail "Install Docker Desktop (pick the WSL 2 backend), restart Windows if it asks, then double-click START-WINDOWS.cmd again."
    }
    Fail "Docker's CLI was not found even though Docker Desktop is installed. Open Docker Desktop once, then re-run."
}

# -- 2. Docker engine: start Docker Desktop automatically -------------------
function Test-Engine {
    & docker info 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
}

if ($Down) {
    if (-not (Test-Engine)) { Fail "Docker Desktop is not running - nothing to stop." }
    Info "stopping the Saathi stack"
    & docker compose down --remove-orphans --timeout 10 2>$null | Out-Null
    Ok "stopped (the database volume is kept; use -Fresh next run to reset it)"
    if ($Pause) { Read-Host "Press Enter to close" }
    exit 0
}

if (-not (Test-Engine)) {
    $desktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if (-not (Test-Path $desktop)) {
        Fail "Docker Desktop is installed but its app was not found at $desktop. Reinstall Docker Desktop."
    }
    Info "Docker Desktop is not running - starting it for you (this can take a minute)"
    Start-Process $desktop -ErrorAction SilentlyContinue

    $waited = 0
    Write-Host "  waiting for the Docker engine" -NoNewline
    while (-not (Test-Engine)) {
        if ($waited -ge 300) {
            Write-Host ""
            Fail "Docker did not become ready within 5 minutes. Open Docker Desktop, wait until it says 'Engine running', then retry."
        }
        Write-Host "." -NoNewline
        Start-Sleep -Seconds 3
        $waited += 3
    }
    Write-Host ""
    Ok "Docker engine is ready"
}

& docker compose version 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Fail "Docker Compose v2 is missing. It ships with Docker Desktop - update Docker Desktop and retry."
}

$osType = (& docker info --format '{{.OSType}}' 2>$null)
if ($osType -and $osType.Trim() -ne 'linux') {
    Fail "Docker Desktop is in Windows-containers mode. Right-click the Docker tray icon -> 'Switch to Linux containers', then retry."
}

# -- 3. Ports: never fight a foreign process (dev server, local Postgres) ---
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
        if ($port -gt 65000) { Fail "no free port left - stop something and re-run" }
    }
    return $port
}

# Always start from a clean slate: this also removes containers left behind by
# an older compose file, which would otherwise keep holding :3000/:8000.
Info "stopping any previous Saathi containers"
& docker compose down --remove-orphans --timeout 10 2>$null | Out-Null
foreach ($legacy in @('saathi-api', 'saathi-web', 'saathi-db')) {
    & docker rm -f $legacy 2>$null | Out-Null
}

if ($Fresh) {
    Info "removing the database volume"
    & docker compose down -v --remove-orphans 2>$null | Out-Null
}

$apiPort = $env:API_PORT
$webPort = $env:WEB_PORT
if (-not $apiPort) { $apiPort = Get-FreePort 8000 'API' }
if (-not $webPort) { $webPort = Get-FreePort 3000 'web' }
$env:API_PORT = "$apiPort"
$env:WEB_PORT = "$webPort"
$env:NEXT_PUBLIC_API_URL = "http://localhost:$apiPort"
$env:NEXT_PUBLIC_APP_URL = "http://localhost:$webPort"

# -- 4. Images --------------------------------------------------------------
$apiImage = $env:SAATHI_API_IMAGE
if (-not $apiImage) { $apiImage = 'ghcr.io/dishudhalwal12/saathi-api:latest' }
$env:SAATHI_API_IMAGE = $apiImage

function Test-ApiImage {
    & docker image inspect $apiImage 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
}

$pulled = $false
if (-not $NoPull -and -not $Rebuild -and -not $NoBuild) {
    Info "pulling the prebuilt API image (fast path - ~2 GB, no local build)"
    & docker pull --quiet $apiImage
    if ($LASTEXITCODE -eq 0 -and (Test-ApiImage)) {
        $pulled = $true
    } else {
        Warn "could not pull $apiImage - falling back to a local build"
    }
}

# Windows on ARM: the published image is amd64. Drop it and build natively
# instead of running Whisper/Kokoro under emulation.
if ($pulled -and $env:PROCESSOR_ARCHITECTURE -eq 'ARM64') {
    $imgArch = (& docker image inspect -f '{{.Architecture}}' $apiImage 2>$null | Select-Object -First 1)
    if ($imgArch -and $imgArch.Trim() -eq 'amd64') {
        Warn "pulled image is amd64 on an ARM64 PC - building locally instead"
        & docker rmi -f $apiImage 2>$null | Out-Null
    }
}

if ($NoBuild -and -not (Test-ApiImage)) {
    Fail "no local API image and -NoBuild was given. Re-run without -NoBuild."
}

Info "building the web image (Next.js, no model downloads)..."
& docker compose build web
if ($LASTEXITCODE -ne 0) {
    & docker compose logs --no-color --tail=60
    Fail "the web image failed to build (usually no network to npmjs.com)"
}

if ($Rebuild) {
    Info "building both images locally (-Rebuild) - the API image bakes ~600 MB of speech models, expect 10-20 min on a fresh machine"
    & docker compose build
    if ($LASTEXITCODE -ne 0) {
        & docker compose logs --no-color --tail=60
        Fail "the local build failed - the log above says why"
    }
} elseif (-not (Test-ApiImage)) {
    Info "building the API image locally (first run: pip + ~600 MB of Whisper/Kokoro weights; 10-20 min)"
    & docker compose build api
    if ($LASTEXITCODE -ne 0) {
        Fail "the API image failed to build. Check your connection to pypi.org and huggingface.co, then retry."
    }
}

# -- 5. Start ---------------------------------------------------------------
Info "starting the stack"
& docker compose up -d --no-build --remove-orphans
if ($LASTEXITCODE -ne 0) {
    Start-Sleep -Seconds 1
    & docker compose ps
    & docker compose logs --no-color --tail=80
    Fail "docker compose up failed - the log above says why"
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

Info "waiting for the API to become healthy (models warm once)..."
$deadline = (Get-Date).AddSeconds(600)
while (-not (Test-Url "http://localhost:$apiPort/api/health")) {
    if ((Get-Date) -gt $deadline) {
        & docker compose ps
        & docker compose logs --no-color --tail=80
        Fail "the API did not become healthy within 10 minutes - logs above"
    }
    Start-Sleep -Seconds 2
}

Info "waiting for the web app..."
$deadline = (Get-Date).AddSeconds(180)
while (-not (Test-Url "http://localhost:$webPort/")) {
    if ((Get-Date) -gt $deadline) {
        & docker compose ps
        & docker compose logs --no-color --tail=80
        Fail "the web app did not answer within 3 minutes - logs above"
    }
    Start-Sleep -Seconds 2
}

try {
    $client = New-Object System.Net.WebClient
    $client.Proxy = $null
    $health = $client.DownloadString("http://localhost:$apiPort/api/health") | ConvertFrom-Json
    if (-not $health.stt_ready) { Warn "speech-to-text is not ready yet (models still warming?)" }
    if (-not $health.tts_ready) { Warn "text-to-speech is not ready yet (models still warming?)" }
} catch {
    Warn "could not read /api/health - the stack is up, so check the logs if something looks off"
}

Ok "Saathi is running"
Write-Host ""
Write-Host "  Web app      http://localhost:$webPort"
Write-Host "  API docs     http://localhost:$apiPort/docs"
Write-Host "  Health       http://localhost:$apiPort/api/health"
Write-Host "  Logs         docker compose logs -f"
Write-Host "  Stop         .\scripts\up.ps1 -Down"
Write-Host "  Reset        .\scripts\up.ps1 -Fresh"
Write-Host "  Rebuild      .\scripts\up.ps1 -Rebuild"
Write-Host ""

if (-not $NoOpen) {
    Start-Process "http://localhost:$webPort"
}
if ($Pause) {
    Read-Host "Saathi is up. Press Enter to close this window"
}
