@echo off
title Bismac Card - Installer
echo ============================================================
echo   INSTALLING BISMAC CARD (OFFLINE DESKTOP EDITION)
echo ============================================================
echo.

set "SRC_DIR=%~dp0MagicCard-Offline-App"
set "INSTALL_DIR=%LocalAppData%\MagicCardDesktop"
set "DATA_DIR=%ProgramData%\MagicCard"

if not exist "%SRC_DIR%\MagicCardDesktop.exe" (
  echo [ERROR] Application bundle not found at:
  echo         %SRC_DIR%\MagicCardDesktop.exe
  echo.
  echo Please make sure the "MagicCard-Offline-App" folder is next to Bismac-Installer.bat.
  pause
  exit /b 1
)

echo [0/4] Stopping any running Bismac Card processes...
taskkill /F /IM MagicCardDesktop.exe >nul 2>&1
taskkill /F /IM KioskAgent.exe >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.ExecutablePath -like '*MagicCardDesktop*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
timeout /t 1 >nul

echo [1/4] Installing application files to %INSTALL_DIR%...
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
if exist "%INSTALL_DIR%\web-server\.next" rmdir /S /Q "%INSTALL_DIR%\web-server\.next" >nul 2>&1
if exist "%INSTALL_DIR%\web-server\apps\web\.next" rmdir /S /Q "%INSTALL_DIR%\web-server\apps\web\.next" >nul 2>&1
robocopy "%SRC_DIR%" "%INSTALL_DIR%" /E /NFL /NDL /NJH /NJS /nc /ns /np >nul

echo [2/4] Setting up local SQLite database...
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
if not exist "%DATA_DIR%\magiccard.db" (
  if exist "%SRC_DIR%\seed-data\magiccard.db" copy /Y "%SRC_DIR%\seed-data\magiccard.db" "%DATA_DIR%\magiccard.db" >nul
)
if exist "%SRC_DIR%\seed-data\uploads" (
  robocopy "%SRC_DIR%\seed-data\uploads" "%DATA_DIR%\uploads" /E /XC /XN /XO /NFL /NDL /NJH /NJS /nc /ns /np >nul
)

echo [3/4] Creating Bismac Card Desktop and Start Menu shortcuts...
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath('Desktop'); $prog = [Environment]::GetFolderPath('Programs'); $ico = '%INSTALL_DIR%\app.ico'; if (Test-Path ($desk + '\MagicCard ID System.lnk')) { Remove-Item ($desk + '\MagicCard ID System.lnk') -Force }; $s = $ws.CreateShortcut($desk + '\Bismac Card.lnk'); $s.TargetPath = '%INSTALL_DIR%\MagicCardDesktop.exe'; $s.WorkingDirectory = '%INSTALL_DIR%'; $s.IconLocation = $ico; $s.Description = 'Bismac Card - Enterprise ID System'; $s.Save(); $sm = $ws.CreateShortcut($prog + '\Bismac Card.lnk'); $sm.TargetPath = '%INSTALL_DIR%\MagicCardDesktop.exe'; $sm.WorkingDirectory = '%INSTALL_DIR%'; $sm.IconLocation = $ico; $sm.Description = 'Bismac Card - Enterprise ID System'; $sm.Save()"

echo [4/4] Registering Bismac Card in Windows Control Panel (Apps ^& Features)...
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BismacCard" /v "DisplayName" /t REG_SZ /d "Bismac Card" /f >nul
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BismacCard" /v "DisplayVersion" /t REG_SZ /d "1.0.0" /f >nul
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BismacCard" /v "Publisher" /t REG_SZ /d "Bismac" /f >nul
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BismacCard" /v "DisplayIcon" /t REG_SZ /d "%INSTALL_DIR%\app.ico" /f >nul
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BismacCard" /v "InstallLocation" /t REG_SZ /d "%INSTALL_DIR%" /f >nul
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BismacCard" /v "UninstallString" /t REG_SZ /d ""%INSTALL_DIR%\Uninstall_BismacCard.bat"" /f >nul
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BismacCard" /v "NoModify" /t REG_DWORD /d 1 /f >nul
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\BismacCard" /v "NoRepair" /t REG_DWORD /d 1 /f >nul

echo.
echo ============================================================
echo   INSTALLATION COMPLETE! Launching Bismac Card...
echo ============================================================
start "" "%INSTALL_DIR%\MagicCardDesktop.exe"
timeout /t 2 >nul
