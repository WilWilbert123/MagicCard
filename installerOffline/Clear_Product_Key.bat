@echo off
setlocal
title Bismac Card - Clear Product Key
echo ============================================================
echo   BISMAC CARD - CLEAR PRODUCT KEY / RESET LICENSE
echo ============================================================
echo.
echo This removes ALL saved product keys (trial, duration, lifetime)
echo from this PC so you can enter a new key (e.g. Lifetime, Pro).
echo Employees, photos, templates and other data are NOT touched.
echo.

set "DB=%ProgramData%\MagicCard\magiccard.db"
if not exist "%DB%" (
  echo ERROR: No Bismac Card database found at:
  echo   %DB%
  echo Nothing to clear.
  goto :end
)

set "NODE="
if exist "%~dp0node\node.exe" set "NODE=%~dp0node\node.exe"
if not defined NODE if exist "%~dp0MagicCard-Offline-App\node\node.exe" set "NODE=%~dp0MagicCard-Offline-App\node\node.exe"
if not defined NODE if exist "%~dp0MagicCard-Standalone-Offline\node\node.exe" set "NODE=%~dp0MagicCard-Standalone-Offline\node\node.exe"
if not defined NODE if exist "%LocalAppData%\MagicCardDesktop\node\node.exe" set "NODE=%LocalAppData%\MagicCardDesktop\node\node.exe"
if not defined NODE for %%N in (node.exe) do if not "%%~$PATH:N"=="" set "NODE=%%~$PATH:N"
if not defined NODE (
  echo ERROR: Could not find node.exe. Install Bismac Card first.
  goto :end
)

set /p CONFIRM="Clear the product key on this PC now? (Y/N): "
if /I not "%CONFIRM%"=="Y" (
  echo Cancelled. Nothing was changed.
  goto :end
)

echo.
echo [1/4] Closing Bismac Card...
taskkill /F /IM MagicCardDesktop.exe >nul 2>&1
taskkill /F /IM KioskAgent.exe >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.ExecutablePath -like '*MagicCardDesktop*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
ping -n 3 127.0.0.1 >nul

echo [2/4] Backing up database...
for /f %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "STAMP=%%T"
copy /Y "%DB%" "%DB%.before-key-reset_%STAMP%.bak" >nul
echo   Backup: %DB%.before-key-reset_%STAMP%.bak

echo [3/4] Removing saved product keys and clock guard...
"%NODE%" -e "const S=require('node:sqlite');const d=new S.DatabaseSync(process.argv[1]);let a=0,b=0,c=0;try{a=d.prepare(`DELETE FROM system_licenses`).run().changes}catch(e){console.log('  system_licenses: '+e.message)}try{b=d.prepare(`DELETE FROM system_settings WHERE substr(key,1,14)='system_license'`).run().changes}catch(e){console.log('  system_settings: '+e.message)}try{c=d.prepare(`DELETE FROM system_settings WHERE substr(key,1,20)='license_clock_guard_'`).run().changes}catch(e){console.log('  clock_guard: '+e.message)}d.exec('PRAGMA wal_checkpoint(TRUNCATE)');d.close();console.log('  Removed '+a+' license record(s), '+b+' legacy setting(s), '+c+' clock guard(s).')" "%DB%"
if errorlevel 1 (
  echo.
  echo ERROR: Failed to clear the product key. Your backup is safe at:
  echo   %DB%.before-key-reset_%STAMP%.bak
  goto :end
)

echo [4/4] Clearing trial history (Windows Registry)...
reg delete "HKCU\Software\BismacCard\LicenseHistory" /f >nul 2>&1
echo   Trial / timed key history cleared.

echo.
echo ============================================================
echo   DONE! Product key + trial history cleared.
echo   (ADMIN TOOL - do not give this file to customers)
echo   Open Bismac Card and enter the new Product Keys.
echo ============================================================

:end
echo.
pause
endlocal
