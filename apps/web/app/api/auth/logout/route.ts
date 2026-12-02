import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { LOCAL_SESSION_COOKIE } from '@/lib/offline/sessionToken';

export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    await supabase.auth.signOut();
  } catch {
    // Ignore cloud signOut failure when offline
  }

  const response = NextResponse.json({
    success: true,
    message: 'Logged out successfully.',
  });

  // Supabase may use a chunked auth cookie, so expire every auth cookie variant + local offline session.
  const requestCookies = await cookies();
  requestCookies.getAll()
    .filter(({ name }) => name.startsWith('sb-') || name === 'hr_auth_token' || name === LOCAL_SESSION_COOKIE)
    .forEach(({ name }) => {
      response.cookies.set({
        name,
        value: '',
        path: '/',
        expires: new Date(0),
        maxAge: 0,
      });
    });

  return response;
}
