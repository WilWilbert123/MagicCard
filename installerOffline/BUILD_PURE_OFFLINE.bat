@echo off
title MagicCard Pure Offline Standalone Builder (No Supabase)
cd /d "%~dp0.."

echo ============================================================
echo   BUILDING PURE STANDALONE OFFLINE INSTALLER
echo   - ZERO Supabase URL / Anon Key (.env.local excluded)
echo   - Local SQLite database (auto-created on client PC)
echo   - Prompts for Product Keys (vol C:) on first launch
echo ============================================================
echo.

node apps/desktop/scripts/prepare-bundle.mjs --pure-offline
if errorlevel 1 (
  echo.
  echo ERROR: Pure Offline build failed.
  pause
  exit /b 1
)

echo.
echo ============================================================
echo   DONE! Open installerOffline\MagicCard-Standalone-Offline\
echo   and double-click Install_MagicCard.bat to install!
echo ============================================================
explorer "%~dp0MagicCard-Standalone-Offline"
pause
