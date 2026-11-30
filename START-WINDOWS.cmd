@echo off
rem ---------------------------------------------------------------------------
rem Saathi - double-click me on Windows.
rem Starts Docker Desktop if it is asleep, pulls the prebuilt API image,
rem builds the web image, waits for health, and opens the browser.
rem First run on a new machine: 2-4 minutes.
rem ---------------------------------------------------------------------------
call "%~dp0scripts\up.cmd" %*
