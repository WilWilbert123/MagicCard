import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { cookies } from 'next/headers';
import type { User } from '@supabase/supabase-js';
import {
  LOCAL_SESSION_COOKIE,
  verifyLocalSessionToken,
  localSessionToSupabaseUser,
} from '@/lib/offline/sessionToken';

export type AuthResult =
  | { authenticated: true; user: User }
  | { authenticated: false; response: NextResponse };

// Short 30-second in-memory cache for verified users to prevent parallel API calls
// (e.g. page loads making 5 simultaneous requests) from hitting Supabase Auth repeatedly.
const verifiedUserCache = new Map<string, { user: User; expires: number }>();

/**
 * Server-side API route auth guard.
 *
 * Supports both Hybrid Offline HMAC local sessions and Cloud Supabase Auth sessions.
 */
export async function requireAuth(): Promise<AuthResult> {
  try {
    const cookieStore = await cookies();
    const allCookies = cookieStore.getAll();

    // 1. Check signed local offline session cookie first (works 100% offline)
    const localToken = cookieStore.get(LOCAL_SESSION_COOKIE)?.value;
    if (localToken) {
      const verifiedLocal = await verifyLocalSessionToken(localToken);
      if (verifiedLocal) {
        return {
          authenticated: true,
          user: localSessionToSupabaseUser(verifiedLocal) as User,
        };
      }
    }

    const supaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
    const hasRealCloud =
      Boolean(supaUrl) &&
      !supaUrl.includes('mock-enterprise.supabase.co') &&
      Boolean(supaKey) &&
      !supaKey.includes('mock-');

    if (process.env.MAGICCARD_OFFLINE_MODE === 'true' || !hasRealCloud) {
      return {
        authenticated: false,
        response: NextResponse.json(
          {
            error: 'UNAUTHORIZED',
            message: 'A valid offline session is required to access this resource.',
          },
          { status: 401 }
        ),
      };
    }

    const tokenCookie = allCookies.find((c) => c.name.includes('-auth-token'))?.value || '';

    const now = Date.now();
    if (tokenCookie && verifiedUserCache.has(tokenCookie)) {
      const cached = verifiedUserCache.get(tokenCookie)!;
      if (now < cached.expires) {
        return { authenticated: true, user: cached.user };
      }
      verifiedUserCache.delete(tokenCookie);
    }

    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return {
        authenticated: false,
        response: NextResponse.json(
          {
            error: 'UNAUTHORIZED',
            message: 'A valid session is required to access this resource.',
          },
          { status: 401 }
        ),
      };
    }

    if (tokenCookie) {
      verifiedUserCache.set(tokenCookie, { user, expires: now + 30 * 1000 });
    }

    return { authenticated: true, user };
  } catch {
    return {
      authenticated: false,
      response: NextResponse.json(
        { error: 'AUTH_ERROR', message: 'Authentication check failed.' },
        { status: 401 }
      ),
    };
  }
}
