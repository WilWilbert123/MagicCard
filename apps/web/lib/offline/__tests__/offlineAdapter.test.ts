import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getSqliteDb } from '../sqliteDb';
import { createSqliteSupabaseClient } from '../sqliteSupabaseAdapter';
import { authenticateOfflineUser } from '../offlineAuth';
import { verifyLocalSessionToken } from '../sessionToken';

const tmpDir = path.join(os.tmpdir(), `magiccard-offline-test-${Date.now()}`);

describe('Hybrid Offline SQLite Engine', () => {
  beforeAll(() => {
    process.env.MAGICCARD_OFFLINE_MODE = 'true';
    process.env.MAGICCARD_DATA_DIR = tmpDir;
  });

  afterAll(() => {
    try {
      const db = getSqliteDb();
      db.close();
      delete (globalThis as any).__magiccardSqliteDb;
    } catch {}
    if (fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('authenticates default offline admin and verifies HMAC session token', async () => {
    const auth = await authenticateOfflineUser('admin@magiccard.local', 'Admin@123456');
    expect(auth).not.toBeNull();
    const verified = await verifyLocalSessionToken(auth!.token);
    expect(verified).not.toBeNull();
    expect(verified!.email).toBe('admin@magiccard.local');
  });

  it('supports Supabase-compatible CRUD, embedded relation joins, and queues sync outbox', async () => {
    const client = createSqliteSupabaseClient();
    const { data: branches } = await client.from('branches').select('*').limit(1);
    expect(branches.length).toBeGreaterThan(0);

    const branchId = branches[0].id;
    const companyId = branches[0].company_id;

    const { data: inserted, error } = await client
      .from('employees')
      .insert({
        company_id: companyId,
        branch_id: branchId,
        employee_number: 'OFFLINE-001',
        first_name: 'Juan',
        last_name: 'Dela Cruz',
        email: 'juan@offline.local',
      })
      .select()
      .single();

    expect(error).toBeNull();
    expect(inserted.id).toBeTruthy();

    const { data: found } = await client
      .from('employees')
      .select('*, branches(id, name)')
      .or('employee_number.ilike.%offline-001%,first_name.ilike.%juan%')
      .limit(5);

    expect(found).toHaveLength(1);
    expect(found[0].branches?.name).toBe('Main Branch (Standalone)');

    const db = getSqliteDb();
    const outbox = db
      .prepare("SELECT COUNT(*) as cnt FROM _sync_outbox WHERE table_name = 'employees'")
      .get();
    expect(Number(outbox?.cnt)).toBeGreaterThanOrEqual(1);
  });
});
