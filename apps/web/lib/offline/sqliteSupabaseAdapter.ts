import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getSqliteDb, SqliteDatabase, hashOfflinePassword } from './sqliteDb';
import { getLocalUploadsDir } from './config';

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

const BOOLEAN_COLUMNS = new Set([
  'is_active',
  'is_default',
  'is_system',
  'consolidator',
]);

// Known parent/child relation hints for Supabase embedded selects e.g. `branches(id, name)`
const BELONGS_TO_MAP: Record<string, { table: string; fk: string; pk: string }> = {
  branches: { table: 'branches', fk: 'branch_id', pk: 'id' },
  branch: { table: 'branches', fk: 'branch_id', pk: 'id' },
  departments: { table: 'departments', fk: 'department_id', pk: 'id' },
  department: { table: 'departments', fk: 'department_id', pk: 'id' },
  positions: { table: 'positions', fk: 'position_id', pk: 'id' },
  position: { table: 'positions', fk: 'position_id', pk: 'id' },
  companies: { table: 'companies', fk: 'company_id', pk: 'id' },
  employees: { table: 'employees', fk: 'employee_id', pk: 'id' },
  kiosks: { table: 'kiosks', fk: 'kiosk_id', pk: 'id' },
  roles: { table: 'roles', fk: 'role_id', pk: 'id' },
  permissions: { table: 'permissions', fk: 'permission_id', pk: 'id' },
  profiles: { table: 'profiles', fk: 'user_id', pk: 'id' },
  card_templates: { table: 'card_templates', fk: 'template_id', pk: 'id' },
};

const HAS_MANY_MAP: Record<string, { table: string; fk: string; parentPk: string }> = {
  card_template_versions: { table: 'card_template_versions', fk: 'template_id', parentPk: 'id' },
  user_roles: { table: 'user_roles', fk: 'user_id', parentPk: 'id' },
  role_permissions: { table: 'role_permissions', fk: 'role_id', parentPk: 'id' },
  employee_photos: { table: 'employee_photos', fk: 'employee_id', parentPk: 'id' },
  print_job_events: { table: 'print_job_events', fk: 'print_job_id', parentPk: 'id' },
};

const NON_SYNC_TABLES = new Set([
  '_sync_outbox',
  '_sync_meta',
  'local_auth_users',
]);

// Optional callback registered by the sync engine to trigger a debounced push after local writes
let onLocalMutationCallback: (() => void) | null = null;
export function registerMutationListener(cb: () => void) {
  onLocalMutationCallback = cb;
}

function safeIdent(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error(`Invalid SQL identifier: ${name}`);
  }
  return `"${name}"`;
}

function getTableColumns(db: SqliteDatabase, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${safeIdent(table)})`).all();
  return new Set(rows.map((r) => String(r.name)));
}

function serializeValue(col: string, val: any): any {
  if (val === undefined) return null;
  if (val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (JSON_COLUMNS.has(col) || typeof val === 'object') {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  return val;
}

function deserializeRow(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined) {
      out[k] = null;
      continue;
    }
    if (BOOLEAN_COLUMNS.has(k)) {
      out[k] = v === 1 || v === true || v === 'true';
    } else if (JSON_COLUMNS.has(k) && typeof v === 'string') {
      try {
        out[k] = JSON.parse(v);
      } catch {
        out[k] = v;
      }
    } else {
      out[k] = v;
    }
  }
  return out;
}

function parseEmbeddedRelations(selectExpr: string): Array<{ alias: string; relation: string; cols: string }> {
  const relations: Array<{ alias: string; relation: string; cols: string }> = [];
  const regex = /(?:([a-zA-Z0-9_]+)\s*:\s*)?([a-zA-Z0-9_]+)(?:![a-zA-Z0-9_]+)?\s*\(([^()]*)\)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(selectExpr)) !== null) {
    const alias = m[1] || m[2];
    const relation = m[2];
    const cols = m[3].trim();
    relations.push({ alias, relation, cols });
  }
  return relations;
}

function hydrateRelations(
  db: SqliteDatabase,
  rows: Record<string, any>[],
  selectExpr: string
): Record<string, any>[] {
  if (!selectExpr || !selectExpr.includes('(') || rows.length === 0) return rows;
  const rels = parseEmbeddedRelations(selectExpr);
  if (rels.length === 0) return rows;

  return rows.map((row) => {
    const hydrated = { ...row };
    for (const rel of rels) {
      const belongs = BELONGS_TO_MAP[rel.relation];
      if (belongs && row[belongs.fk]) {
        const target = db
          .prepare(`SELECT * FROM ${safeIdent(belongs.table)} WHERE ${safeIdent(belongs.pk)} = ? LIMIT 1`)
          .get(row[belongs.fk]);
        hydrated[rel.alias] = target ? deserializeRow(target) : null;
        continue;
      }

      const hasMany = HAS_MANY_MAP[rel.relation];
      if (hasMany && row[hasMany.parentPk]) {
        const children = db
          .prepare(`SELECT * FROM ${safeIdent(hasMany.table)} WHERE ${safeIdent(hasMany.fk)} = ?`)
          .all(row[hasMany.parentPk]);
        hydrated[rel.alias] = children.map(deserializeRow);
      }
    }
    return hydrated;
  });
}

function enqueueOutbox(
  db: SqliteDatabase,
  table: string,
  recordId: string,
  operation: 'INSERT' | 'UPDATE' | 'UPSERT' | 'DELETE',
  payload: Record<string, any>
) {
  if (NON_SYNC_TABLES.has(table)) return;
  try {
    db.prepare(
      `INSERT INTO _sync_outbox (table_name, record_id, operation, payload, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(table, recordId, operation, JSON.stringify(payload), new Date().toISOString());
    if (onLocalMutationCallback) {
      onLocalMutationCallback();
    }
  } catch (err) {
    console.warn('[OfflineDB] Failed to enqueue sync outbox item:', err);
  }
}

interface FilterCond {
  sql: string;
  params: any[];
}

class SqliteQueryBuilder implements PromiseLike<{ data: any; error: any; count?: number | null }> {
  private db: SqliteDatabase;
  private table: string;
  private skipOutbox: boolean;

  private action: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private selectExpr = '*';
  private selectOptions: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean } = {};
  private payload: any = null;
  private upsertOptions: { onConflict?: string } = {};
  private filters: FilterCond[] = [];
  private orders: Array<{ col: string; ascending: boolean }> = [];
  private limitVal: number | null = null;
  private offsetVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';
  private returnAfterMutation = false;

  constructor(db: SqliteDatabase, table: string, skipOutbox = false) {
    this.db = db;
    this.table = table;
    this.skipOutbox = skipOutbox;
  }

  select(columns = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.action === 'select') {
      this.selectExpr = columns || '*';
      this.selectOptions = options || {};
    } else {
      this.returnAfterMutation = true;
      if (columns) this.selectExpr = columns;
    }
    return this;
  }

  insert(values: Record<string, any> | Record<string, any>[]) {
    this.action = 'insert';
    this.payload = Array.isArray(values) ? values : [values];
    return this;
  }

  upsert(values: Record<string, any> | Record<string, any>[], options?: { onConflict?: string }) {
    this.action = 'upsert';
    this.payload = Array.isArray(values) ? values : [values];
    this.upsertOptions = options || {};
    return this;
  }

  update(values: Record<string, any>) {
    this.action = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.action = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    this.filters.push({ sql: `${safeIdent(col)} = ?`, params: [serializeValue(col, val)] });
    return this;
  }

  neq(col: string, val: any) {
    this.filters.push({ sql: `${safeIdent(col)} != ?`, params: [serializeValue(col, val)] });
    return this;
  }

  gt(col: string, val: any) {
    this.filters.push({ sql: `${safeIdent(col)} > ?`, params: [serializeValue(col, val)] });
    return this;
  }

  gte(col: string, val: any) {
    this.filters.push({ sql: `${safeIdent(col)} >= ?`, params: [serializeValue(col, val)] });
    return this;
  }

  lt(col: string, val: any) {
    this.filters.push({ sql: `${safeIdent(col)} < ?`, params: [serializeValue(col, val)] });
    return this;
  }

  lte(col: string, val: any) {
    this.filters.push({ sql: `${safeIdent(col)} <= ?`, params: [serializeValue(col, val)] });
    return this;
  }

  like(col: string, pattern: string) {
    this.filters.push({ sql: `${safeIdent(col)} LIKE ?`, params: [pattern] });
    return this;
  }

  ilike(col: string, pattern: string) {
    this.filters.push({ sql: `LOWER(${safeIdent(col)}) LIKE LOWER(?)`, params: [pattern] });
    return this;
  }

  is(col: string, val: null | boolean) {
    if (val === null) {
      this.filters.push({ sql: `${safeIdent(col)} IS NULL`, params: [] });
    } else {
      this.filters.push({ sql: `${safeIdent(col)} = ?`, params: [val ? 1 : 0] });
    }
    return this;
  }

  in(col: string, vals: any[]) {
    if (!vals || vals.length === 0) {
      this.filters.push({ sql: '1 = 0', params: [] });
      return this;
    }
    const placeholders = vals.map(() => '?').join(', ');
    this.filters.push({
      sql: `${safeIdent(col)} IN (${placeholders})`,
      params: vals.map((v) => serializeValue(col, v)),
    });
    return this;
  }

  not(col: string, operator: string, val: any) {
    if (operator === 'is' && val === null) {
      this.filters.push({ sql: `${safeIdent(col)} IS NOT NULL`, params: [] });
    } else if (operator === 'eq') {
      this.filters.push({ sql: `${safeIdent(col)} != ?`, params: [serializeValue(col, val)] });
    } else if (operator === 'in' && Array.isArray(val)) {
      const placeholders = val.map(() => '?').join(', ');
      this.filters.push({
        sql: `${safeIdent(col)} NOT IN (${placeholders})`,
        params: val.map((v) => serializeValue(col, v)),
      });
    }
    return this;
  }

  or(expr: string) {
    // Parse PostgREST-style OR expressions: e.g. "employee_number.ilike.%abc%,first_name.ilike.%abc%"
    const parts = expr.split(',').map((s) => s.trim()).filter(Boolean);
    const orSql: string[] = [];
    const orParams: any[] = [];

    for (const part of parts) {
      const firstDot = part.indexOf('.');
      const secondDot = part.indexOf('.', firstDot + 1);
      if (firstDot === -1 || secondDot === -1) continue;

      const col = part.slice(0, firstDot);
      const op = part.slice(firstDot + 1, secondDot).toLowerCase();
      const rawVal = part.slice(secondDot + 1);

      if (op === 'ilike') {
        orSql.push(`LOWER(${safeIdent(col)}) LIKE LOWER(?)`);
        orParams.push(rawVal);
      } else if (op === 'like') {
        orSql.push(`${safeIdent(col)} LIKE ?`);
        orParams.push(rawVal);
      } else if (op === 'eq') {
        orSql.push(`${safeIdent(col)} = ?`);
        orParams.push(rawVal);
      } else if (op === 'neq') {
        orSql.push(`${safeIdent(col)} != ?`);
        orParams.push(rawVal);
      }
    }

    if (orSql.length > 0) {
      this.filters.push({ sql: `(${orSql.join(' OR ')})`, params: orParams });
    }
    return this;
  }

  order(col: string, options?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: options?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.limitVal = n;
    return this;
  }

  range(from: number, to: number) {
    this.offsetVal = from;
    this.limitVal = Math.max(0, to - from + 1);
    return this;
  }

  single() {
    this.singleMode = 'single';
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle';
    return this;
  }

  private buildWhere(): { clause: string; params: any[] } {
    if (this.filters.length === 0) return { clause: '', params: [] };
    return {
      clause: ' WHERE ' + this.filters.map((f) => f.sql).join(' AND '),
      params: this.filters.flatMap((f) => f.params),
    };
  }

  private execute(): { data: any; error: any; count?: number | null } {
    try {
      const tableSql = safeIdent(this.table);
      const validCols = getTableColumns(this.db, this.table);

      if (this.action === 'select') {
        const { clause, params } = this.buildWhere();

        let totalCount: number | null = null;
        if (this.selectOptions.count === 'exact' || this.selectOptions.head) {
          const countRow = this.db
            .prepare(`SELECT COUNT(*) as cnt FROM ${tableSql}${clause}`)
            .get(...params);
          totalCount = Number(countRow?.cnt ?? 0);
          if (this.selectOptions.head) {
            return { data: null, error: null, count: totalCount };
          }
        }

        let sql = `SELECT * FROM ${tableSql}${clause}`;
        if (this.orders.length > 0) {
          sql +=
            ' ORDER BY ' +
            this.orders
              .filter((o) => validCols.has(o.col))
              .map((o) => `${safeIdent(o.col)} ${o.ascending ? 'ASC' : 'DESC'}`)
              .join(', ');
        }
        if (this.limitVal !== null) {
          sql += ` LIMIT ${Math.max(0, Math.floor(this.limitVal))}`;
        }
        if (this.offsetVal !== null) {
          sql += ` OFFSET ${Math.max(0, Math.floor(this.offsetVal))}`;
        }

        const rawRows = this.db.prepare(sql).all(...params);
        const rows = hydrateRelations(this.db, rawRows.map(deserializeRow), this.selectExpr);

        if (this.singleMode === 'single') {
          if (rows.length === 0) {
            return { data: null, error: { code: 'PGRST116', message: 'Row not found' } };
          }
          return { data: rows[0], error: null, count: totalCount };
        }
        if (this.singleMode === 'maybeSingle') {
          return { data: rows[0] ?? null, error: null, count: totalCount };
        }

        return { data: rows, error: null, count: totalCount };
      }

      if (this.action === 'insert' || this.action === 'upsert') {
        const rowsToWrite: Record<string, any>[] = this.payload || [];
        const written: Record<string, any>[] = [];
        const now = new Date().toISOString();

        for (const item of rowsToWrite) {
          const cleanRow: Record<string, any> = {};
          if (validCols.has('id') && !item.id) {
            cleanRow.id = crypto.randomUUID();
          }
          for (const [k, v] of Object.entries(item)) {
            if (validCols.has(k) && v !== undefined) {
              cleanRow[k] = v;
            }
          }
          if (validCols.has('created_at') && !cleanRow.created_at) {
            cleanRow.created_at = now;
          }
          if (validCols.has('updated_at') && !cleanRow.updated_at) {
            cleanRow.updated_at = now;
          }

          const cols = Object.keys(cleanRow);
          const placeholders = cols.map(() => '?').join(', ');
          const values = cols.map((c) => serializeValue(c, cleanRow[c]));

          if (this.action === 'upsert') {
            const conflictCols = (this.upsertOptions.onConflict || 'id')
              .split(',')
              .map((c) => c.trim())
              .filter((c) => validCols.has(c));

            const updateCols = cols.filter((c) => !conflictCols.includes(c));
            if (conflictCols.length > 0 && updateCols.length > 0) {
              const conflictSql = conflictCols.map(safeIdent).join(', ');
              const setSql = updateCols
                .map((c) => `${safeIdent(c)} = excluded.${safeIdent(c)}`)
                .join(', ');
              this.db
                .prepare(
                  `INSERT INTO ${tableSql} (${cols.map(safeIdent).join(', ')})
                   VALUES (${placeholders})
                   ON CONFLICT (${conflictSql}) DO UPDATE SET ${setSql}`
                )
                .run(...values);
            } else {
              this.db
                .prepare(
                  `INSERT OR REPLACE INTO ${tableSql} (${cols.map(safeIdent).join(', ')})
                   VALUES (${placeholders})`
                )
                .run(...values);
            }
          } else {
            this.db
              .prepare(
                `INSERT INTO ${tableSql} (${cols.map(safeIdent).join(', ')})
                 VALUES (${placeholders})`
              )
              .run(...values);
          }

          written.push(cleanRow);

          if (!this.skipOutbox) {
            const recId = String(cleanRow.id || cleanRow.key || cleanRow.user_id || crypto.randomUUID());
            enqueueOutbox(
              this.db,
              this.table,
              recId,
              this.action === 'upsert' ? 'UPSERT' : 'INSERT',
              cleanRow
            );
          }
        }

        const resultRows = hydrateRelations(this.db, written, this.selectExpr);
        if (this.singleMode === 'single' || this.singleMode === 'maybeSingle') {
          return { data: resultRows[0] ?? null, error: null };
        }
        return { data: this.returnAfterMutation ? resultRows : resultRows, error: null };
      }

      if (this.action === 'update') {
        const { clause, params } = this.buildWhere();
        const patch: Record<string, any> = {};
        for (const [k, v] of Object.entries(this.payload || {})) {
          if (validCols.has(k) && v !== undefined) {
            patch[k] = v;
          }
        }
        if (validCols.has('updated_at') && !patch.updated_at) {
          patch.updated_at = new Date().toISOString();
        }

        const cols = Object.keys(patch);
        if (cols.length === 0) {
          return { data: [], error: null };
        }

        const setSql = cols.map((c) => `${safeIdent(c)} = ?`).join(', ');
        const setParams = cols.map((c) => serializeValue(c, patch[c]));

        this.db.prepare(`UPDATE ${tableSql} SET ${setSql}${clause}`).run(...setParams, ...params);

        const updatedRows = this.db
          .prepare(`SELECT * FROM ${tableSql}${clause}`)
          .all(...params)
          .map(deserializeRow);

        if (!this.skipOutbox) {
          for (const row of updatedRows) {
            const recId = String(row.id || row.key || crypto.randomUUID());
            enqueueOutbox(this.db, this.table, recId, 'UPSERT', row);
          }
        }

        const hydrated = hydrateRelations(this.db, updatedRows, this.selectExpr);
        if (this.singleMode === 'single' || this.singleMode === 'maybeSingle') {
          return { data: hydrated[0] ?? null, error: null };
        }
        return { data: hydrated, error: null };
      }

      if (this.action === 'delete') {
        const { clause, params } = this.buildWhere();
        const existingRows = this.db
          .prepare(`SELECT * FROM ${tableSql}${clause}`)
          .all(...params)
          .map(deserializeRow);

        this.db.prepare(`DELETE FROM ${tableSql}${clause}`).run(...params);

        if (!this.skipOutbox) {
          for (const row of existingRows) {
            if (row.id) {
              enqueueOutbox(this.db, this.table, String(row.id), 'DELETE', { id: row.id });
            }
          }
        }

        return { data: existingRows, error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return {
        data: null,
        error: {
          message: err?.message || 'SQLite query error',
          code: err?.code || 'SQLITE_ERROR',
        },
      };
    }
  }

  then<TResult1 = { data: any; error: any; count?: number | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: any; count?: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

/**
 * Local disk storage adapter mimicking `supabase.storage.from(bucket)` for offline mode.
 */
function createLocalStorageAdapter() {
  return {
    from(bucket: string) {
      return {
        async upload(storagePath: string, data: Buffer | Uint8Array | ArrayBuffer, _opts?: any) {
          try {
            const uploadsDir = getLocalUploadsDir();
            const safeRel = storagePath.replace(/^\/+/, '').replace(/\.\./g, '');
            const fullPath = path.join(uploadsDir, bucket, safeRel);
            fs.mkdirSync(path.dirname(fullPath), { recursive: true });
            const buf = Buffer.isBuffer(data)
              ? data
              : data instanceof ArrayBuffer
                ? Buffer.from(data)
                : Buffer.from(data);
            fs.writeFileSync(fullPath, buf);
            return { data: { path: safeRel }, error: null };
          } catch (err: any) {
            return { data: null, error: { message: err?.message || 'Local storage write failed' } };
          }
        },
        getPublicUrl(storagePath: string) {
          const safeRel = storagePath.replace(/^\/+/, '').replace(/\.\./g, '');
          return {
            data: {
              publicUrl: `/api/local-assets/${bucket}/${safeRel}`,
            },
          };
        },
      };
    },
  };
}

/**
 * Creates a Supabase-compatible client backed by local SQLite + local disk storage + local auth.admin.
 */
export function createSqliteSupabaseClient(options?: { skipOutbox?: boolean }): any {
  const db = getSqliteDb();
  const skipOutbox = options?.skipOutbox === true;

  const mapAuthUser = (row: Record<string, any>) => {
    let meta: any = {};
    if (typeof row.user_metadata === 'string') {
      try { meta = JSON.parse(row.user_metadata); } catch {}
    } else if (row.user_metadata && typeof row.user_metadata === 'object') {
      meta = row.user_metadata;
    }
    return {
      id: String(row.id),
      aud: 'authenticated',
      role: 'authenticated',
      email: String(row.email || ''),
      email_confirmed_at: row.created_at || new Date().toISOString(),
      user_metadata: { full_name: row.full_name || meta.full_name || '', ...meta },
      app_metadata: { provider: 'local-offline', role: row.role_name || 'HR Admin' },
      created_at: row.created_at || new Date().toISOString(),
      updated_at: row.updated_at || new Date().toISOString(),
      last_sign_in_at: row.updated_at || null,
    };
  };

  return {
    from(table: string) {
      return new SqliteQueryBuilder(db, table, skipOutbox);
    },
    storage: createLocalStorageAdapter(),
    auth: {
      admin: {
        async listUsers() {
          try {
            const rows = db.prepare('SELECT * FROM local_auth_users ORDER BY created_at DESC').all();
            return { data: { users: rows.map(mapAuthUser) }, error: null };
          } catch (err: any) {
            return { data: { users: [] }, error: { message: err?.message || 'Failed to list local users' } };
          }
        },
        async createUser(params: { email: string; password: string; user_metadata?: Record<string, any> }) {
          try {
            const cleanEmail = String(params.email || '').trim().toLowerCase();
            const existing = db.prepare('SELECT id FROM local_auth_users WHERE LOWER(email) = ? LIMIT 1').get(cleanEmail);
            if (existing) {
              return { data: { user: null }, error: { message: `User with email ${cleanEmail} already exists.` } };
            }
            const id = crypto.randomUUID();
            const now = new Date().toISOString();
            const fullName = String(params.user_metadata?.full_name || cleanEmail.split('@')[0]);
            const passHash = hashOfflinePassword(params.password);

            db.prepare(
              `INSERT INTO local_auth_users (id, email, full_name, password_hash, role_name, user_metadata, created_at, updated_at)
               VALUES (?, ?, ?, ?, 'HR Admin', ?, ?, ?)`
            ).run(id, cleanEmail, fullName, passHash, JSON.stringify(params.user_metadata || { full_name: fullName }), now, now);

            const created = db.prepare('SELECT * FROM local_auth_users WHERE id = ?').get(id);
            return { data: { user: created ? mapAuthUser(created) : null }, error: null };
          } catch (err: any) {
            return { data: { user: null }, error: { message: err?.message || 'Failed to create local user' } };
          }
        },
        async updateUserById(userId: string, attrs: { email?: string; password?: string; user_metadata?: Record<string, any> }) {
          try {
            const existing = db.prepare('SELECT * FROM local_auth_users WHERE id = ? LIMIT 1').get(userId);
            if (!existing) {
              return { data: { user: null }, error: { message: 'User not found in local SQLite.' } };
            }
            const now = new Date().toISOString();
            const nextEmail = attrs.email ? attrs.email.trim().toLowerCase() : String(existing.email);
            const nextName = attrs.user_metadata?.full_name ? String(attrs.user_metadata.full_name) : String(existing.full_name);
            const nextHash = attrs.password ? hashOfflinePassword(attrs.password) : String(existing.password_hash);
            const nextMeta = attrs.user_metadata
              ? JSON.stringify(attrs.user_metadata)
              : String(existing.user_metadata || '{}');

            db.prepare(
              `UPDATE local_auth_users SET email = ?, full_name = ?, password_hash = ?, user_metadata = ?, updated_at = ? WHERE id = ?`
            ).run(nextEmail, nextName, nextHash, nextMeta, now, userId);

            const updated = db.prepare('SELECT * FROM local_auth_users WHERE id = ?').get(userId);
            return { data: { user: updated ? mapAuthUser(updated) : null }, error: null };
          } catch (err: any) {
            return { data: { user: null }, error: { message: err?.message || 'Failed to update local user' } };
          }
        },
        async deleteUser(userId: string) {
          try {
            db.prepare('DELETE FROM local_auth_users WHERE id = ?').run(userId);
            return { data: {}, error: null };
          } catch (err: any) {
            return { data: null, error: { message: err?.message || 'Failed to delete local user' } };
          }
        },
      },
    },
    rpc(fnName: string, params?: Record<string, any>) {
      // Support generate_kiosk_pairing_code offline
      if (fnName === 'generate_kiosk_pairing_code' && params?.p_kiosk_id) {
        const code = crypto.randomBytes(3).toString('hex').toUpperCase();
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        db.prepare(
          `UPDATE kiosks SET pairing_code = ?, pairing_expires_at = ?, updated_at = ? WHERE id = ?`
        ).run(code, expiresAt, new Date().toISOString(), params.p_kiosk_id);
        return Promise.resolve({ data: code, error: null });
      }
      return Promise.resolve({ data: null, error: { message: `RPC ${fnName} not supported offline` } });
    },
  };
}
