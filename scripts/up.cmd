@echo off
rem ---------------------------------------------------------------------------
rem Saathi - one-click Docker setup for Windows.
rem Double-click this file (or run it from cmd). It starts Docker Desktop's
rem stack, waits until the site is healthy, and opens the browser.
rem ---------------------------------------------------------------------------
setlocal
set "SCRIPT_DIR=%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%up.ps1" %*
if errorlevel 1 (
  echo.
  echo Setup failed - read the messages above, then try again.
  pause
)
endlocal
