import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { seedSqliteFromSupabase } from './seed-from-supabase.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '../..');
const webDir = path.join(rootDir, 'apps', 'web');
const agentDir = path.join(rootDir, 'apps', 'kiosk-agent');
const launcherDir = path.join(desktopDir, 'launcher');
const isPureOffline = process.argv.includes('--pure-offline');
const installerRootDir = path.join(rootDir, 'installerOffline');
const bundleDir = path.join(
  installerRootDir,
  isPureOffline ? 'MagicCard-Standalone-Offline' : 'MagicCard-Offline-App'
);

function run(cmd, cwd, extraEnv = {}) {
  console.log(`\n> [${path.basename(cwd)}] ${cmd}`);
  execSync(cmd, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
}

async function main() {
  console.log('====================================================');
  console.log('  MAGICCARD HYBRID OFFLINE INSTALLER BUILDER');
  console.log('====================================================');

  fs.mkdirSync(installerRootDir, { recursive: true });
  if (fs.existsSync(bundleDir)) {
    try {
      fs.rmSync(bundleDir, { recursive: true, force: true });
    } catch (rmErr) {
      if (rmErr && (rmErr.code === 'EPERM' || rmErr.code === 'EBUSY')) {
        // Folder handle is open (e.g. Windows Explorer); clean all entries inside instead
        for (const entry of fs.readdirSync(bundleDir)) {
          fs.rmSync(path.join(bundleDir, entry), { recursive: true, force: true });
        }
      } else {
        throw rmErr;
      }
    }
  }
  fs.mkdirSync(bundleDir, { recursive: true });

  // 1. Seed SQLite snapshot (Hybrid mode pulls Supabase; Pure Offline starts clean & asks for Product Key first)
  let totalRows = 0;
  if (isPureOffline) {
    console.log('\n[1/5] Pure Standalone Offline mode: skipping Supabase seed & .env.local (fresh DB, will prompt for Product Key on first launch)...');
  } else {
    console.log('\n[1/5] Pulling live Supabase records into offline SQLite database...');
    const seedDir = path.join(bundleDir, 'seed-data');
    const res = await seedSqliteFromSupabase(seedDir);
    totalRows = res.totalRows;
  }

  // 2. Build Next.js in standalone mode
  console.log('\n[2/5] Building Next.js standalone production server...');
  run('npm run build', webDir, { MAGICCARD_BUILD_DESKTOP: 'true' });

  const standaloneSrc = path.join(webDir, '.next', 'standalone');
  const webDest = path.join(bundleDir, 'web-server');
  copyDir(standaloneSrc, webDest);

  copyDir(
    path.join(webDir, '.next', 'static'),
    path.join(webDest, 'apps', 'web', '.next', 'static')
  );
  copyDir(
    path.join(webDir, 'public'),
    path.join(webDest, 'apps', 'web', 'public')
  );

  // Fully offline bundle: never ship .env.local or Supabase credentials inside installerOffline
  const possibleEnvPaths = [
    path.join(webDest, '.env.local'),
    path.join(webDest, '.env'),
    path.join(webDest, 'apps', 'web', '.env.local'),
    path.join(webDest, 'apps', 'web', '.env'),
  ];
  for (const envPath of possibleEnvPaths) {
    if (fs.existsSync(envPath)) {
      fs.rmSync(envPath, { force: true });
    }
  }

  // 3. Bundle portable Node.js runtime (Node 24 with built-in node:sqlite)
  console.log('\n[3/5] Bundling portable Node.js runtime...');
  const nodeDestDir = path.join(bundleDir, 'node');
  fs.mkdirSync(nodeDestDir, { recursive: true });
  fs.copyFileSync(process.execPath, path.join(nodeDestDir, 'node.exe'));

  // 4. Publish KioskAgent.exe + Native MagicCardDesktop.exe
  console.log('\n[4/5] Building native Windows KioskAgent.exe & MagicCardDesktop.exe...');
  const nugetCache = path.join(process.env.USERPROFILE || '', '.nuget', 'packages');
  const sourceFlag = fs.existsSync(nugetCache) ? `--source "${nugetCache}"` : '';
  const agentDestDir = path.join(bundleDir, 'kiosk-agent');
  if (fs.existsSync(path.join(agentDir, 'KioskAgent.csproj'))) {
    run(`dotnet publish KioskAgent.csproj -c Release ${sourceFlag} -o "${agentDestDir}"`, agentDir);
  }

  run(`dotnet publish MagicCardDesktop.csproj -c Release ${sourceFlag} -o "${bundleDir}"`, launcherDir);

  // 5. Write ONLY ONE clean installer (installerOffline/Bismac-Installer.bat) + Uninstaller inside bundle
  console.log('\n[5/5] Creating Bismac-Installer.bat & Windows Control Panel Uninstaller...');

  // Clean up any legacy duplicate installer/build scripts in installerOffline root
  for (const legacy of ['BUILD_INSTALLER.bat', 'BUILD_PURE_OFFLINE.bat', 'Install_MagicCard.bat']) {
    const legacyPath = path.join(installerRootDir, legacy);
    if (fs.existsSync(legacyPath)) fs.rmSync(legacyPath, { force: true });
  }

  const uninstallBat = `@echo off
title Uninstall Bismac Card
echo ============================================================
echo   UNINSTALLING BISMAC CARD
echo ============================================================
echo.

echo [1/4] Stopping running Bismac Card processes...
taskkill /F /IM MagicCardDesktop.exe >nul 2>&1
taskkill /F /IM KioskAgent.exe >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.ExecutablePath -like '*MagicCardDesktop*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
timeout /t 1 >nul

echo [2/4] Removing Desktop and Start Menu shortcuts...
powershell -NoProfile -Command "$d=[Environment]::GetFolderPath('Desktop'); $p=[Environment]::GetFolderPath('Programs'); @($d+'\\Bismac Card.lnk', $d+'\\MagicCard ID System.lnk', $p+'\\Bismac Card.lnk', $p+'\\MagicCard ID System.lnk') | ForEach-Object { if (Test-Path $_) { Remove-Item $_ -Force } }"

echo [3/4] Removing Bismac Card from Windows Control Panel...
reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BismacCard" /f >nul 2>&1

echo [4/4] Removing installed application files...
set "TARGET=%LocalAppData%\\MagicCardDesktop"
echo.
set /p DELDATA="Do you also want to delete local SQLite database & photos in C:\\ProgramData\\MagicCard? (Y/N): "
if /I "%DELDATA%"=="Y" (
  rmdir /S /Q "%ProgramData%\\MagicCard" >nul 2>&1
  echo Local database deleted.
) else (
  echo Local database preserved at C:\\ProgramData\\MagicCard.
)

echo.
echo ============================================================
echo   BISMAC CARD HAS BEEN UNINSTALLED.
echo ============================================================
start /b "" cmd /c "timeout /t 2 >nul & rmdir /S /Q \"%TARGET%\""
pause
`;

  fs.writeFileSync(path.join(bundleDir, 'Uninstall_BismacCard.bat'), uninstallBat, 'utf8');

  const bundleFolderName = path.basename(bundleDir);
  const installBat = `@echo off
title Bismac Card - Installer
echo ============================================================
echo   INSTALLING BISMAC CARD (OFFLINE DESKTOP EDITION)
echo ============================================================
echo.

set "SRC_DIR=%~dp0${bundleFolderName}"
set "INSTALL_DIR=%LocalAppData%\\MagicCardDesktop"
set "DATA_DIR=%ProgramData%\\MagicCard"

if not exist "%SRC_DIR%\\MagicCardDesktop.exe" (
  echo [ERROR] Application bundle not found at:
  echo         %SRC_DIR%\\MagicCardDesktop.exe
  echo.
  echo Please make sure the "${bundleFolderName}" folder is next to Bismac-Installer.bat.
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
if exist "%INSTALL_DIR%\\web-server\\.next" rmdir /S /Q "%INSTALL_DIR%\\web-server\\.next" >nul 2>&1
if exist "%INSTALL_DIR%\\web-server\\apps\\web\\.next" rmdir /S /Q "%INSTALL_DIR%\\web-server\\apps\\web\\.next" >nul 2>&1
robocopy "%SRC_DIR%" "%INSTALL_DIR%" /E /NFL /NDL /NJH /NJS /nc /ns /np >nul

echo [2/4] Setting up local SQLite database...
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
if not exist "%DATA_DIR%\\magiccard.db" (
  if exist "%SRC_DIR%\\seed-data\\magiccard.db" copy /Y "%SRC_DIR%\\seed-data\\magiccard.db" "%DATA_DIR%\\magiccard.db" >nul
)
if exist "%SRC_DIR%\\seed-data\\uploads" (
  robocopy "%SRC_DIR%\\seed-data\\uploads" "%DATA_DIR%\\uploads" /E /XC /XN /XO /NFL /NDL /NJH /NJS /nc /ns /np >nul
)

echo [3/4] Creating Bismac Card Desktop and Start Menu shortcuts...
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath('Desktop'); $prog = [Environment]::GetFolderPath('Programs'); $ico = '%INSTALL_DIR%\\app.ico'; if (Test-Path ($desk + '\\MagicCard ID System.lnk')) { Remove-Item ($desk + '\\MagicCard ID System.lnk') -Force }; $s = $ws.CreateShortcut($desk + '\\Bismac Card.lnk'); $s.TargetPath = '%INSTALL_DIR%\\MagicCardDesktop.exe'; $s.WorkingDirectory = '%INSTALL_DIR%'; $s.IconLocation = $ico; $s.Description = 'Bismac Card - Enterprise ID System'; $s.Save(); $sm = $ws.CreateShortcut($prog + '\\Bismac Card.lnk'); $sm.TargetPath = '%INSTALL_DIR%\\MagicCardDesktop.exe'; $sm.WorkingDirectory = '%INSTALL_DIR%'; $sm.IconLocation = $ico; $sm.Description = 'Bismac Card - Enterprise ID System'; $sm.Save()"

echo [4/4] Registering Bismac Card in Windows Control Panel (Apps ^& Features)...
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BismacCard" /v "DisplayName" /t REG_SZ /d "Bismac Card" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BismacCard" /v "DisplayVersion" /t REG_SZ /d "1.0.0" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BismacCard" /v "Publisher" /t REG_SZ /d "Bismac" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BismacCard" /v "DisplayIcon" /t REG_SZ /d "%INSTALL_DIR%\\app.ico" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BismacCard" /v "InstallLocation" /t REG_SZ /d "%INSTALL_DIR%" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BismacCard" /v "UninstallString" /t REG_SZ /d "\"%INSTALL_DIR%\\Uninstall_BismacCard.bat\"" /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BismacCard" /v "NoModify" /t REG_DWORD /d 1 /f >nul
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BismacCard" /v "NoRepair" /t REG_DWORD /d 1 /f >nul

echo.
echo ============================================================
echo   INSTALLATION COMPLETE! Launching Bismac Card...
echo ============================================================
start "" "%INSTALL_DIR%\\MagicCardDesktop.exe"
timeout /t 2 >nul
`;

  // Write ONLY ONE installer at installerOffline/Bismac-Installer.bat
  fs.writeFileSync(path.join(installerRootDir, 'Bismac-Installer.bat'), installBat, 'utf8');

  const clearKeyBat = path.join(installerRootDir, 'Clear_Product_Key.bat');
  if (fs.existsSync(clearKeyBat)) {
    fs.copyFileSync(clearKeyBat, path.join(bundleDir, 'Clear_Product_Key.bat'));
  }

  const dbViewerScript = path.join(desktopDir, 'scripts', 'db-viewer.mjs');
  if (fs.existsSync(dbViewerScript)) {
    fs.copyFileSync(dbViewerScript, path.join(bundleDir, 'db-viewer.mjs'));
  }
  const dbViewerBat = path.join(installerRootDir, 'Bismac_DB_Viewer.bat');
  if (fs.existsSync(dbViewerBat)) {
    fs.copyFileSync(dbViewerBat, path.join(bundleDir, 'Bismac_DB_Viewer.bat'));
  }

  console.log('\n====================================================');
  console.log(`  BUILD SUCCESSFUL! (${totalRows} records pre-loaded)`);
  console.log(`  Installer: ${path.join(installerRootDir, 'Bismac-Installer.bat')}`);
  console.log('  Double-click Bismac-Installer.bat to install on any PC!');
  console.log('====================================================');
}

main().catch((err) => {
  console.error('\n[Bundle] Build failed:', err);
  process.exit(1);
});
