import { getSqliteDb } from './sqliteDb';
import { createSqliteSupabaseClient, registerMutationListener } from './sqliteSupabaseAdapter';
import { isOfflineMode, hasCloudSupabaseConfig } from './config';
import { createCloudAdminSupabaseClient } from '@/lib/supabase/server';

export const SYNC_TABLES = [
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
] as const;

const COMPOSITE_PK_TABLES: Record<string, string> = {
  role_permissions: 'role_id,permission_id',
  user_roles: 'user_id,role_id',
};

export interface SyncStatus {
  enabled: boolean;
  online: boolean;
  syncing: boolean;
  realtimeConnected: boolean;
  pendingOutboxCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

class OfflineSyncEngine {
  private started = false;
  private online = false;
  private syncing = false;
  private realtimeConnected = false;
  private lastSyncedAt: string | null = null;
  private lastError: string | null = null;
  private intervalHandle: ReturnType<typeof setInterval> | null = null;
  private pushDebounceHandle: ReturnType<typeof setTimeout> | null = null;
  private realtimeChannel: any = null;

  start() {
    if (this.started || !isOfflineMode()) return;
    this.started = true;

    // Load last synced timestamp from SQLite
    try {
      const db = getSqliteDb();
      const row = db.prepare("SELECT value FROM _sync_meta WHERE key = 'last_synced_at'").get();
      if (row?.value) this.lastSyncedAt = String(row.value);
    } catch {}

    // Whenever local SQLite gets a write, push to cloud immediately (debounced 800ms)
    registerMutationListener(() => {
      if (this.pushDebounceHandle) clearTimeout(this.pushDebounceHandle);
      this.pushDebounceHandle = setTimeout(() => {
        this.pushOutbox().catch(() => {});
      }, 800);
    });

    if (hasCloudSupabaseConfig()) {
      // Initial sync on boot
      this.syncNow().catch(() => {});
      this.startRealtime();

      // Periodic 30s health + delta sync for seamless offline/online recovery
      this.intervalHandle = setInterval(() => {
        this.syncNow().catch(() => {});
      }, 30_000);
    }
  }

  private startRealtime() {
    if (this.realtimeChannel || !hasCloudSupabaseConfig()) return;
    try {
      const cloud = createCloudAdminSupabaseClient();
      const localDb = createSqliteSupabaseClient({ skipOutbox: true });

      const channel = cloud
        .channel('magiccard-offline-realtime-sync')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public' },
          async (payload: any) => {
            try {
              const table = payload.table as string;
              if (!SYNC_TABLES.includes(table as any)) return;

              if (payload.eventType === 'DELETE' && payload.old?.id) {
                await localDb.from(table).delete().eq('id', payload.old.id);
              } else if (payload.new) {
                const onConflict = COMPOSITE_PK_TABLES[table] || 'id';
                await localDb.from(table).upsert(payload.new, { onConflict });
              }
              this.online = true;
              this.markSyncedNow();
            } catch (err) {
              console.warn('[SyncEngine] Realtime apply error:', err);
            }
          }
        )
        .subscribe((status: string) => {
          this.realtimeConnected = status === 'SUBSCRIBED';
          if (status === 'SUBSCRIBED') {
            this.online = true;
          }
        });

      this.realtimeChannel = channel;
    } catch (err: any) {
      this.realtimeConnected = false;
      this.lastError = err?.message || 'Realtime subscription unavailable';
    }
  }

  private markSyncedNow() {
    const now = new Date().toISOString();
    this.lastSyncedAt = now;
    try {
      const db = getSqliteDb();
      db.prepare(
        `INSERT INTO _sync_meta (key, value, updated_at) VALUES ('last_synced_at', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      ).run(now, now);
    } catch {}
  }

  async pushOutbox(): Promise<{ pushed: number; failed: number }> {
    if (!isOfflineMode() || !hasCloudSupabaseConfig()) return { pushed: 0, failed: 0 };

    const db = getSqliteDb();
    const pending = db
      .prepare('SELECT * FROM _sync_outbox ORDER BY id ASC LIMIT 100')
      .all();

    if (pending.length === 0) return { pushed: 0, failed: 0 };

    const cloud = createCloudAdminSupabaseClient();
    let pushed = 0;
    let failed = 0;

    for (const item of pending) {
      try {
        const table = String(item.table_name);
        const op = String(item.operation);
        const payload = JSON.parse(String(item.payload || '{}'));

        if (op === 'DELETE') {
          const { error } = await cloud.from(table).delete().eq('id', item.record_id);
          if (error) throw error;
        } else {
          const onConflict = COMPOSITE_PK_TABLES[table] || 'id';
          const { error } = await cloud.from(table).upsert(payload, { onConflict });
          if (error) throw error;
        }

        db.prepare('DELETE FROM _sync_outbox WHERE id = ?').run(item.id);
        pushed++;
        this.online = true;
      } catch (err: any) {
        failed++;
        const msg = err?.message || 'Network unreachable';
        this.lastError = msg;
        if (msg.toLowerCase().includes('fetch failed') || msg.toLowerCase().includes('enotfound')) {
          this.online = false;
          break; // Stop trying further rows while offline
        }
        db.prepare('UPDATE _sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?').run(
          msg,
          item.id
        );
      }
    }

    return { pushed, failed };
  }

  async pullFromCloud(): Promise<{ pulled: number }> {
    if (!isOfflineMode() || !hasCloudSupabaseConfig()) return { pulled: 0 };

    const cloud = createCloudAdminSupabaseClient();
    const localDb = createSqliteSupabaseClient({ skipOutbox: true });
    let pulled = 0;

    for (const table of SYNC_TABLES) {
      try {
        const { data, error } = await cloud.from(table).select('*').limit(1000);
        if (error) {
          if (String(error.message || '').toLowerCase().includes('fetch failed')) {
            this.online = false;
            throw error;
          }
          continue;
        }

        if (data && data.length > 0) {
          const onConflict = COMPOSITE_PK_TABLES[table] || 'id';
          await localDb.from(table).upsert(data, { onConflict });
          pulled += data.length;
        }
        this.online = true;
      } catch (err: any) {
        this.online = false;
        this.lastError = err?.message || 'Offline';
        break;
      }
    }

    return { pulled };
  }

  async syncNow(): Promise<SyncStatus> {
    if (!isOfflineMode() || !hasCloudSupabaseConfig()) {
      return this.getStatus();
    }
    if (this.syncing) return this.getStatus();

    this.syncing = true;
    try {
      await this.pushOutbox();
      await this.pullFromCloud();
      if (this.online) {
        this.lastError = null;
        this.markSyncedNow();
        if (!this.realtimeConnected) {
          this.startRealtime();
        }
      }
    } catch (err: any) {
      this.online = false;
      this.lastError = err?.message || 'Offline';
    } finally {
      this.syncing = false;
    }

    return this.getStatus();
  }

  getStatus(): SyncStatus {
    let pendingOutboxCount = 0;
    if (isOfflineMode()) {
      try {
        const db = getSqliteDb();
        const row = db.prepare('SELECT COUNT(*) as cnt FROM _sync_outbox').get();
        pendingOutboxCount = Number(row?.cnt ?? 0);
      } catch {}
    }

    return {
      enabled: isOfflineMode(),
      online: this.online,
      syncing: this.syncing,
      realtimeConnected: this.realtimeConnected,
      pendingOutboxCount,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
    };
  }
}

const globalForSync = globalThis as unknown as {
  __magiccardSyncEngine?: OfflineSyncEngine;
};

export function getSyncEngine(): OfflineSyncEngine {
  if (!globalForSync.__magiccardSyncEngine) {
    globalForSync.__magiccardSyncEngine = new OfflineSyncEngine();
  }
  if (isOfflineMode()) {
    globalForSync.__magiccardSyncEngine.start();
  }
  return globalForSync.__magiccardSyncEngine;
}
