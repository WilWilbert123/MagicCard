import { getSqliteDb, hashOfflinePassword, verifyOfflinePassword } from './sqliteDb';
import { signLocalSessionToken, LocalSessionPayload, localSessionToSupabaseUser } from './sessionToken';

/**
 * Caches a successfully authenticated cloud user into local SQLite so they can
 * continue logging in seamlessly when the workstation is offline.
 */
export function cacheOfflineUserCredentials(params: {
  id: string;
  email: string;
  password: string;
  fullName: string;
  roleName?: string;
  branchId?: string | null;
  companyId?: string | null;
}) {
  try {
    const db = getSqliteDb();
    const now = new Date().toISOString();
    const passHash = hashOfflinePassword(params.password);
    const cleanEmail = params.email.trim().toLowerCase();

    db.prepare(
      `INSERT INTO local_auth_users (id, email, full_name, password_hash, role_name, branch_id, company_id, user_metadata, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (email) DO UPDATE SET
         id = excluded.id,
         full_name = excluded.full_name,
         password_hash = excluded.password_hash,
         role_name = excluded.role_name,
         branch_id = COALESCE(excluded.branch_id, local_auth_users.branch_id),
         company_id = COALESCE(excluded.company_id, local_auth_users.company_id),
         updated_at = excluded.updated_at`
    ).run(
      params.id,
      cleanEmail,
      params.fullName || cleanEmail.split('@')[0],
      passHash,
      params.roleName || 'Super Admin',
      params.branchId || null,
      params.companyId || null,
      JSON.stringify({ full_name: params.fullName || cleanEmail.split('@')[0] }),
      now,
      now
    );
  } catch (err) {
    console.warn('[OfflineAuth] Failed to cache user credentials:', err);
  }
}

/**
 * Authenticates a user against local SQLite `local_auth_users` when offline.
 */
export async function authenticateOfflineUser(email: string, password: string): Promise<{
  user: any;
  token: string;
  payload: Omit<LocalSessionPayload, 'exp'>;
} | null> {
  const db = getSqliteDb();
  const cleanEmail = email.trim().toLowerCase();
  const row = db
    .prepare('SELECT * FROM local_auth_users WHERE LOWER(email) = ? LIMIT 1')
    .get(cleanEmail);

  if (!row || !row.password_hash) return null;
  if (!verifyOfflinePassword(password, String(row.password_hash))) return null;

  const payload: Omit<LocalSessionPayload, 'exp'> = {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name || cleanEmail.split('@')[0]),
    roleName: String(row.role_name || 'Super Admin'),
  };

  const token = await signLocalSessionToken(payload);
  const user = localSessionToSupabaseUser({ ...payload, exp: Math.floor(Date.now() / 1000) + 86400 });

  return { user, token, payload };
}
