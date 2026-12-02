import { NextResponse } from 'next/server';
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server';
import { recordAuditLog } from '@/lib/audit/logger';
import { isOfflineMode, hasCloudSupabaseConfig } from '@/lib/offline/config';
import { authenticateOfflineUser, cacheOfflineUserCredentials } from '@/lib/offline/offlineAuth';
import { LOCAL_SESSION_COOKIE, signLocalSessionToken } from '@/lib/offline/sessionToken';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) {
      return NextResponse.json(
        { error: 'INVALID_CREDENTIALS', message: 'Invalid corporate email or password.' },
        { status: 401 }
      );
    }

    let authedUser: any = null;
    let localSessionToken: string | null = null;
    let usedOfflineFallback = false;

    if (isOfflineMode()) {
      // Hybrid Desktop Mode: try cloud Supabase Auth if reachable, else authenticate against local SQLite
      let cloudSucceeded = false;
      if (hasCloudSupabaseConfig()) {
        try {
          const supabase = await createServerSupabaseClient();
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          if (!error && data.user) {
            authedUser = data.user;
            cloudSucceeded = true;
            const fullName = data.user.user_metadata?.full_name || email.split('@')[0];
            cacheOfflineUserCredentials({
              id: data.user.id,
              email,
              password,
              fullName,
              roleName: 'Super Admin',
            });
            localSessionToken = await signLocalSessionToken({
              id: data.user.id,
              email,
              fullName,
              roleName: 'Super Admin',
            });
          }
        } catch (netErr) {
          console.warn('[OfflineLogin] Cloud auth unreachable, falling back to local SQLite:', netErr);
        }
      }

      if (!cloudSucceeded) {
        const offlineResult = await authenticateOfflineUser(email, password);
        if (offlineResult) {
          authedUser = offlineResult.user;
          localSessionToken = offlineResult.token;
          usedOfflineFallback = true;
        }
      }
    } else {
      const supabase = await createServerSupabaseClient();
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (!error && data.user) {
        authedUser = data.user;
      }
    }

    if (!authedUser) {
      // Record failed login audit log
      await recordAuditLog({
        actorType: 'USER',
        actorName: email,
        actorEmail: email,
        action: 'FAILED_LOGIN',
        entityType: 'Authentication',
        entityId: 'SYS-EVENT',
        entityName: email,
        details: `Failed authentication attempt for corporate email "${email}".`,
        ipAddress: request.headers.get('x-forwarded-for') || '127.0.0.1',
      });

      return NextResponse.json(
        { error: 'INVALID_CREDENTIALS', message: 'Invalid corporate email or password.' },
        { status: 401 }
      );
    }

    const data = { user: authedUser };

    // Auto-provision profile & roles via admin client if missing
    let userFullName = data.user.user_metadata?.full_name || email.split('@')[0];
    let userBranchId: string | null = null;
    let userBranchName: string | null = null;

    try {
      const admin = createAdminSupabaseClient();
      const { data: profile } = await admin
        .from('profiles')
        .select('id, full_name, branch_id, branches(id, name), company_id')
        .eq('id', data.user.id)
        .maybeSingle();

      if (!profile) {
        const { data: comp } = await admin.from('companies').select('id').limit(1).maybeSingle();
        const { data: br } = await admin.from('branches').select('id, name').limit(1).maybeSingle();

        await admin.from('profiles').upsert({
          id: data.user.id,
          company_id: comp?.id,
          branch_id: br?.id,
          email: data.user.email,
          full_name: userFullName,
          is_active: true,
        }, { onConflict: 'id' });

        if (br) {
          userBranchId = br.id;
          userBranchName = br.name;
        }
      } else {
        if (profile.full_name) userFullName = profile.full_name;
        if (profile.branch_id) userBranchId = profile.branch_id;
        if ((profile as any).branches?.name) userBranchName = (profile as any).branches.name;
      }

      // Ensure user has Super Admin role
      const { data: role } = await admin.from('roles').select('id').eq('name', 'Super Admin').maybeSingle();
      if (role) {
        await admin.from('user_roles').upsert({
          user_id: data.user.id,
          role_id: role.id,
        }, { onConflict: 'user_id,role_id' });
      }
    } catch (profileErr) {
      console.warn('Profile sync notice during login:', profileErr);
    }

    // Record successful login audit log
    await recordAuditLog({
      actorId: data.user.id,
      actorType: 'USER',
      actorName: `${userFullName} (${data.user.email})`,
      actorEmail: data.user.email,
      action: 'USER_LOGIN',
      entityType: 'Authentication',
      entityId: data.user.id,
      entityName: userFullName,
      details: `User "${userFullName}" (${data.user.email}) successfully logged into HR Portal${usedOfflineFallback ? ' (Offline Mode)' : ''}.`,
      branchId: userBranchId,
      metadata: {
        branchName: userBranchName || 'SM Sorsogon City',
        offlineMode: usedOfflineFallback,
      },
      ipAddress: request.headers.get('x-forwarded-for') || '127.0.0.1',
    });

    const response = NextResponse.json({
      success: true,
      message: usedOfflineFallback ? 'Authenticated in Offline Mode.' : 'Authentication successful.',
      user: data.user,
      offlineMode: usedOfflineFallback,
    });

    if (localSessionToken) {
      response.cookies.set({
        name: LOCAL_SESSION_COOKIE,
        value: localSessionToken,
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 7,
      });
    }

    return response;
  } catch (err: any) {
    return NextResponse.json(
      { error: 'AUTH_ERROR', message: err.message || 'Authentication failed.' },
      { status: 500 }
    );
  }
}
