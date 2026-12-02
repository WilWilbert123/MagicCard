import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { User } from '@supabase/supabase-js';
import {
  LOCAL_SESSION_COOKIE,
  verifyLocalSessionToken,
  localSessionToSupabaseUser,
} from '@/lib/offline/sessionToken';

export interface UpdateSessionResult {
  response: NextResponse;
  user: User | null;
}

/**
 * Refreshes the Supabase auth session cookie and returns the validated user.
 * In Hybrid Offline / Desktop Mode, verifies the signed HMAC local session cookie
 * first so the app works seamlessly with zero internet connection.
 */
export async function updateSession(request: NextRequest): Promise<UpdateSessionResult> {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // 1. Check signed local offline session cookie (Edge-safe HMAC-SHA256)
  const localToken = request.cookies.get(LOCAL_SESSION_COOKIE)?.value;
  if (localToken) {
    const verifiedLocal = await verifyLocalSessionToken(localToken);
    if (verifiedLocal) {
      return {
        response,
        user: localSessionToSupabaseUser(verifiedLocal) as User,
      };
    }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mock-enterprise.supabase.co';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'mock-anon-key';
  const hasRealCloud =
    Boolean(url) &&
    !url.includes('mock-enterprise.supabase.co') &&
    Boolean(anonKey) &&
    !anonKey.includes('mock-');

  // If in offline mode OR no .env.local Supabase config exists, skip cloud round-trip
  if (process.env.MAGICCARD_OFFLINE_MODE === 'true' || !hasRealCloud) {
    return { response, user: null };
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options?: Record<string, unknown> }>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options as Parameters<typeof response.cookies.set>[2])
        );
      },
    },
  });

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return { response, user };
  } catch {
    return { response, user: null };
  }
}
