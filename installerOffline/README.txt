====================================================================
  MAGICCARD ID SYSTEM - OFFLINE WINDOWS INSTALLER FOLDER
====================================================================

When you build the desktop installer, the standalone Windows setup
file (MagicCard-Setup-1.0.0.exe) is automatically placed right here
in this folder:

  installerOffline\MagicCard-Setup-1.0.0.exe

HOW TO BUILD THE INSTALLER:
  Option 1: Double-click "BUILD_INSTALLER.bat" in this folder.
  Option 2: Run from project root terminal:
              npm install --workspace=apps/desktop
              npm run build:desktop

WHAT THE INSTALLER INCLUDES:
  - Native Electron Desktop App (no browser bar)
  - Local SQLite Database (C:\ProgramData\MagicCard\magiccard.db)
  - Automatic Realtime Supabase Sync when online
  - Bundled KioskAgent.exe (USB Card Printing & Windows vol C: License ID)
  - Bundled Portable Node.js Runtime (client PC needs nothing pre-installed)

DEFAULT FRESH OFFLINE LOGIN:
  Email:    admin@magiccard.local
  Password: Admin@123456
====================================================================
