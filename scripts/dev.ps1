#!/usr/bin/env pwsh
# ---------------------------------------------------------------------------
# Saathi - run the full stack on Windows (PowerShell port of scripts/dev.sh).
#
#   ./scripts/dev.ps1              # API :8000 + web :3000
#   ./scripts/dev.ps1 -ApiOnly
#   ./scripts/dev.ps1 -WebOnly
#
# Ctrl-C stops both. The bash scripts in this folder assume macOS/Linux
# (`uname`, `tar`, `.venv/bin/python`) and do not work on Windows.
# ---------------------------------------------------------------------------
[CmdletBinding()]
param(
    [switch]$ApiOnly,
    [switch]$WebOnly,
    [int]$ApiPort = 8000,
    [int]$WebPort = 3000
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$python = Join-Path $repo '.venv\Scripts\python.exe'
$webDir = Join-Path $repo 'apps\web'

if (-not $WebOnly -and -not (Test-Path $python)) {
    throw "Python venv missing at .venv\Scripts\python.exe - create it with: uv venv .venv --python 3.12"
}
if (-not $ApiOnly -and -not (Test-Path (Join-Path $webDir 'node_modules'))) {
    throw "Web dependencies missing - run: npm install (in apps\web)"
}

$children = @()
try {
    if (-not $WebOnly) {
        $env:PYTHONPATH = Join-Path $repo 'apps\backend'
        $api = Start-Process -FilePath $python `
            -ArgumentList '-m', 'uvicorn', 'app.main:app', '--reload', '--host', '0.0.0.0', '--port', $ApiPort `
            -WorkingDirectory (Join-Path $repo 'apps\backend') -NoNewWindow -PassThru
        $children += $api
        Write-Host "> API  http://localhost:$ApiPort/api/health  (docs: /docs)" -ForegroundColor Magenta
    }

    if (-not $ApiOnly) {
        $env:NEXT_PUBLIC_API_URL = "http://localhost:$ApiPort"
        $npm = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
        if (-not $npm) { $npm = (Get-Command npm).Source }
        $web = Start-Process -FilePath $npm `
            -ArgumentList 'run', 'dev', '--', '-H', '0.0.0.0', '--port', $WebPort `
            -WorkingDirectory $webDir -NoNewWindow -PassThru
        # `npm run dev` spawns next as a child; track it via its process tree.
        $children += $web
        Write-Host "> Web  http://localhost:$WebPort" -ForegroundColor Magenta
    }

    Write-Host ''
    Write-Host 'Press Ctrl-C to stop.' -ForegroundColor DarkGray
    Wait-Process -Id ($children | ForEach-Object { $_.Id })
}
finally {
    foreach ($child in $children) {
        if ($child -and -not $child.HasExited) {
            # Kill the whole tree (npm -> next -> node).
            & taskkill.exe /PID $child.Id /T /F *> $null
        }
    }
}
