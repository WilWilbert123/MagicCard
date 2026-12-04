import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '../..');

const SYNC_TABLES = [
  'companies',
  'branches',
  'departments',
  'positions',
  'roles',
  'permissions',
  'role_permissions',
  'profiles',
  'user_roles',
  'employees',
  'employee_photos',
  'card_templates',
  'card_template_versions',
  'kiosks',
  'kiosk_devices',
  'printers',
  'print_jobs',
  'print_job_events',
  'system_settings',
  'system_licenses',
  'audit_logs',
];

const JSON_COLUMNS = new Set([
  'settings',
  'metadata',
  'layout_json',
  'printer_status',
  'printer_metadata',
  'details',
  'value',
  'user_metadata',
]);

function loadEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) return vars;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    vars[t.slice(0, eq).trim()] = t.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
  }
  return vars;
}

function hashOfflinePassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function initSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = OFF;

    CREATE TABLE IF NOT EXISTS companies (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, logo_url TEXT, settings TEXT DEFAULT '{}', created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS branches (id TEXT PRIMARY KEY, company_id TEXT, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, address TEXT, contact_number TEXT, is_active INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS departments (id TEXT PRIMARY KEY, company_id TEXT, name TEXT NOT NULL, code TEXT NOT NULL, created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS positions (id TEXT PRIMARY KEY, department_id TEXT, title TEXT NOT NULL, level TEXT DEFAULT 'STANDARD', created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, company_id TEXT, branch_id TEXT, email TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL, avatar_url TEXT, is_active INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS roles (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT, is_system INTEGER DEFAULT 0, created_at TEXT);
    CREATE TABLE IF NOT EXISTS permissions (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, description TEXT, module TEXT NOT NULL, created_at TEXT);
    CREATE TABLE IF NOT EXISTS role_permissions (role_id TEXT NOT NULL, permission_id TEXT NOT NULL, PRIMARY KEY (role_id, permission_id));
    CREATE TABLE IF NOT EXISTS user_roles (user_id TEXT NOT NULL, role_id TEXT NOT NULL, PRIMARY KEY (user_id, role_id));
    CREATE TABLE IF NOT EXISTS user_permissions (user_id TEXT NOT NULL, permission_id TEXT NOT NULL, PRIMARY KEY (user_id, permission_id));
    CREATE TABLE IF NOT EXISTS employees (id TEXT PRIMARY KEY, company_id TEXT, branch_id TEXT, department_id TEXT, position_id TEXT, employee_number TEXT NOT NULL UNIQUE, first_name TEXT NOT NULL, middle_name TEXT, last_name TEXT NOT NULL, suffix TEXT, email TEXT, contact_number TEXT, photo_url TEXT, photo_thumbnail_url TEXT, signature_url TEXT, hr_signature_url TEXT, employment_status TEXT NOT NULL DEFAULT 'ACTIVE', card_status TEXT NOT NULL DEFAULT 'NOT_ISSUED', date_hired TEXT, metadata TEXT DEFAULT '{}', created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS employee_photos (id TEXT PRIMARY KEY, employee_id TEXT NOT NULL, storage_path TEXT NOT NULL, file_name TEXT NOT NULL, file_size_bytes INTEGER NOT NULL DEFAULT 0, mime_type TEXT NOT NULL DEFAULT 'image/png', width_px INTEGER, height_px INTEGER, is_active INTEGER DEFAULT 1, uploaded_by TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS card_templates (id TEXT PRIMARY KEY, company_id TEXT, branch_id TEXT, name TEXT NOT NULL, description TEXT, is_default INTEGER DEFAULT 0, current_version_number INTEGER DEFAULT 1, current_published_version_id TEXT, created_by TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS card_template_versions (id TEXT PRIMARY KEY, template_id TEXT NOT NULL, version_number INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'DRAFT', layout_json TEXT NOT NULL DEFAULT '{}', checksum TEXT NOT NULL DEFAULT '', changelog TEXT, published_at TEXT, created_by TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS kiosks (id TEXT PRIMARY KEY, company_id TEXT, branch_id TEXT, kiosk_code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'OFFLINE', agent_version TEXT, app_version TEXT, ip_address TEXT, active_template_version_id TEXT, printer_status_summary TEXT DEFAULT 'UNKNOWN', last_heartbeat_at TEXT, pairing_code TEXT, pairing_expires_at TEXT, paired_at TEXT, device_token_hash TEXT, max_card_capacity INTEGER DEFAULT 50, created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS kiosk_credentials (id TEXT PRIMARY KEY, kiosk_id TEXT NOT NULL UNIQUE, device_token_hash TEXT NOT NULL, api_secret_hash TEXT NOT NULL, rotated_at TEXT, expires_at TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS kiosk_heartbeats (id TEXT PRIMARY KEY, kiosk_id TEXT NOT NULL, printer_status TEXT NOT NULL DEFAULT '{}', template_version_id TEXT, cpu_usage_pct REAL, memory_usage_pct REAL, uptime_seconds INTEGER, created_at TEXT);
    CREATE TABLE IF NOT EXISTS kiosk_devices (id TEXT PRIMARY KEY, kiosk_id TEXT NOT NULL, device_identifier TEXT NOT NULL, credential_hash TEXT NOT NULL, agent_version TEXT DEFAULT 'v1.0.0', os_description TEXT, printer_model TEXT, ip_address TEXT, last_seen_at TEXT, created_at TEXT, UNIQUE (kiosk_id, device_identifier));
    CREATE TABLE IF NOT EXISTS printers (id TEXT PRIMARY KEY, branch_id TEXT, kiosk_id TEXT, model TEXT NOT NULL DEFAULT 'Magicard 300 Duo', serial_number TEXT UNIQUE, ribbon_type TEXT DEFAULT 'YMCKO', ribbon_level_pct INTEGER DEFAULT 100, card_count_total INTEGER DEFAULT 0, status TEXT DEFAULT 'READY', created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS print_jobs (id TEXT PRIMARY KEY, job_number TEXT NOT NULL UNIQUE, idempotency_key TEXT NOT NULL UNIQUE, company_id TEXT, branch_id TEXT, kiosk_id TEXT, employee_id TEXT, template_version_id TEXT, status TEXT NOT NULL DEFAULT 'CREATED', error_code TEXT, error_message TEXT, retry_count INTEGER DEFAULT 0, printer_metadata TEXT DEFAULT '{}', started_at TEXT, completed_at TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS print_job_events (id TEXT PRIMARY KEY, print_job_id TEXT NOT NULL, status TEXT NOT NULL, details TEXT DEFAULT '{}', created_at TEXT);
    CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY, company_id TEXT, branch_id TEXT, actor_id TEXT, actor_type TEXT NOT NULL DEFAULT 'SYSTEM', action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT, metadata TEXT DEFAULT '{}', ip_address TEXT, request_id TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS system_settings (id TEXT PRIMARY KEY, company_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL DEFAULT '{}', description TEXT, updated_by TEXT, updated_at TEXT, UNIQUE (company_id, key));
    CREATE TABLE IF NOT EXISTS system_licenses (id TEXT PRIMARY KEY, client_id TEXT NOT NULL DEFAULT '25', program_id TEXT NOT NULL DEFAULT '2267918298', product_number TEXT NOT NULL, serial_fl TEXT NOT NULL, main_product_key TEXT, product_key1 TEXT NOT NULL, product_key2 TEXT NOT NULL, validity_type TEXT NOT NULL, status TEXT NOT NULL, edition TEXT NOT NULL, installation_date TEXT NOT NULL, end_date TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS local_auth_users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL, password_hash TEXT NOT NULL, role_name TEXT DEFAULT 'Super Admin', branch_id TEXT, company_id TEXT, user_metadata TEXT DEFAULT '{}', created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS _sync_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, table_name TEXT NOT NULL, record_id TEXT NOT NULL, operation TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT);
    CREATE TABLE IF NOT EXISTS _sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
  `);
}

function serialize(col, val) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (JSON_COLUMNS.has(col) || typeof val === 'object') {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  return val;
}

async function downloadAssetLocally(url, uploadsDir, prefix) {
  if (!url || typeof url !== 'string' || !url.startsWith('http')) return url;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return url;
    const ct = res.headers.get('content-type') || 'image/png';
    const ext = ct.includes('jpeg') || ct.includes('jpg') ? '.jpg' : ct.includes('webp') ? '.webp' : ct.includes('svg') ? '.svg' : '.png';
    const hash = crypto.createHash('md5').update(url).digest('hex').slice(0, 12);
    const relPath = `card-assets/cached/${prefix}_${hash}${ext}`;
    const fullPath = path.join(uploadsDir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(fullPath, buf);
    return `/api/local-assets/${relPath}`;
  } catch {
    return url;
  }
}

export async function seedSqliteFromSupabase(targetDataDir) {
  const env = { ...loadEnvFile(path.join(rootDir, '.env.local')), ...process.env };
  const url = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  fs.mkdirSync(targetDataDir, { recursive: true });
  const dbPath = path.join(targetDataDir, 'magiccard.db');
  const uploadsDir = path.join(targetDataDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  if (fs.existsSync(dbPath)) {
    fs.rmSync(dbPath, { force: true });
  }

  const db = new DatabaseSync(dbPath);
  initSchema(db);

  let totalRows = 0;

  if (url && key && !url.includes('mock-enterprise.supabase.co')) {
    console.log('[Seed] Pulling live snapshot from Supabase:', url);
    for (const table of SYNC_TABLES) {
      try {
        const res = await fetch(`${url}/rest/v1/${table}?select=*&limit=5000`, {
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
          },
          signal: AbortSignal.timeout(15000),
        });

        if (!res.ok) {
          console.warn(`[Seed] Skipped ${table}: HTTP ${res.status}`);
          continue;
        }

        const rows = await res.json();
        if (!Array.isArray(rows) || rows.length === 0) continue;

        const validCols = new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => String(c.name)));

        for (const row of rows) {
          // Cache remote employee photos & signatures locally so IDs print 100% offline!
          if (table === 'employees' && row.photo_url) {
            row.photo_url = await downloadAssetLocally(row.photo_url, uploadsDir, `emp_${row.employee_number || row.id}`);
          }
          if (table === 'employees' && row.photo_thumbnail_url) {
            row.photo_thumbnail_url = await downloadAssetLocally(row.photo_thumbnail_url, uploadsDir, `thumb_${row.employee_number || row.id}`);
          }
          if (table === 'employees' && row.signature_url) {
            row.signature_url = await downloadAssetLocally(row.signature_url, uploadsDir, `sig_${row.employee_number || row.id}`);
          }
          if (table === 'employees' && row.hr_signature_url) {
            row.hr_signature_url = await downloadAssetLocally(row.hr_signature_url, uploadsDir, `hrsig_${row.employee_number || row.id}`);
          }

          const cols = Object.keys(row).filter((k) => validCols.has(k));
          if (cols.length === 0) continue;
          const colList = cols.map((c) => `"${c}"`).join(', ');
          const placeholders = cols.map(() => '?').join(', ');
          const vals = cols.map((c) => serialize(c, row[c]));

          db.prepare(`INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${placeholders})`).run(...vals);
          totalRows++;
        }
        console.log(`[Seed] Synced ${table}: ${rows.length} row(s)`);
      } catch (err) {
        console.warn(`[Seed] Warning syncing ${table}:`, err.message);
      }
    }
  } else {
    console.warn('[Seed] No live Supabase credentials found in .env.local; creating clean offline DB.');
  }

  // Always ensure primary & fallback offline Super Admin accounts exist for immediate offline login
  const now = new Date().toISOString();
  const firstBranch = db.prepare('SELECT id, company_id FROM branches LIMIT 1').get();
  const superRole = db.prepare("SELECT id FROM roles WHERE name = 'Super Admin' LIMIT 1").get();

  const DEFAULT_PRIMARY_ADMIN_HASH =
    'scrypt:603a4f0d2a3a967833b0e7d5de719bc9:a29bcf39eb4f0d27b9d9b6a1000428505ee3691fab0a328580db575859ddea1e973b4e41fd6e039ea145e9b6619c52f1b4fd4471666711bd287173cee5847f70';

  const seedAdmins = [
    {
      fallbackId: '00000000-0000-4000-8000-000000000998',
      email: (env.OFFLINE_PRIMARY_ADMIN_EMAIL || 'bismaccard@bismac.com').toLowerCase(),
      passwordHash: env.OFFLINE_PRIMARY_ADMIN_PASSWORD
        ? hashOfflinePassword(env.OFFLINE_PRIMARY_ADMIN_PASSWORD)
        : DEFAULT_PRIMARY_ADMIN_HASH,
      fullName: 'Bismac Super Admin',
    },
  ];

  for (const acct of seedAdmins) {
    const existingProfile = db.prepare('SELECT id, full_name FROM profiles WHERE LOWER(email) = ? LIMIT 1').get(acct.email);
    const userId = String(existingProfile?.id || acct.fallbackId);
    const fullName = String(existingProfile?.full_name || acct.fullName);
    const passHash = acct.passwordHash;

    db.prepare(
      `INSERT OR IGNORE INTO local_auth_users (id, email, full_name, password_hash, role_name, branch_id, company_id, user_metadata, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'Super Admin', ?, ?, ?, ?, ?)`
    ).run(
      userId,
      acct.email,
      fullName,
      passHash,
      firstBranch?.id || null,
      firstBranch?.company_id || null,
      JSON.stringify({ full_name: fullName }),
      now,
      now
    );

    if (superRole?.id) {
      db.prepare(`INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)`).run(userId, superRole.id);
    }
  }

  // Record snapshot timestamp
  db.prepare(
    `INSERT OR REPLACE INTO _sync_meta (key, value, updated_at) VALUES ('last_synced_at', ?, ?)`
  ).run(now, now);

  db.close();
  console.log(`[Seed] Pre-populated magiccard.db complete! Total records imported: ${totalRows}`);
  return { dbPath, totalRows };
}

// Allow direct CLI execution
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const outDir = process.argv[2] || path.join(desktopDir, 'resources', 'seed-data');
  seedSqliteFromSupabase(outDir).catch((err) => {
    console.error('[Seed] Fatal error:', err);
    process.exit(1);
  });
}
