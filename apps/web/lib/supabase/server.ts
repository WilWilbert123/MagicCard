import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { isOfflineMode } from '@/lib/offline/config';
import { createSqliteSupabaseClient } from '@/lib/offline/sqliteSupabaseAdapter';

export async function createServerSupabaseClient() {
  const cookieStore = await cookies();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mock-enterprise.supabase.co';
  const serverKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'mock-anon-key';

  return createServerClient(url, serverKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options?: any }>) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Handled if called from Server Component
        }
      },
    },
  });
}

/**
 * Always returns the real Cloud Supabase Admin client (used by the Sync Engine).
 */
export function createCloudAdminSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || 'https://mock-enterprise.supabase.co';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'mock-service-role-key';

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Primary Admin DB Client:
 * - In Hybrid Offline Desktop Mode (MAGICCARD_OFFLINE_MODE=true): reads & writes local SQLite (instant, works offline, queues outbox for cloud sync).
 * - In Cloud / Vercel Mode: talks directly to Supabase PostgreSQL.
 */
export function createAdminSupabaseClient(): ReturnType<typeof createCloudAdminSupabaseClient> {
  if (isOfflineMode()) {
    return createSqliteSupabaseClient() as ReturnType<typeof createCloudAdminSupabaseClient>;
  }
  return createCloudAdminSupabaseClient();
}
