@echo off
title MagicCard Offline Installer Builder
cd /d "%~dp0.."

echo ========================================================
echo   BUILDING MAGICCARD HYBRID OFFLINE INSTALLER
echo   (Zero GitHub downloads - Pulls live Supabase snapshot)
echo ========================================================
echo.

call npm run build:desktop
if errorlevel 1 (
  echo.
  echo ERROR: Desktop build failed.
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   DONE! Open installerOffline\MagicCard-Offline-App\
echo   and double-click Install_MagicCard.bat to install!
echo ========================================================
explorer "%~dp0MagicCard-Offline-App"
pause
