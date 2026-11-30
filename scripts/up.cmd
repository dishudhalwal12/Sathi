@echo off
rem ---------------------------------------------------------------------------
rem Saathi - one-click Docker setup for Windows.
rem Double-click this file (or START-WINDOWS.cmd in the repo root). It starts
rem Docker Desktop if needed, pulls the prebuilt API image, builds the web
rem image, waits until the site is healthy, and opens the browser.
rem ---------------------------------------------------------------------------
setlocal
set "SCRIPT_DIR=%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%up.ps1" -Pause %*
if errorlevel 1 (
  echo.
  echo Setup failed - read the messages above, then try again.
  pause
)
endlocal
