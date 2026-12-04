@echo off
setlocal
title Bismac Card - SQLite Database Viewer

set "DB=%ProgramData%\MagicCard\magiccard.db"
if not exist "%DB%" (
  echo ============================================================
  echo   ERROR: SQLite database not found at:
  echo     %DB%
  echo   Install and launch Bismac Card at least once first.
  echo ============================================================
  pause
  exit /b 1
)

set "NODE="
if exist "%~dp0node\node.exe" set "NODE=%~dp0node\node.exe"
if not defined NODE if exist "%~dp0MagicCard-Offline-App\node\node.exe" set "NODE=%~dp0MagicCard-Offline-App\node\node.exe"
if not defined NODE if exist "%~dp0MagicCard-Standalone-Offline\node\node.exe" set "NODE=%~dp0MagicCard-Standalone-Offline\node\node.exe"
if not defined NODE if exist "%LocalAppData%\MagicCardDesktop\node\node.exe" set "NODE=%LocalAppData%\MagicCardDesktop\node\node.exe"
if not defined NODE for %%N in (node.exe) do if not "%%~$PATH:N"=="" set "NODE=%%~$PATH:N"
if not defined NODE (
  echo ERROR: Could not find node.exe. Install Bismac Card first.
  pause
  exit /b 1
)

set "VIEWER="
if exist "%~dp0db-viewer.mjs" set "VIEWER=%~dp0db-viewer.mjs"
if not defined VIEWER if exist "%~dp0MagicCard-Offline-App\db-viewer.mjs" set "VIEWER=%~dp0MagicCard-Offline-App\db-viewer.mjs"
if not defined VIEWER if exist "%~dp0MagicCard-Standalone-Offline\db-viewer.mjs" set "VIEWER=%~dp0MagicCard-Standalone-Offline\db-viewer.mjs"
if not defined VIEWER if exist "%LocalAppData%\MagicCardDesktop\db-viewer.mjs" set "VIEWER=%LocalAppData%\MagicCardDesktop\db-viewer.mjs"
if not defined VIEWER if exist "%~dp0..\apps\desktop\scripts\db-viewer.mjs" set "VIEWER=%~dp0..\apps\desktop\scripts\db-viewer.mjs"
if not defined VIEWER (
  echo ERROR: Could not find db-viewer.mjs.
  pause
  exit /b 1
)

rem Stop any previous Bismac DB Viewer instance so port 3457 is always free
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*db-viewer.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1

"%NODE%" "%VIEWER%" "%DB%"
pause
