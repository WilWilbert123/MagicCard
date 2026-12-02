import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '../..');
const distDir = path.join(desktopDir, 'dist');
const installerOfflineDir = path.join(rootDir, 'installerOffline');

fs.mkdirSync(installerOfflineDir, { recursive: true });

if (!fs.existsSync(distDir)) {
  console.error('[CopyInstaller] dist directory not found:', distDir);
  process.exit(1);
}

const files = fs.readdirSync(distDir).filter((f) => f.toLowerCase().endsWith('.exe'));
if (files.length === 0) {
  console.warn('[CopyInstaller] No .exe installer found in:', distDir);
  process.exit(0);
}

for (const file of files) {
  const src = path.join(distDir, file);
  const dest = path.join(installerOfflineDir, file);
  fs.copyFileSync(src, dest);
  console.log(`[CopyInstaller] Ready -> installerOffline/${file}`);
}
