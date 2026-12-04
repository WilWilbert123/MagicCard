import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const PORT = Number(process.env.DB_VIEWER_PORT || 3457);
const HOST = '127.0.0.1';
const DB_PATH =
  process.argv[2] ||
  process.env.MAGICCARD_DB_PATH ||
  path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'MagicCard', 'magiccard.db');
const BACKUP_DIR = path.join(path.dirname(DB_PATH), 'backups');

if (!fs.existsSync(DB_PATH)) {
  console.error(`[DB Viewer] ERROR: SQLite database not found at: ${DB_PATH}`);
  process.exit(1);
}
fs.mkdirSync(BACKUP_DIR, { recursive: true });

// Active in-memory authenticated sessions (cleared when viewer closes)
const sessions = new Map();
const SESSION_COOKIE = 'bismac_db_viewer_session';
let sessionAutoBackupCreated = false;

function verifyScryptPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function openReadOnlyDb() {
  return new DatabaseSync(DB_PATH, { readOnly: true });
}

function openReadWriteDb() {
  return new DatabaseSync(DB_PATH);
}

function formatStamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function createBackupFile(prefix = 'magiccard_backup') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  // Flush WAL into main DB file before copying so the backup is 100% consistent
  try {
    const rw = openReadWriteDb();
    try {
      rw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } finally {
      rw.close();
    }
  } catch {}

  const filename = `${prefix}_${formatStamp()}.db`;
  const dest = path.join(BACKUP_DIR, filename);
  fs.copyFileSync(DB_PATH, dest);
  const stat = fs.statSync(dest);
  return {
    filename,
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
  };
}

function ensureAutoBackupBeforeWrite() {
  if (sessionAutoBackupCreated) return null;
  sessionAutoBackupCreated = true;
  return createBackupFile('magiccard_auto_before_edit');
}

function listBackups() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.db') || f.endsWith('.bak'))
    .map((filename) => {
      const full = path.join(BACKUP_DIR, filename);
      const stat = fs.statSync(full);
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      map[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return map;
}

function getSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  return { token, ...session };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req, maxBytes = 1024 * 256) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function isSensitiveColumn(colName) {
  const lower = String(colName || '').toLowerCase();
  return (
    lower.includes('password_hash') ||
    lower === 'password' ||
    lower.includes('secret') ||
    lower === 'signature'
  );
}

function isProtectedSettingKey(key) {
  const k = String(key || '');
  return k.includes('passcode_hash') || k.includes('clock_guard');
}

function maskRow(tableName, row) {
  const out = {};
  const sensitiveSetting = tableName === 'system_settings' && isProtectedSettingKey(row.key);
  for (const [k, v] of Object.entries(row)) {
    if (isSensitiveColumn(k) || (sensitiveSetting && k === 'value')) {
      out[k] = '[ENCRYPTED]';
    } else {
      out[k] = v;
    }
  }
  return out;
}

function listValidTables(db) {
  const rows = db
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name ASC`
    )
    .all();
  return rows.map((r) => String(r.name));
}

function safeTableIdent(db, tableName) {
  const valid = listValidTables(db);
  if (!valid.includes(tableName)) return null;
  return `"${tableName.replace(/"/g, '""')}"`;
}

function safeColIdent(colName) {
  return `"${String(colName).replace(/"/g, '""')}"`;
}

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function isReadOnlySql(sql) {
  const cleaned = sql
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim()
    .toUpperCase();
  return (
    cleaned.startsWith('SELECT') ||
    cleaned.startsWith('PRAGMA') ||
    cleaned.startsWith('WITH') ||
    cleaned.startsWith('EXPLAIN')
  );
}

const HTML_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Bismac Card — SQLite Database Manager</title>
<style>
  :root {
    --bg: #0b0f17;
    --panel: #111827;
    --panel2: #0f1624;
    --border: #1f2937;
    --text: #f1f5f9;
    --muted: #94a3b8;
    --accent: #dc2626;
    --accent-hover: #ef4444;
    --row-hover: #1e293b;
    --amber: #d97706;
    --green: #059669;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg);
    color: var(--text);
    height: 100vh;
    overflow: hidden;
  }
  .hidden { display: none !important; }
  /* Login Screen */
  #loginView { height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
  .login-card {
    width: 100%; max-width: 400px; background: var(--panel); border: 1px solid var(--border);
    border-radius: 18px; padding: 28px; box-shadow: 0 24px 60px rgba(0,0,0,0.6);
  }
  .login-title { font-size: 19px; font-weight: 800; margin: 0 0 6px; }
  .login-sub { font-size: 12px; color: var(--muted); margin: 0 0 20px; line-height: 1.5; }
  .field { margin-bottom: 14px; }
  .field label { display: block; font-size: 11px; font-weight: 700; color: var(--muted); margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.04em; }
  .field input, .field textarea {
    width: 100%; background: #0a0f1a; border: 1px solid #334155; border-radius: 10px;
    padding: 10px 12px; color: var(--text); font-size: 13px; outline: none;
  }
  .field input:focus, .field textarea:focus { border-color: var(--accent); }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    border: none; border-radius: 9px; padding: 8px 13px; font-size: 12px; font-weight: 700;
    cursor: pointer; transition: background 0.15s, opacity 0.15s;
  }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .btn-primary { background: var(--accent); color: #fff; }
  .btn-primary:hover:not(:disabled) { background: var(--accent-hover); }
  .btn-green { background: var(--green); color: #fff; }
  .btn-green:hover:not(:disabled) { background: #10b981; }
  .btn-amber { background: var(--amber); color: #fff; }
  .btn-amber:hover:not(:disabled) { background: #f59e0b; }
  .btn-ghost { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; }
  .btn-ghost:hover:not(:disabled) { background: #334155; }
  .btn-full { width: 100%; padding: 11px; font-size: 13px; }
  .error-box { background: rgba(220,38,38,0.14); border: 1px solid rgba(220,38,38,0.45); color: #fca5a5; font-size: 12px; padding: 10px 12px; border-radius: 10px; margin-bottom: 14px; }
  .ok-box { background: rgba(5,150,105,0.15); border: 1px solid rgba(16,185,129,0.45); color: #6ee7b7; font-size: 12px; padding: 10px 12px; border-radius: 10px; margin-bottom: 14px; }
  /* App Layout */
  #appView { display: flex; height: 100vh; }
  .sidebar { width: 270px; background: var(--panel); border-right: 1px solid var(--border); display: flex; flex-direction: column; flex-shrink: 0; }
  .sidebar-header { padding: 14px 16px; border-bottom: 1px solid var(--border); }
  .sidebar-brand { font-weight: 800; font-size: 14px; display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .badge { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; border: 1px solid transparent; cursor: pointer; }
  .badge-ro { background: rgba(148,163,184,0.15); color: #cbd5e1; border-color: #334155; }
  .badge-rw { background: rgba(217,119,6,0.2); color: #fbbf24; border-color: rgba(245,158,11,0.5); }
  .db-path { font-size: 10px; color: var(--muted); margin-top: 6px; word-break: break-all; font-family: monospace; }
  .nav-tabs { display: flex; gap: 4px; padding: 8px 10px; border-bottom: 1px solid var(--border); }
  .nav-tab {
    flex: 1; padding: 7px 6px; border-radius: 8px; border: 1px solid transparent; background: transparent;
    color: var(--muted); font-size: 11px; font-weight: 700; cursor: pointer; text-align: center;
  }
  .nav-tab:hover { background: #1e293b; color: #fff; }
  .nav-tab.active { background: var(--accent); color: #fff; }
  .sidebar-search { padding: 10px 12px; border-bottom: 1px solid var(--border); }
  .sidebar-search input { width: 100%; background: #0a0f1a; border: 1px solid #334155; border-radius: 8px; padding: 7px 10px; color: var(--text); font-size: 12px; outline: none; }
  .table-list { flex: 1; overflow-y: auto; padding: 8px; }
  .table-item {
    width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 8px 10px; margin-bottom: 3px; background: transparent; border: 1px solid transparent;
    border-radius: 9px; color: #cbd5e1; font-size: 12px; font-family: ui-monospace, monospace; cursor: pointer; text-align: left;
  }
  .table-item:hover { background: #1e293b; color: #fff; }
  .table-item.active { background: rgba(220,38,38,0.16); border-color: rgba(220,38,38,0.45); color: #fff; font-weight: 700; }
  .count-pill { font-size: 10px; font-weight: 700; background: #1e293b; color: #94a3b8; padding: 2px 7px; border-radius: 999px; flex-shrink: 0; }
  .table-item.active .count-pill { background: var(--accent); color: #fff; }
  .sidebar-footer { padding: 12px; border-top: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--muted); }
  /* Main Area */
  .main { flex: 1; display: flex; flex-direction: column; min-width: 0; position: relative; }
  .topbar {
    padding: 12px 18px; background: var(--panel2); border-bottom: 1px solid var(--border);
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
  }
  .topbar-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .current-table { font-size: 15px; font-weight: 800; font-family: ui-monospace, monospace; }
  .meta-text { font-size: 11px; color: var(--muted); }
  .topbar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .search-input { width: 220px; background: #0a0f1a; border: 1px solid #334155; border-radius: 9px; padding: 7px 11px; color: var(--text); font-size: 12px; outline: none; }
  .search-input:focus { border-color: var(--accent); }
  .grid-wrap { flex: 1; overflow: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  thead { position: sticky; top: 0; z-index: 5; background: #0f172a; }
  th { text-align: left; padding: 10px 12px; border-bottom: 1px solid #334155; font-family: ui-monospace, monospace; font-size: 11px; color: #cbd5e1; white-space: nowrap; }
  th .col-type { display: block; font-size: 9px; color: #64748b; font-weight: 500; margin-top: 2px; }
  td { padding: 9px 12px; border-bottom: 1px solid #1e293b; color: #e2e8f0; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
  tbody tr:hover { background: var(--row-hover); }
  tbody tr.selected { background: rgba(220,38,38,0.16); }
  .null-val { color: #64748b; font-style: italic; }
  .enc-val { color: #fbbf24; font-family: ui-monospace, monospace; font-weight: 700; }
  .pager { padding: 10px 18px; background: var(--panel2); border-top: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: var(--muted); }
  .empty-state { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--muted); font-size: 13px; gap: 6px; padding: 30px; text-align: center; }
  /* Query & Backup Panels */
  .panel-pad { padding: 18px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 14px; }
  .sql-wrap { position: relative; }
  .sql-box {
    width: 100%; min-height: 130px; background: #070b14; border: 1px solid #334155; border-radius: 12px;
    padding: 12px; color: #e2e8f0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; resize: vertical; outline: none;
  }
  .sql-box:focus { border-color: var(--accent); }
  .ac-menu {
    position: absolute; left: 12px; top: calc(100% - 4px); z-index: 40;
    min-width: 260px; max-width: 420px; max-height: 220px; overflow-y: auto;
    background: #0f172a; border: 1px solid #334155; border-radius: 10px;
    box-shadow: 0 16px 36px rgba(0,0,0,0.65); padding: 4px;
  }
  .ac-item {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 7px 10px; border-radius: 7px; cursor: pointer; font-family: ui-monospace, monospace; font-size: 12px; color: #e2e8f0;
  }
  .ac-item:hover, .ac-item.active { background: rgba(220,38,38,0.22); color: #fff; }
  .ac-kind { font-size: 9px; font-weight: 700; text-transform: uppercase; padding: 2px 6px; border-radius: 5px; background: #1e293b; color: #94a3b8; }
  .ac-kind.table { background: rgba(220,38,38,0.2); color: #fca5a5; }
  .ac-kind.column { background: rgba(59,130,246,0.2); color: #93c5fd; }
  .ac-kind.keyword { background: rgba(16,185,129,0.18); color: #6ee7b7; }
  .card { background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 16px; }
  .card h3 { margin: 0 0 6px; font-size: 14px; font-weight: 800; }
  .card p { margin: 0 0 12px; font-size: 12px; color: var(--muted); line-height: 1.5; }
  .backup-row {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
    padding: 11px 12px; border-radius: 10px; background: #0b1120; border: 1px solid #1e293b; margin-bottom: 8px;
  }
  /* Row Inspector Drawer */
  .drawer {
    position: fixed; top: 0; right: 0; width: 500px; max-width: 94vw; height: 100vh;
    background: #0d1424; border-left: 1px solid #334155; box-shadow: -20px 0 50px rgba(0,0,0,0.65);
    z-index: 50; display: flex; flex-direction: column;
  }
  .drawer-header { padding: 14px 18px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .drawer-body { flex: 1; overflow-y: auto; padding: 14px 18px; }
  .drawer-footer { padding: 12px 18px; border-top: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .kv-card { background: #111827; border: 1px solid #1f2937; border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; }
  .kv-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
  .kv-key { font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; color: #f87171; }
  .kv-type { font-size: 10px; color: #64748b; font-family: ui-monospace, monospace; }
  .kv-val { font-family: ui-monospace, monospace; font-size: 12px; color: #e2e8f0; white-space: pre-wrap; word-break: break-word; margin: 0; max-height: 220px; overflow-y: auto; }
  .kv-edit { width: 100%; min-height: 36px; background: #070b14; border: 1px solid #334155; border-radius: 8px; padding: 7px 9px; color: #f8fafc; font-family: ui-monospace, monospace; font-size: 12px; resize: vertical; }
  .copy-btn { background: #1e293b; border: 1px solid #334155; color: #cbd5e1; border-radius: 6px; font-size: 10px; padding: 2px 7px; cursor: pointer; }
  .copy-btn:hover { background: #334155; color: #fff; }
  .toast {
    position: fixed; bottom: 18px; right: 18px; z-index: 90; padding: 10px 16px; border-radius: 10px;
    font-size: 12px; font-weight: 700; box-shadow: 0 10px 30px rgba(0,0,0,0.5);
  }
  .toast-ok { background: #065f46; color: #d1fae5; border: 1px solid #10b981; }
  .toast-err { background: #7f1d1d; color: #fee2e2; border: 1px solid #ef4444; }
</style>
</head>
<body>

<div id="loginView">
  <form class="login-card" id="loginForm">
    <h1 class="login-title">Bismac SQLite DB Manager</h1>
    <p class="login-sub">Super Admin authentication is required to inspect, query, backup, or restore the local SQLite database.</p>
    <div id="loginError" class="error-box hidden"></div>
    <div class="field">
      <label for="emailInput">Username</label>
      <input id="emailInput" type="text" required placeholder="Enter username" autocomplete="off" />
    </div>
    <div class="field">
      <label for="passInput">Password</label>
      <input id="passInput" type="password" required placeholder="Enter password" autocomplete="off" />
    </div>
    <button type="submit" class="btn btn-primary btn-full" id="loginBtn">Sign In to Database Manager</button>
  </form>
</div>

<div id="appView" class="hidden">
  <aside class="sidebar">
    <div class="sidebar-header">
      <div class="sidebar-brand">
        <span>Bismac SQLite</span>
        <button id="modeToggleBtn" class="badge badge-ro" title="Click to toggle Read-Only / Write Mode">READ-ONLY</button>
      </div>
      <div class="db-path" id="dbPathLabel"></div>
    </div>
    <div class="nav-tabs">
      <button class="nav-tab active" data-tab="TABLES">Tables</button>
      <button class="nav-tab" data-tab="QUERY">SQL Query</button>
      <button class="nav-tab" data-tab="BACKUP">Backup</button>
    </div>
    <div class="sidebar-search">
      <input id="tableSearch" type="text" placeholder="Filter tables..." />
    </div>
    <div class="table-list" id="tableList"></div>
    <div class="sidebar-footer">
      <span id="userLabel" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></span>
      <button class="btn btn-ghost" id="logoutBtn" style="padding:5px 10px;font-size:11px;">Logout</button>
    </div>
  </aside>

  <!-- VIEW 1: TABLES -->
  <main class="main" id="tablesPanel">
    <div class="topbar">
      <div class="topbar-left">
        <span class="current-table" id="currentTableTitle">Select a table</span>
        <span class="meta-text" id="currentTableMeta"></span>
      </div>
      <div class="topbar-actions">
        <input class="search-input" id="rowSearch" type="text" placeholder="Search rows in table..." />
        <button class="btn btn-ghost" id="refreshBtn">Refresh</button>
        <button class="btn btn-primary" id="exportBtn" disabled>Export CSV</button>
      </div>
    </div>
    <div class="grid-wrap" id="gridWrap">
      <div class="empty-state">Select a table on the left to inspect its columns and rows.</div>
    </div>
    <div class="pager">
      <span id="pagerInfo">0 rows</span>
      <div style="display:flex;gap:8px;align-items:center;">
        <button class="btn btn-ghost" id="prevPageBtn" disabled>Prev</button>
        <span id="pageNumLabel">Page 1</span>
        <button class="btn btn-ghost" id="nextPageBtn" disabled>Next</button>
      </div>
    </div>
  </main>

  <!-- VIEW 2: SQL QUERY CONSOLE -->
  <main class="main hidden" id="queryPanel">
    <div class="topbar">
      <div class="topbar-left">
        <span class="current-table">SQL Query Console</span>
        <span class="meta-text" id="queryModeHint">SELECT / PRAGMA allowed. Unlock Write Mode for UPDATE / INSERT / DELETE.</span>
      </div>
      <div class="topbar-actions">
        <button class="btn btn-ghost" id="sampleSelectBtn">Sample SELECT</button>
        <button class="btn btn-ghost" id="runSelectedBtn" disabled title="Highlight any SQL statement in the editor and click to run only the selection">▶ Run Selected</button>
        <button class="btn btn-primary" id="runSqlBtn">▶ Run Query</button>
      </div>
    </div>
    <div class="panel-pad">
      <div class="sql-wrap">
        <textarea id="sqlInput" class="sql-box" spellcheck="false" placeholder="SELECT * FROM employees LIMIT 25;">SELECT id, employee_number, first_name, last_name, employment_status FROM employees LIMIT 25;</textarea>
        <div id="sqlAcMenu" class="ac-menu hidden"></div>
      </div>
      <div id="sqlStatus" class="meta-text">Tip: Highlight any single query to use <strong>Run Selected</strong> (or press <strong>Ctrl+Enter</strong> to run the highlighted query / full editor). Press <strong>Tab</strong> to autocomplete.</div>
      <div class="grid-wrap" id="sqlResultWrap" style="border:1px solid var(--border);border-radius:12px;background:#0a0f1a;">
        <div class="empty-state">Run a SQL query above to see results here.</div>
      </div>
    </div>
  </main>

  <!-- VIEW 3: BACKUP & RESTORE -->
  <main class="main hidden" id="backupPanel">
    <div class="topbar">
      <div class="topbar-left">
        <span class="current-table">Backup &amp; Restore Database</span>
        <span class="meta-text">Full SQLite snapshots stored in C:\\ProgramData\\MagicCard\\backups</span>
      </div>
      <div class="topbar-actions">
        <button class="btn btn-green" id="createBackupBtn">⬇ Create Backup Now</button>
        <button class="btn btn-ghost" id="downloadLiveBtn">Download Live DB</button>
      </div>
    </div>
    <div class="panel-pad">
      <div class="card">
        <h3>Restore from External .db File</h3>
        <p>Upload any previously downloaded <code>magiccard.db</code> backup file to restore it. A safety backup of your current database is always created automatically before restoring.</p>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
          <input type="file" id="restoreFileInput" accept=".db,.bak,.sqlite,.sqlite3" style="font-size:12px;color:var(--muted);" />
          <button class="btn btn-amber" id="uploadRestoreBtn">Restore Uploaded File</button>
        </div>
      </div>

      <div class="card" style="flex:1;display:flex;flex-direction:column;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <h3 style="margin:0;">Saved Local Backups</h3>
          <button class="btn btn-ghost" id="refreshBackupsBtn" style="padding:5px 10px;font-size:11px;">Refresh List</button>
        </div>
        <div id="backupsList"></div>
      </div>
    </div>
  </main>
</div>

<!-- Row Inspector & Editor Drawer -->
<div id="rowDrawer" class="drawer hidden">
  <div class="drawer-header">
    <div>
      <div style="font-weight:800;font-size:14px;" id="drawerTitle">Row Inspector</div>
      <div style="font-size:11px;color:var(--muted);" id="drawerSubtitle"></div>
    </div>
    <div style="display:flex;gap:6px;">
      <button class="btn btn-ghost" id="prevRowBtn" style="padding:5px 9px;">↑</button>
      <button class="btn btn-ghost" id="nextRowBtn" style="padding:5px 9px;">↓</button>
      <button class="btn btn-ghost" id="closeDrawerBtn" style="padding:5px 10px;">✕</button>
    </div>
  </div>
  <div class="drawer-body" id="drawerBody"></div>
  <div class="drawer-footer hidden" id="drawerFooter">
    <button class="btn btn-ghost" id="deleteRowBtn" style="color:#fca5a5;border-color:#7f1d1d;">Delete Row</button>
    <button class="btn btn-primary" id="saveRowBtn">Save Changes</button>
  </div>
</div>

<div id="toast" class="toast hidden"></div>

<script>
  const state = {
    activeTab: 'TABLES',
    writeMode: false,
    tables: [],
    currentTable: null,
    columns: [],
    rows: [],
    totalRows: 0,
    page: 1,
    pageSize: 25,
    search: '',
    selectedRowIndex: -1,
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg, isError = false) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast ' + (isError ? 'toast-err' : 'toast-ok');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function updateModeBadge() {
    const btn = $('modeToggleBtn');
    if (state.writeMode) {
      btn.textContent = 'WRITE MODE';
      btn.className = 'badge badge-rw';
      $('queryModeHint').textContent = 'WRITE MODE ACTIVE: SELECT, INSERT, UPDATE, DELETE enabled (auto-backup runs before first write).';
    } else {
      btn.textContent = 'READ-ONLY';
      btn.className = 'badge badge-ro';
      $('queryModeHint').textContent = 'READ-ONLY: SELECT / PRAGMA allowed. Click READ-ONLY badge on the left to unlock Write Mode.';
    }
    if (state.selectedRowIndex >= 0 && !$('rowDrawer').classList.contains('hidden')) {
      openRowDrawer(state.selectedRowIndex);
    }
  }

  $('modeToggleBtn').addEventListener('click', () => {
    if (!state.writeMode) {
      if (!confirm('Unlock WRITE MODE?\\n\\nYou will be able to edit/delete rows and run write SQL queries. An automatic backup will be saved before your first change.')) {
        return;
      }
      state.writeMode = true;
      showToast('Write Mode unlocked (auto-backup enabled)');
    } else {
      state.writeMode = false;
      showToast('Switched back to Read-Only mode');
    }
    updateModeBadge();
  });

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $('tablesPanel').classList.toggle('hidden', tab !== 'TABLES');
    $('queryPanel').classList.toggle('hidden', tab !== 'QUERY');
    $('backupPanel').classList.toggle('hidden', tab !== 'BACKUP');
    if (tab !== 'TABLES') $('rowDrawer').classList.add('hidden');
    if (tab === 'BACKUP') loadBackups();
  }

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  function showLogin() {
    $('loginView').classList.remove('hidden');
    $('appView').classList.add('hidden');
    $('rowDrawer').classList.add('hidden');
  }

  function showApp(user, dbPath) {
    $('loginView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    $('userLabel').textContent = user.email;
    $('dbPathLabel').textContent = dbPath;
    updateModeBadge();
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, { credentials: 'same-origin', ...opts });
    if (res.status === 401) {
      showLogin();
      throw new Error('Unauthorized');
    }
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Request failed');
    return json;
  }

  async function checkSession() {
    try {
      const data = await fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json());
      if (data.authenticated) {
        showApp(data.user, data.dbPath);
        await loadTables();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('loginError').classList.add('hidden');
    $('loginBtn').disabled = true;
    $('loginBtn').textContent = 'Verifying...';
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: $('emailInput').value.trim(), password: $('passInput').value }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        $('loginError').textContent = json.error || 'Invalid credentials.';
        $('loginError').classList.remove('hidden');
        return;
      }
      $('passInput').value = '';
      showApp(json.user, json.dbPath);
      await loadTables();
    } catch {
      $('loginError').textContent = 'Failed to connect to local DB Manager.';
      $('loginError').classList.remove('hidden');
    } finally {
      $('loginBtn').disabled = false;
      $('loginBtn').textContent = 'Sign In to Database Manager';
    }
  });

  $('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    state.writeMode = false;
    showLogin();
  });

  async function loadTables() {
    const json = await api('/api/tables');
    state.tables = json.tables || [];
    renderTableList();
    if (!state.currentTable && state.tables.length > 0) {
      selectTable(state.tables[0].name);
    } else if (state.currentTable) {
      await loadRows();
    }
  }

  function renderTableList() {
    const q = $('tableSearch').value.trim().toLowerCase();
    const list = $('tableList');
    list.innerHTML = '';
    for (const t of state.tables.filter((x) => x.name.toLowerCase().includes(q))) {
      const btn = document.createElement('button');
      btn.className = 'table-item' + (t.name === state.currentTable ? ' active' : '');
      btn.innerHTML = '<span>' + escapeHtml(t.name) + '</span><span class="count-pill">' + t.count + '</span>';
      btn.addEventListener('click', () => {
        switchTab('TABLES');
        selectTable(t.name);
      });
      list.appendChild(btn);
    }
  }

  function selectTable(name) {
    state.currentTable = name;
    state.page = 1;
    state.search = '';
    state.selectedRowIndex = -1;
    $('rowSearch').value = '';
    $('rowDrawer').classList.add('hidden');
    $('exportBtn').disabled = false;
    renderTableList();
    loadRows();
  }

  async function loadRows() {
    if (!state.currentTable) return;
    const qs = new URLSearchParams({
      name: state.currentTable,
      page: String(state.page),
      pageSize: String(state.pageSize),
      q: state.search,
    });
    const json = await api('/api/table?' + qs.toString());
    state.columns = json.columns || [];
    state.rows = json.rows || [];
    state.totalRows = json.total || 0;
    renderGrid();
  }

  function renderGrid() {
    $('currentTableTitle').textContent = state.currentTable || 'Select a table';
    $('currentTableMeta').textContent = state.columns.length + ' columns • ' + state.totalRows + ' rows (click any row to inspect' + (state.writeMode ? ' / edit' : '') + ')';

    const wrap = $('gridWrap');
    if (state.rows.length === 0) {
      wrap.innerHTML = '<div class="empty-state">No rows found in <strong>' + escapeHtml(state.currentTable) + '</strong>.</div>';
    } else {
      let html = '<table><thead><tr><th style="width:44px;">#</th>';
      for (const col of state.columns) {
        html += '<th>' + escapeHtml(col.name) + '<span class="col-type">' + escapeHtml(col.type || 'ANY') + (col.pk ? ' • PK' : '') + '</span></th>';
      }
      html += '</tr></thead><tbody>';
      const startNum = (state.page - 1) * state.pageSize + 1;
      state.rows.forEach((row, idx) => {
        const cls = idx === state.selectedRowIndex ? ' class="selected"' : '';
        html += '<tr data-idx="' + idx + '"' + cls + '><td style="color:#64748b;font-family:monospace;">' + (startNum + idx) + '</td>';
        for (const col of state.columns) {
          const val = row[col.name];
          if (val === null || val === undefined) {
            html += '<td class="null-val">NULL</td>';
          } else if (val === '[ENCRYPTED]') {
            html += '<td class="enc-val">[ENCRYPTED]</td>';
          } else {
            const text = typeof val === 'object' ? JSON.stringify(val) : String(val);
            html += '<td title="' + escapeHtml(text.slice(0, 300)) + '">' + escapeHtml(text.slice(0, 120)) + '</td>';
          }
        }
        html += '</tr>';
      });
      html += '</tbody></table>';
      wrap.innerHTML = html;
      wrap.querySelectorAll('tbody tr').forEach((tr) => {
        tr.addEventListener('click', () => openRowDrawer(Number(tr.getAttribute('data-idx'))));
      });
    }

    const totalPages = Math.max(1, Math.ceil(state.totalRows / state.pageSize));
    $('pagerInfo').textContent = 'Showing ' + state.rows.length + ' of ' + state.totalRows + ' rows';
    $('pageNumLabel').textContent = 'Page ' + state.page + ' / ' + totalPages;
    $('prevPageBtn').disabled = state.page <= 1;
    $('nextPageBtn').disabled = state.page >= totalPages;
  }

  function formatPrettyValue(val) {
    if (val === null || val === undefined) return '';
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
        try { return JSON.stringify(JSON.parse(trimmed), null, 2); } catch {}
      }
      return val;
    }
    if (typeof val === 'object') return JSON.stringify(val, null, 2);
    return String(val);
  }

  function openRowDrawer(idx) {
    if (idx < 0 || idx >= state.rows.length) return;
    state.selectedRowIndex = idx;
    const row = state.rows[idx];
    const rowNum = (state.page - 1) * state.pageSize + idx + 1;
    const pkCol = state.columns.find((c) => c.pk)?.name || null;

    $('drawerTitle').textContent = state.currentTable + ' — Row #' + rowNum;
    $('drawerSubtitle').textContent = state.writeMode ? 'Write Mode: edit fields below and click Save' : state.columns.length + ' columns (Read-Only)';
    $('prevRowBtn').disabled = idx <= 0;
    $('nextRowBtn').disabled = idx >= state.rows.length - 1;

    const body = $('drawerBody');
    body.innerHTML = '';
    for (const col of state.columns) {
      const rawVal = row[col.name];
      const isEncrypted = rawVal === '[ENCRYPTED]';
      const isReadOnlyCol = !state.writeMode || col.pk || isEncrypted || state.currentTable === 'local_auth_users';
      const pretty = rawVal === null || rawVal === undefined ? 'NULL' : formatPrettyValue(rawVal);

      const card = document.createElement('div');
      card.className = 'kv-card';
      if (isReadOnlyCol) {
        card.innerHTML =
          '<div class="kv-head">' +
            '<div><span class="kv-key">' + escapeHtml(col.name) + '</span> <span class="kv-type">' + escapeHtml(col.type || 'ANY') + (col.pk ? ' • PK' : '') + '</span></div>' +
            '<button class="copy-btn" type="button">Copy</button>' +
          '</div>' +
          '<pre class="kv-val">' + escapeHtml(pretty) + '</pre>';
        const btn = card.querySelector('.copy-btn');
        btn.addEventListener('click', () => {
          navigator.clipboard.writeText(pretty).then(() => {
            btn.textContent = 'Copied!';
            setTimeout(() => (btn.textContent = 'Copy'), 1200);
          });
        });
      } else {
        const editVal = rawVal === null || rawVal === undefined ? '' : String(rawVal);
        card.innerHTML =
          '<div class="kv-head">' +
            '<div><span class="kv-key">' + escapeHtml(col.name) + '</span> <span class="kv-type">' + escapeHtml(col.type || 'ANY') + '</span></div>' +
            '<span class="kv-type">editable</span>' +
          '</div>' +
          '<textarea class="kv-edit" data-col="' + escapeHtml(col.name) + '">' + escapeHtml(editVal) + '</textarea>';
      }
      body.appendChild(card);
    }

    const canMutate = state.writeMode && Boolean(pkCol) && state.currentTable !== 'local_auth_users';
    $('drawerFooter').classList.toggle('hidden', !canMutate);
    $('rowDrawer').classList.remove('hidden');
    document.querySelectorAll('#gridWrap tbody tr').forEach((tr) => {
      tr.classList.toggle('selected', Number(tr.getAttribute('data-idx')) === idx);
    });
  }

  $('saveRowBtn').addEventListener('click', async () => {
    const row = state.rows[state.selectedRowIndex];
    const pkCol = state.columns.find((c) => c.pk)?.name;
    if (!row || !pkCol) return;

    const updates = {};
    $('drawerBody').querySelectorAll('textarea.kv-edit').forEach((ta) => {
      const col = ta.getAttribute('data-col');
      const oldVal = row[col] === null || row[col] === undefined ? '' : String(row[col]);
      if (ta.value !== oldVal) {
        updates[col] = ta.value === '' ? null : ta.value;
      }
    });

    if (Object.keys(updates).length === 0) {
      showToast('No changes to save');
      return;
    }

    try {
      await api('/api/row', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table: state.currentTable, pkCol, pkVal: row[pkCol], updates }),
      });
      showToast('Row updated in SQLite!');
      await loadRows();
      openRowDrawer(state.selectedRowIndex);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('deleteRowBtn').addEventListener('click', async () => {
    const row = state.rows[state.selectedRowIndex];
    const pkCol = state.columns.find((c) => c.pk)?.name;
    if (!row || !pkCol) return;
    if (!confirm('Permanently delete row where ' + pkCol + ' = ' + row[pkCol] + ' from "' + state.currentTable + '"?')) return;

    try {
      await api('/api/row', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table: state.currentTable, pkCol, pkVal: row[pkCol] }),
      });
      showToast('Row deleted from SQLite');
      $('rowDrawer').classList.add('hidden');
      state.selectedRowIndex = -1;
      await loadTables();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('closeDrawerBtn').addEventListener('click', () => {
    $('rowDrawer').classList.add('hidden');
    state.selectedRowIndex = -1;
    document.querySelectorAll('#gridWrap tbody tr.selected').forEach((tr) => tr.classList.remove('selected'));
  });
  $('prevRowBtn').addEventListener('click', () => openRowDrawer(state.selectedRowIndex - 1));
  $('nextRowBtn').addEventListener('click', () => openRowDrawer(state.selectedRowIndex + 1));

  // SQL Query Console + Autocomplete (Tab to complete tables, columns, keywords)
  const SQL_KEYWORDS = ['SELECT', 'FROM', 'WHERE', 'ORDER BY', 'GROUP BY', 'LIMIT', 'INSERT INTO', 'UPDATE', 'SET', 'DELETE FROM', 'JOIN', 'LEFT JOIN', 'COUNT(*)', 'DISTINCT', 'LIKE', 'AND', 'OR', 'IS NULL', 'IS NOT NULL', 'DESC', 'ASC'];
  const acState = { items: [], activeIdx: 0, tokenStart: 0, tokenEnd: 0 };

  function hideAc() {
    acState.items = [];
    acState.activeIdx = 0;
    $('sqlAcMenu').classList.add('hidden');
  }

  function computeSqlSuggestions() {
    const ta = $('sqlInput');
    const pos = ta.selectionStart || 0;
    const before = ta.value.slice(0, pos);
    const tokenMatch = /([a-zA-Z0-9_]+)$/.exec(before);
    if (!tokenMatch) {
      hideAc();
      return;
    }

    const token = tokenMatch[1];
    const tokenLower = token.toLowerCase();
    acState.tokenStart = pos - token.length;
    acState.tokenEnd = pos;

    const prefixBeforeToken = before.slice(0, acState.tokenStart).trimEnd().toUpperCase();
    const expectsTable = /(FROM|JOIN|UPDATE|INTO|TABLE)$/.test(prefixBeforeToken);

    // Find tables referenced anywhere in the query for smart column suggestions
    const referencedTables = new Set();
    const fullLower = ta.value.toLowerCase();
    for (const t of state.tables) {
      if (fullLower.includes(t.name.toLowerCase())) referencedTables.add(t.name);
    }

    const candidates = [];
    const seen = new Set();
    const add = (label, kind) => {
      const k = kind + ':' + label.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      candidates.push({ label, kind });
    };

    if (expectsTable) {
      for (const t of state.tables) {
        if (t.name.toLowerCase().startsWith(tokenLower)) add(t.name, 'table');
      }
      for (const t of state.tables) {
        if (!t.name.toLowerCase().startsWith(tokenLower) && t.name.toLowerCase().includes(tokenLower)) add(t.name, 'table');
      }
    } else {
      // Columns from referenced tables first
      for (const t of state.tables) {
        if (referencedTables.has(t.name) && Array.isArray(t.columns)) {
          for (const col of t.columns) {
            if (col.toLowerCase().startsWith(tokenLower)) add(col, 'column');
          }
        }
      }
      // Table names
      for (const t of state.tables) {
        if (t.name.toLowerCase().startsWith(tokenLower)) add(t.name, 'table');
      }
      // SQL keywords
      for (const kw of SQL_KEYWORDS) {
        if (kw.toLowerCase().startsWith(tokenLower)) add(kw, 'keyword');
      }
    }

    const filtered = candidates.filter((c) => c.label.toLowerCase() !== tokenLower).slice(0, 12);
    if (filtered.length === 0) {
      hideAc();
      return;
    }

    acState.items = filtered;
    acState.activeIdx = 0;
    renderAcMenu();
  }

  function renderAcMenu() {
    const menu = $('sqlAcMenu');
    menu.innerHTML = '';
    acState.items.forEach((item, idx) => {
      const div = document.createElement('div');
      div.className = 'ac-item' + (idx === acState.activeIdx ? ' active' : '');
      div.innerHTML =
        '<span>' + escapeHtml(item.label) + '</span>' +
        '<span style="display:flex;align-items:center;gap:6px;">' +
          '<span class="ac-kind ' + item.kind + '">' + item.kind + '</span>' +
          (idx === acState.activeIdx ? '<span style="font-size:9px;color:#94a3b8;">Tab ↹</span>' : '') +
        '</span>';
      div.addEventListener('mousedown', (e) => {
        e.preventDefault();
        applyAcItem(item.label);
      });
      menu.appendChild(div);
    });
    menu.classList.remove('hidden');
  }

  function applyAcItem(text) {
    const ta = $('sqlInput');
    const val = ta.value;
    const nextVal = val.slice(0, acState.tokenStart) + text + val.slice(acState.tokenEnd);
    const nextPos = acState.tokenStart + text.length;
    ta.value = nextVal;
    ta.focus();
    ta.setSelectionRange(nextPos, nextPos);
    hideAc();
  }

  function getSelectedSql() {
    const ta = $('sqlInput');
    if (!ta) return '';
    const start = ta.selectionStart || 0;
    const end = ta.selectionEnd || 0;
    if (end <= start) return '';
    return ta.value.slice(start, end).trim();
  }

  function updateSelectionButtons() {
    const sel = getSelectedSql();
    const btn = $('runSelectedBtn');
    if (!btn) return;
    if (sel) {
      btn.disabled = false;
      btn.style.background = '#059669';
      btn.style.borderColor = '#10b981';
      btn.style.color = '#ffffff';
    } else {
      btn.disabled = true;
      btn.style.background = '';
      btn.style.borderColor = '';
      btn.style.color = '';
    }
  }

  $('sqlInput').addEventListener('input', () => { computeSqlSuggestions(); updateSelectionButtons(); });
  $('sqlInput').addEventListener('click', () => { computeSqlSuggestions(); updateSelectionButtons(); });
  $('sqlInput').addEventListener('select', updateSelectionButtons);
  $('sqlInput').addEventListener('keyup', updateSelectionButtons);
  $('sqlInput').addEventListener('mouseup', updateSelectionButtons);
  $('sqlInput').addEventListener('blur', () => setTimeout(hideAc, 120));
  $('sqlInput').addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      hideAc();
      const sel = getSelectedSql();
      if (sel) {
        executeSqlQuery(sel, true);
      } else {
        executeSqlQuery($('sqlInput').value.trim(), false);
      }
      return;
    }
    if (acState.items.length === 0) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      applyAcItem(acState.items[acState.activeIdx].label);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      acState.activeIdx = (acState.activeIdx + 1) % acState.items.length;
      renderAcMenu();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      acState.activeIdx = (acState.activeIdx - 1 + acState.items.length) % acState.items.length;
      renderAcMenu();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      hideAc();
    }
  });

  $('sampleSelectBtn').addEventListener('click', () => {
    const tbl = state.currentTable || 'employees';
    $('sqlInput').value = 'SELECT * FROM "' + tbl + '" LIMIT 25;';
  });

  async function executeSqlQuery(sql, isSelection) {
    if (!sql) {
      if (isSelection) showToast('Highlight a SQL query in the editor first.', true);
      return;
    }
    const isRead = /^\\s*(SELECT|PRAGMA|WITH|EXPLAIN)\\b/i.test(sql);
    if (!isRead) {
      if (!state.writeMode) {
        showToast('Unlock WRITE MODE first to run UPDATE / INSERT / DELETE queries.', true);
        return;
      }
      if (!confirm('Execute ' + (isSelection ? 'SELECTED ' : '') + 'write SQL query on magiccard.db?\\n\\n' + sql.slice(0, 200))) return;
    }

    $('runSqlBtn').disabled = true;
    $('runSelectedBtn').disabled = true;
    try {
      const json = await api('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql, allowWrite: state.writeMode }),
      });

      const prefix = isSelection ? 'Selected query: ' : '';
      if (json.mode === 'read') {
        $('sqlStatus').textContent = prefix + 'Returned ' + json.rows.length + ' row(s) in ' + json.durationMs + ' ms';
        const wrap = $('sqlResultWrap');
        if (json.rows.length === 0) {
          wrap.innerHTML = '<div class="empty-state">Query succeeded — 0 rows returned.</div>';
        } else {
          let html = '<table><thead><tr><th style="width:40px;">#</th>';
          for (const col of json.columns) html += '<th>' + escapeHtml(col) + '</th>';
          html += '</tr></thead><tbody>';
          json.rows.forEach((r, i) => {
            html += '<tr><td style="color:#64748b;font-family:monospace;">' + (i + 1) + '</td>';
            for (const col of json.columns) {
              const v = r[col];
              html += v === null || v === undefined
                ? '<td class="null-val">NULL</td>'
                : '<td>' + escapeHtml(typeof v === 'object' ? JSON.stringify(v) : String(v).slice(0, 140)) + '</td>';
            }
            html += '</tr>';
          });
          html += '</tbody></table>';
          wrap.innerHTML = html;
        }
      } else {
        $('sqlStatus').textContent = prefix + 'Write query succeeded — ' + json.changes + ' row(s) affected in ' + json.durationMs + ' ms';
        $('sqlResultWrap').innerHTML = '<div class="empty-state" style="color:#6ee7b7;">Query executed successfully (' + json.changes + ' row(s) changed).</div>';
        showToast('SQL executed (' + json.changes + ' rows affected)');
        loadTables();
      }
    } catch (err) {
      $('sqlStatus').textContent = 'Error: ' + err.message;
      showToast(err.message, true);
    } finally {
      $('runSqlBtn').disabled = false;
      updateSelectionButtons();
    }
  }

  // Keep textarea selection intact when clicking Run Selected
  $('runSelectedBtn').addEventListener('mousedown', (e) => e.preventDefault());
  $('runSelectedBtn').addEventListener('click', () => {
    executeSqlQuery(getSelectedSql(), true);
  });

  $('runSqlBtn').addEventListener('click', () => {
    executeSqlQuery($('sqlInput').value.trim(), false);
  });

  // Backup & Restore
  async function loadBackups() {
    try {
      const json = await api('/api/backups');
      const list = $('backupsList');
      const backups = json.backups || [];
      if (backups.length === 0) {
        list.innerHTML = '<div class="meta-text">No backups yet. Click "Create Backup Now" above.</div>';
        return;
      }
      list.innerHTML = '';
      for (const b of backups) {
        const div = document.createElement('div');
        div.className = 'backup-row';
        div.innerHTML =
          '<div>' +
            '<div style="font-family:ui-monospace,monospace;font-size:12px;font-weight:700;color:#fff;">' + escapeHtml(b.filename) + '</div>' +
            '<div class="meta-text">' + formatBytes(b.sizeBytes) + ' • ' + new Date(b.createdAt).toLocaleString() + '</div>' +
          '</div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button class="btn btn-ghost dl-btn" style="padding:6px 10px;font-size:11px;">Download</button>' +
            '<button class="btn btn-amber restore-btn" style="padding:6px 10px;font-size:11px;">Restore</button>' +
          '</div>';
        div.querySelector('.dl-btn').addEventListener('click', () => {
          window.location.href = '/api/backup/download?file=' + encodeURIComponent(b.filename);
        });
        div.querySelector('.restore-btn').addEventListener('click', async () => {
          if (!confirm('Restore database from "' + b.filename + '"?\\n\\nYour current database will be backed up automatically before restoring.')) return;
          try {
            const res = await api('/api/restore', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ filename: b.filename }),
            });
            showToast(res.message || 'Database restored!');
            await loadBackups();
            await loadTables();
          } catch (err) {
            showToast(err.message, true);
          }
        });
        list.appendChild(div);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  $('createBackupBtn').addEventListener('click', async () => {
    try {
      const json = await api('/api/backup', { method: 'POST' });
      showToast('Backup created: ' + json.backup.filename);
      await loadBackups();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('downloadLiveBtn').addEventListener('click', () => {
    window.location.href = '/api/backup/download?live=1';
  });

  $('refreshBackupsBtn').addEventListener('click', loadBackups);

  $('uploadRestoreBtn').addEventListener('click', async () => {
    const file = $('restoreFileInput').files?.[0];
    if (!file) {
      showToast('Please choose a .db backup file first.', true);
      return;
    }
    if (!confirm('Restore database from uploaded file "' + file.name + '"?\\n\\nA safety backup of your current DB will be saved first.')) return;

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64Data = String(reader.result || '').split(',')[1] || '';
        const res = await api('/api/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uploadedName: file.name, base64Data }),
        });
        showToast(res.message || 'Database restored from uploaded file!');
        $('restoreFileInput').value = '';
        await loadBackups();
        await loadTables();
      } catch (err) {
        showToast(err.message, true);
      }
    };
    reader.readAsDataURL(file);
  });

  $('tableSearch').addEventListener('input', renderTableList);
  let searchTimer = null;
  $('rowSearch').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = $('rowSearch').value.trim();
      state.page = 1;
      loadRows();
    }, 200);
  });
  $('refreshBtn').addEventListener('click', loadTables);
  $('prevPageBtn').addEventListener('click', () => { if (state.page > 1) { state.page--; loadRows(); } });
  $('nextPageBtn').addEventListener('click', () => { state.page++; loadRows(); });
  $('exportBtn').addEventListener('click', () => {
    if (!state.currentTable) return;
    window.location.href = '/api/export?name=' + encodeURIComponent(state.currentTable);
  });

  checkSession();
</script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    const pathname = urlObj.pathname;

    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(HTML_PAGE);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/me') {
      const session = getSession(req);
      if (!session) {
        sendJson(res, 200, { authenticated: false });
        return;
      }
      sendJson(res, 200, {
        authenticated: true,
        user: { email: session.email, fullName: session.fullName },
        dbPath: DB_PATH,
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/login') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      if (!email || !password) {
        sendJson(res, 400, { success: false, error: 'Username and password are required.' });
        return;
      }

      const db = openReadOnlyDb();
      try {
        const user = db
          .prepare('SELECT id, email, full_name, password_hash, role_name FROM local_auth_users WHERE LOWER(email) = ? LIMIT 1')
          .get(email);

        if (!user || !verifyScryptPassword(password, String(user.password_hash || ''))) {
          sendJson(res, 401, { success: false, error: 'Invalid Super Admin username or password.' });
          return;
        }

        const isSuperAdmin = String(user.role_name || '').toLowerCase() === 'super admin';
        if (!isSuperAdmin) {
          sendJson(res, 403, { success: false, error: 'Access denied. Only Super Admin accounts can open the SQLite DB Manager.' });
          return;
        }

        const token = crypto.randomBytes(32).toString('hex');
        sessions.set(token, {
          userId: String(user.id),
          email: String(user.email),
          fullName: String(user.full_name || user.email),
          createdAt: Date.now(),
        });

        sendJson(
          res,
          200,
          {
            success: true,
            user: { email: String(user.email), fullName: String(user.full_name || user.email) },
            dbPath: DB_PATH,
          },
          { 'Set-Cookie': `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/` }
        );
      } finally {
        db.close();
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/logout') {
      const session = getSession(req);
      if (session) sessions.delete(session.token);
      sendJson(
        res,
        200,
        { success: true },
        { 'Set-Cookie': `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` }
      );
      return;
    }

    // All routes below require Super Admin authentication
    const session = getSession(req);
    if (!session) {
      sendJson(res, 401, { error: 'Authentication required.' });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/tables') {
      const db = openReadOnlyDb();
      try {
        const names = listValidTables(db);
        const tables = names.map((name) => {
          const ident = `"${name.replace(/"/g, '""')}"`;
          const cntRow = db.prepare(`SELECT COUNT(*) AS cnt FROM ${ident}`).get();
          const cols = db.prepare(`PRAGMA table_info(${ident})`).all().map((c) => String(c.name));
          return { name, count: Number(cntRow?.cnt || 0), columns: cols };
        });
        sendJson(res, 200, { tables });
      } finally {
        db.close();
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/table') {
      const tableName = urlObj.searchParams.get('name') || '';
      const page = Math.max(1, Number(urlObj.searchParams.get('page') || 1));
      const pageSize = Math.min(100, Math.max(1, Number(urlObj.searchParams.get('pageSize') || 25)));
      const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();

      const db = openReadOnlyDb();
      try {
        const ident = safeTableIdent(db, tableName);
        if (!ident) {
          sendJson(res, 404, { error: 'Table not found.' });
          return;
        }
        const columns = db.prepare(`PRAGMA table_info(${ident})`).all().map((c) => ({
          name: String(c.name),
          type: String(c.type || ''),
          pk: Boolean(c.pk),
        }));
        const allRows = db.prepare(`SELECT * FROM ${ident}`).all().map((r) => maskRow(tableName, r));
        const filtered = q
          ? allRows.filter((row) =>
              Object.values(row).some((val) => val !== null && val !== undefined && String(val).toLowerCase().includes(q))
            )
          : allRows;
        const offset = (page - 1) * pageSize;
        sendJson(res, 200, {
          table: tableName,
          columns,
          rows: filtered.slice(offset, offset + pageSize),
          total: filtered.length,
          page,
          pageSize,
        });
      } finally {
        db.close();
      }
      return;
    }

    if (req.method === 'PUT' && pathname === '/api/row') {
      const body = await readBody(req);
      const { table, pkCol, pkVal, updates } = body;
      if (!table || !pkCol || pkVal === undefined || !updates || typeof updates !== 'object') {
        sendJson(res, 400, { error: 'table, pkCol, pkVal, and updates are required.' });
        return;
      }
      if (table === 'local_auth_users') {
        sendJson(res, 403, { error: 'Editing local_auth_users directly is locked for security.' });
        return;
      }

      ensureAutoBackupBeforeWrite();
      const db = openReadWriteDb();
      try {
        const ident = safeTableIdent(db, table);
        if (!ident) {
          sendJson(res, 404, { error: 'Table not found.' });
          return;
        }
        const validCols = new Set(db.prepare(`PRAGMA table_info(${ident})`).all().map((c) => String(c.name)));
        if (!validCols.has(pkCol)) {
          sendJson(res, 400, { error: 'Invalid primary key column.' });
          return;
        }

        if (table === 'system_settings') {
          const targetRow = db.prepare(`SELECT key FROM ${ident} WHERE ${safeColIdent(pkCol)} = ?`).get(pkVal);
          if (targetRow && isProtectedSettingKey(targetRow.key)) {
            sendJson(res, 403, { error: 'Protected security setting cannot be edited here.' });
            return;
          }
        }

        const setParts = [];
        const params = [];
        for (const [col, val] of Object.entries(updates)) {
          if (!validCols.has(col) || col === pkCol || isSensitiveColumn(col)) continue;
          setParts.push(`${safeColIdent(col)} = ?`);
          params.push(val);
        }
        if (setParts.length === 0) {
          sendJson(res, 400, { error: 'No editable columns provided.' });
          return;
        }
        params.push(pkVal);
        const result = db.prepare(`UPDATE ${ident} SET ${setParts.join(', ')} WHERE ${safeColIdent(pkCol)} = ?`).run(...params);
        sendJson(res, 200, { success: true, changes: Number(result.changes || 0) });
      } finally {
        db.close();
      }
      return;
    }

    if (req.method === 'DELETE' && pathname === '/api/row') {
      const body = await readBody(req);
      const { table, pkCol, pkVal } = body;
      if (!table || !pkCol || pkVal === undefined) {
        sendJson(res, 400, { error: 'table, pkCol, and pkVal are required.' });
        return;
      }
      if (table === 'local_auth_users') {
        sendJson(res, 403, { error: 'Deleting local_auth_users directly is locked for security.' });
        return;
      }

      ensureAutoBackupBeforeWrite();
      const db = openReadWriteDb();
      try {
        const ident = safeTableIdent(db, table);
        if (!ident) {
          sendJson(res, 404, { error: 'Table not found.' });
          return;
        }
        const validCols = new Set(db.prepare(`PRAGMA table_info(${ident})`).all().map((c) => String(c.name)));
        if (!validCols.has(pkCol)) {
          sendJson(res, 400, { error: 'Invalid primary key column.' });
          return;
        }
        if (table === 'system_settings') {
          const targetRow = db.prepare(`SELECT key FROM ${ident} WHERE ${safeColIdent(pkCol)} = ?`).get(pkVal);
          if (targetRow && isProtectedSettingKey(targetRow.key)) {
            sendJson(res, 403, { error: 'Protected security setting cannot be deleted.' });
            return;
          }
        }
        const result = db.prepare(`DELETE FROM ${ident} WHERE ${safeColIdent(pkCol)} = ?`).run(pkVal);
        sendJson(res, 200, { success: true, changes: Number(result.changes || 0) });
      } finally {
        db.close();
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/query') {
      const body = await readBody(req);
      const sql = String(body.sql || '').trim();
      const allowWrite = Boolean(body.allowWrite);
      if (!sql) {
        sendJson(res, 400, { error: 'SQL query is required.' });
        return;
      }

      const upper = sql.toUpperCase();
      if (upper.includes('ATTACH ') || upper.includes('DETACH ')) {
        sendJson(res, 403, { error: 'ATTACH/DETACH statements are not allowed.' });
        return;
      }

      const readOnly = isReadOnlySql(sql);
      if (!readOnly && !allowWrite) {
        sendJson(res, 403, { error: 'Write Mode is locked. Unlock Write Mode to run write SQL.' });
        return;
      }

      const start = Date.now();
      if (readOnly) {
        const db = openReadOnlyDb();
        try {
          const rows = db.prepare(sql).all().slice(0, 500).map((r) => maskRow('', r));
          const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
          sendJson(res, 200, {
            mode: 'read',
            columns,
            rows,
            durationMs: Date.now() - start,
          });
        } finally {
          db.close();
        }
      } else {
        ensureAutoBackupBeforeWrite();
        const db = openReadWriteDb();
        try {
          const result = db.prepare(sql).run();
          sendJson(res, 200, {
            mode: 'write',
            changes: Number(result.changes || 0),
            lastInsertRowid: Number(result.lastInsertRowid || 0),
            durationMs: Date.now() - start,
          });
        } finally {
          db.close();
        }
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/backups') {
      sendJson(res, 200, { backups: listBackups(), backupDir: BACKUP_DIR });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/backup') {
      const backup = createBackupFile('magiccard_backup');
      sendJson(res, 200, { success: true, backup });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/backup/download') {
      const isLive = urlObj.searchParams.get('live') === '1';
      let targetPath = DB_PATH;
      let downloadName = `magiccard_live_${formatStamp()}.db`;

      if (isLive) {
        const snap = createBackupFile('magiccard_download');
        targetPath = path.join(BACKUP_DIR, snap.filename);
        downloadName = snap.filename;
      } else {
        const file = path.basename(urlObj.searchParams.get('file') || '');
        const full = path.join(BACKUP_DIR, file);
        if (!file || !fs.existsSync(full)) {
          sendJson(res, 404, { error: 'Backup file not found.' });
          return;
        }
        targetPath = full;
        downloadName = file;
      }

      const buf = fs.readFileSync(targetPath);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${downloadName}"`,
        'Content-Length': String(buf.length),
      });
      res.end(buf);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/restore') {
      // Allow up to 60MB JSON body for base64 uploaded .db files
      const body = await readBody(req, 60 * 1024 * 1024);
      let sourceBuffer = null;
      let sourceLabel = '';

      if (body.filename) {
        const safeName = path.basename(String(body.filename));
        const full = path.join(BACKUP_DIR, safeName);
        if (!fs.existsSync(full)) {
          sendJson(res, 404, { error: 'Backup file not found.' });
          return;
        }
        sourceBuffer = fs.readFileSync(full);
        sourceLabel = safeName;
      } else if (body.base64Data) {
        sourceBuffer = Buffer.from(String(body.base64Data), 'base64');
        sourceLabel = String(body.uploadedName || 'uploaded.db');
      } else {
        sendJson(res, 400, { error: 'Provide either filename or base64Data to restore.' });
        return;
      }

      // Validate SQLite 3 file magic header ("SQLite format 3\0")
      const header = sourceBuffer.subarray(0, 16).toString('utf8');
      if (header !== 'SQLite format 3\0') {
        sendJson(res, 400, { error: 'Invalid SQLite database file (missing SQLite format 3 header).' });
        return;
      }

      // Always take a safety backup of the current live DB before overwriting
      const safetyBackup = createBackupFile('magiccard_before_restore');

      // Remove stale WAL/SHM files so the restored DB opens cleanly
      for (const suffix of ['-wal', '-shm']) {
        const walFile = DB_PATH + suffix;
        if (fs.existsSync(walFile)) {
          try { fs.rmSync(walFile, { force: true }); } catch {}
        }
      }

      fs.writeFileSync(DB_PATH, sourceBuffer);
      sendJson(res, 200, {
        success: true,
        message: `Restored database from ${sourceLabel}. Safety backup saved as ${safetyBackup.filename}.`,
        safetyBackup,
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/export') {
      const tableName = urlObj.searchParams.get('name') || '';
      const db = openReadOnlyDb();
      try {
        const ident = safeTableIdent(db, tableName);
        if (!ident) {
          sendJson(res, 404, { error: 'Table not found.' });
          return;
        }
        const columns = db.prepare(`PRAGMA table_info(${ident})`).all().map((c) => String(c.name));
        const rows = db.prepare(`SELECT * FROM ${ident}`).all().map((r) => maskRow(tableName, r));
        const lines = [
          columns.map(escapeCsvCell).join(','),
          ...rows.map((r) => columns.map((c) => escapeCsvCell(r[c])).join(',')),
        ];
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${tableName}.csv"`,
        });
        res.end(lines.join('\r\n'));
      } finally {
        db.close();
      }
      return;
    }

    sendJson(res, 404, { error: 'Not found.' });
  } catch (err) {
    sendJson(res, 500, { error: err?.message || 'Internal server error.' });
  }
});

let activePort = PORT;
let portRetries = 0;

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE' && portRetries < 10) {
    portRetries += 1;
    activePort = portRetries < 10 ? PORT + portRetries : 0;
    server.listen(activePort, HOST);
    return;
  }
  console.error('Failed to start Bismac DB Viewer:', err);
  process.exit(1);
});

server.listen(activePort, HOST, () => {
  const addr = server.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : activePort;
  const url = `http://${HOST}:${boundPort}`;
  console.log('============================================================');
  console.log('  BISMAC CARD - SQLITE DATABASE MANAGER');
  console.log('============================================================');
  console.log(`  Database : ${DB_PATH}`);
  console.log(`  Backups  : ${BACKUP_DIR}`);
  console.log(`  URL      : ${url}`);
  console.log('  Close this window (or press Ctrl+C) to stop the server.');
  console.log('============================================================');

  if (process.platform === 'win32' && !process.env.NO_OPEN_BROWSER) {
    exec(`start "" "${url}"`);
  }
});
