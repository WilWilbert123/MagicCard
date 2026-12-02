import path from 'node:path';
import fs from 'node:fs';

/**
 * Returns true when running in Offline / Standalone SQLite mode:
 * - Explicitly enabled via MAGICCARD_OFFLINE_MODE=true, OR
 * - Automatically activated when no real Supabase URL/Key (.env.local) is configured.
 * On Vercel cloud deployments with Supabase env vars set, this is false.
 */
export function isOfflineMode(): boolean {
  if (process.env.MAGICCARD_OFFLINE_MODE === 'true') return true;
  if (!hasCloudSupabaseConfig()) return true;
  return false;
}

/**
 * Base writable directory for local SQLite DB, uploaded photos, and sync state.
 * Defaults to %ProgramData%\MagicCard on Windows or ./.magiccard-data in dev.
 */
export function getOfflineDataDir(): string {
  const custom = process.env.MAGICCARD_DATA_DIR?.trim();
  const dir = custom
    ? custom
    : process.platform === 'win32' && process.env.PROGRAMDATA
      ? path.join(process.env.PROGRAMDATA, 'MagicCard')
      : path.join(process.cwd(), '.magiccard-data');

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getSqliteDbPath(): string {
  return path.join(getOfflineDataDir(), 'magiccard.db');
}

export function getLocalUploadsDir(): string {
  const dir = path.join(getOfflineDataDir(), 'uploads');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function hasCloudSupabaseConfig(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  return (
    Boolean(url) &&
    !url.includes('mock-enterprise.supabase.co') &&
    Boolean(key) &&
    !key.includes('mock-')
  );
}
