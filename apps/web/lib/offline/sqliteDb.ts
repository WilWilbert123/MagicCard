import crypto from 'node:crypto';
import { getSqliteDbPath } from './config';

// Minimal structural type for Node 24's built-in node:sqlite DatabaseSync
export interface SqliteStatement {
  run(...params: any[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...params: any[]): Record<string, any> | undefined;
  all(...params: any[]): Record<string, any>[];
}

export interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

const globalForSqlite = globalThis as unknown as {
  __magiccardSqliteDb?: SqliteDatabase;
};

/**
 * Loads Node's built-in `node:sqlite` dynamically so webpack/Next.js never
 * attempts to bundle it into browser or edge bundles.
 */
function loadNodeSqlite(): { DatabaseSync: new (path: string) => SqliteDatabase } {
  const dynamicRequire = eval('require') as NodeRequire;
  return dynamicRequire('node:sqlite');
}

export function hashOfflinePassword(password: string, salt?: string): string {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, useSalt, 64).toString('hex');
  return `scrypt:${useSalt}:${derived}`;
}

export function verifyOfflinePassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = OFF;

-- 1. COMPANIES
CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  logo_url TEXT,
  settings TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 2. BRANCHES
CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  address TEXT,
  contact_number TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 3. DEPARTMENTS
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 4. POSITIONS
CREATE TABLE IF NOT EXISTS positions (
  id TEXT PRIMARY KEY,
  department_id TEXT,
  title TEXT NOT NULL,
  level TEXT DEFAULT 'STANDARD',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 5. PROFILES
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  branch_id TEXT,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  avatar_url TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 6. ROLES & PERMISSIONS
CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  is_system INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  module TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL,
  permission_id TEXT NOT NULL,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS user_permissions (
  user_id TEXT NOT NULL,
  permission_id TEXT NOT NULL,
  PRIMARY KEY (user_id, permission_id)
);

-- 7. EMPLOYEES
CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  branch_id TEXT,
  department_id TEXT,
  position_id TEXT,
  employee_number TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL,
  middle_name TEXT,
  last_name TEXT NOT NULL,
  suffix TEXT,
  email TEXT,
  contact_number TEXT,
  photo_url TEXT,
  photo_thumbnail_url TEXT,
  signature_url TEXT,
  hr_signature_url TEXT,
  employment_status TEXT NOT NULL DEFAULT 'ACTIVE',
  card_status TEXT NOT NULL DEFAULT 'NOT_ISSUED',
  date_hired TEXT,
  metadata TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 8. EMPLOYEE PHOTOS
CREATE TABLE IF NOT EXISTS employee_photos (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT NOT NULL DEFAULT 'image/png',
  width_px INTEGER,
  height_px INTEGER,
  is_active INTEGER DEFAULT 1,
  uploaded_by TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- 9. CARD TEMPLATES & VERSIONS
CREATE TABLE IF NOT EXISTS card_templates (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  branch_id TEXT,
  name TEXT NOT NULL,
  description TEXT,
  is_default INTEGER DEFAULT 0,
  current_version_number INTEGER DEFAULT 1,
  current_published_version_id TEXT,
  created_by TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS card_template_versions (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  layout_json TEXT NOT NULL DEFAULT '{}',
  checksum TEXT NOT NULL DEFAULT '',
  changelog TEXT,
  published_at TEXT,
  created_by TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- 10. KIOSKS & HARDWARE AGENTS
CREATE TABLE IF NOT EXISTS kiosks (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  branch_id TEXT,
  kiosk_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OFFLINE',
  agent_version TEXT,
  app_version TEXT,
  ip_address TEXT,
  active_template_version_id TEXT,
  printer_status_summary TEXT DEFAULT 'UNKNOWN',
  last_heartbeat_at TEXT,
  pairing_code TEXT,
  pairing_expires_at TEXT,
  paired_at TEXT,
  device_token_hash TEXT,
  max_card_capacity INTEGER DEFAULT 50,
  tray_reset_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kiosk_credentials (
  id TEXT PRIMARY KEY,
  kiosk_id TEXT NOT NULL UNIQUE,
  device_token_hash TEXT NOT NULL,
  api_secret_hash TEXT NOT NULL,
  rotated_at TEXT DEFAULT (datetime('now')),
  expires_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kiosk_heartbeats (
  id TEXT PRIMARY KEY,
  kiosk_id TEXT NOT NULL,
  printer_status TEXT NOT NULL DEFAULT '{}',
  template_version_id TEXT,
  cpu_usage_pct REAL,
  memory_usage_pct REAL,
  uptime_seconds INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kiosk_devices (
  id TEXT PRIMARY KEY,
  kiosk_id TEXT NOT NULL,
  device_identifier TEXT NOT NULL,
  credential_hash TEXT NOT NULL,
  agent_version TEXT DEFAULT 'v1.0.0',
  os_description TEXT,
  printer_model TEXT,
  ip_address TEXT,
  last_seen_at TEXT DEFAULT (datetime('now')),
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (kiosk_id, device_identifier)
);

-- 11. PRINTERS
CREATE TABLE IF NOT EXISTS printers (
  id TEXT PRIMARY KEY,
  branch_id TEXT,
  kiosk_id TEXT,
  model TEXT NOT NULL DEFAULT 'Magicard 300 Duo',
  serial_number TEXT UNIQUE,
  ribbon_type TEXT DEFAULT 'YMCKO',
  ribbon_level_pct INTEGER DEFAULT 100,
  card_count_total INTEGER DEFAULT 0,
  status TEXT DEFAULT 'READY',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 12. PRINT JOBS & EVENTS
CREATE TABLE IF NOT EXISTS print_jobs (
  id TEXT PRIMARY KEY,
  job_number TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  company_id TEXT,
  branch_id TEXT,
  kiosk_id TEXT,
  employee_id TEXT,
  template_version_id TEXT,
  status TEXT NOT NULL DEFAULT 'CREATED',
  error_code TEXT,
  error_message TEXT,
  retry_count INTEGER DEFAULT 0,
  printer_metadata TEXT DEFAULT '{}',
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS print_job_events (
  id TEXT PRIMARY KEY,
  print_job_id TEXT NOT NULL,
  status TEXT NOT NULL,
  details TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now'))
);

-- 13. AUDIT LOGS
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  branch_id TEXT,
  actor_id TEXT,
  actor_type TEXT NOT NULL DEFAULT 'SYSTEM',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata TEXT DEFAULT '{}',
  ip_address TEXT,
  request_id TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- 14. SYSTEM SETTINGS
CREATE TABLE IF NOT EXISTS system_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  key TEXT NOT NULL,
  value TEXT NOT NULL DEFAULT '{}',
  description TEXT,
  updated_by TEXT,
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE (company_id, key)
);

-- 15. SYSTEM LICENSES
CREATE TABLE IF NOT EXISTS system_licenses (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL DEFAULT '25',
  program_id TEXT NOT NULL DEFAULT '2267918298',
  product_number TEXT NOT NULL,
  serial_fl TEXT NOT NULL,
  main_product_key TEXT,
  product_key1 TEXT NOT NULL,
  product_key2 TEXT NOT NULL,
  validity_type TEXT NOT NULL,
  status TEXT NOT NULL,
  edition TEXT NOT NULL,
  installation_date TEXT NOT NULL DEFAULT (datetime('now')),
  end_date TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 16. LOCAL OFFLINE AUTH CACHE
CREATE TABLE IF NOT EXISTS local_auth_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role_name TEXT DEFAULT 'Super Admin',
  branch_id TEXT,
  company_id TEXT,
  user_metadata TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 17. SYNC ENGINE TABLES
CREATE TABLE IF NOT EXISTS _sync_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  operation TEXT NOT NULL, -- 'INSERT' | 'UPDATE' | 'UPSERT' | 'DELETE'
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS _sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_employees_emp_no ON employees(employee_number);
CREATE INDEX IF NOT EXISTS idx_employees_branch ON employees(branch_id);
CREATE INDEX IF NOT EXISTS idx_employees_dept ON employees(department_id);
CREATE INDEX IF NOT EXISTS idx_print_jobs_emp ON print_jobs(employee_id);
CREATE INDEX IF NOT EXISTS idx_print_jobs_status ON print_jobs(status);
CREATE INDEX IF NOT EXISTS idx_system_licenses_pn ON system_licenses(product_number);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_table ON _sync_outbox(table_name, created_at);
`;

function seedDefaultOfflineData(db: SqliteDatabase) {
  const now = new Date().toISOString();

  // Seed default company if empty
  const existingComp = db.prepare('SELECT id FROM companies LIMIT 1').get();
  const companyId = existingComp?.id || '00000000-0000-4000-8000-000000000001';
  if (!existingComp) {
    db.prepare(
      `INSERT OR IGNORE INTO companies (id, name, code, settings, created_at, updated_at)
       VALUES (?, ?, ?, '{}', ?, ?)`
    ).run(companyId, 'MagicCard Enterprise', 'MAGIC-CORP', now, now);
  }

  // Seed default branch if empty
  const existingBranch = db.prepare('SELECT id FROM branches LIMIT 1').get();
  const branchId = existingBranch?.id || '00000000-0000-4000-8000-000000000010';
  if (!existingBranch) {
    db.prepare(
      `INSERT OR IGNORE INTO branches (id, company_id, name, code, address, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(branchId, companyId, 'Main Branch (Standalone)', 'BRANCH-001', 'Local Workstation', now, now);
  }

  // Seed Super Admin role if empty
  const existingRole = db.prepare("SELECT id FROM roles WHERE name = 'Super Admin' LIMIT 1").get();
  const roleId = existingRole?.id || '00000000-0000-4000-8000-000000000100';
  if (!existingRole) {
    db.prepare(
      `INSERT OR IGNORE INTO roles (id, name, description, is_system, created_at)
       VALUES (?, 'Super Admin', 'Full system administration privileges', 1, ?)`
    ).run(roleId, now);
  }

  // Seed single default offline Super Admin account if missing (pre-hashed scrypt — no plaintext password in code)
  const DEFAULT_PRIMARY_ADMIN_HASH =
    'scrypt:603a4f0d2a3a967833b0e7d5de719bc9:a29bcf39eb4f0d27b9d9b6a1000428505ee3691fab0a328580db575859ddea1e973b4e41fd6e039ea145e9b6619c52f1b4fd4471666711bd287173cee5847f70';
  const seedAccounts = [
    {
      id: '00000000-0000-4000-8000-000000000998',
      email: (process.env.OFFLINE_PRIMARY_ADMIN_EMAIL || 'bismaccard@bismac.com').toLowerCase(),
      passwordHash: process.env.OFFLINE_PRIMARY_ADMIN_PASSWORD
        ? hashOfflinePassword(process.env.OFFLINE_PRIMARY_ADMIN_PASSWORD)
        : DEFAULT_PRIMARY_ADMIN_HASH,
      fullName: 'Bismac Super Admin',
    },
  ];

  for (const acct of seedAccounts) {
    const exists = db.prepare('SELECT id FROM local_auth_users WHERE LOWER(email) = ? LIMIT 1').get(acct.email);
    if (!exists) {
      const existingProfile = db.prepare('SELECT id FROM profiles WHERE LOWER(email) = ? LIMIT 1').get(acct.email);
      const userId = String(existingProfile?.id || acct.id);
      const passHash = acct.passwordHash;

      db.prepare(
        `INSERT OR IGNORE INTO local_auth_users (id, email, full_name, password_hash, role_name, branch_id, company_id, user_metadata, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'Super Admin', ?, ?, ?, ?, ?)`
      ).run(
        userId,
        acct.email,
        acct.fullName,
        passHash,
        branchId,
        companyId,
        JSON.stringify({ full_name: acct.fullName, offline_default: true }),
        now,
        now
      );

      db.prepare(
        `INSERT OR IGNORE INTO profiles (id, company_id, branch_id, email, full_name, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(userId, companyId, branchId, acct.email, acct.fullName, now, now);

      db.prepare(
        `INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)`
      ).run(userId, roleId);
    }
  }

  // Seed encrypted (scrypt one-way hashed) Super Admin table-cleanup passcode in protected system_settings
  const existingPasscode = db
    .prepare("SELECT id FROM system_settings WHERE key = 'super_admin_clear_passcode_hash' LIMIT 1")
    .get();
  if (!existingPasscode) {
    const defaultPasscode = process.env.SUPER_ADMIN_CLEAR_PASSCODE || 'adminadmin2026';
    const hashedPasscode = hashOfflinePassword(defaultPasscode);
    db.prepare(
      `INSERT OR IGNORE INTO system_settings (id, company_id, key, value, description, updated_at)
       VALUES (?, ?, 'super_admin_clear_passcode_hash', ?, ?, ?)`
    ).run(
      '00000000-0000-4000-8000-000000000777',
      companyId,
      JSON.stringify(hashedPasscode),
      'Hashed (scrypt) Super Admin passcode required to clear database tables.',
      now
    );
  }
}

export function getSqliteDb(): SqliteDatabase {
  if (globalForSqlite.__magiccardSqliteDb) {
    return globalForSqlite.__magiccardSqliteDb;
  }

  const { DatabaseSync } = loadNodeSqlite();
  const dbPath = getSqliteDbPath();
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA_SQL);

  // Safe schema upgrades for existing local magiccard.db files
  const empCols = new Set(db.prepare('PRAGMA table_info("employees")').all().map((c) => String(c.name)));
  if (!empCols.has('signature_url')) db.exec('ALTER TABLE employees ADD COLUMN signature_url TEXT');
  if (!empCols.has('hr_signature_url')) db.exec('ALTER TABLE employees ADD COLUMN hr_signature_url TEXT');

  const kioskCols = new Set(db.prepare('PRAGMA table_info("kiosks")').all().map((c) => String(c.name)));
  if (!kioskCols.has('tray_reset_at')) db.exec('ALTER TABLE kiosks ADD COLUMN tray_reset_at TEXT');

  seedDefaultOfflineData(db);

  globalForSqlite.__magiccardSqliteDb = db;
  return db;
}
