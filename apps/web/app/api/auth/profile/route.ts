import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAdminSupabaseClient, createServerSupabaseClient } from '@/lib/supabase/server';
import { requireAuth } from '@/lib/auth/require-auth';
import { recordAuditLog } from '@/lib/audit/logger';
import { isOfflineMode } from '@/lib/offline/config';
import { authenticateOfflineUser } from '@/lib/offline/offlineAuth';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET() {
  const auth = await requireAuth();
  if (!auth.authenticated) return auth.response;
  const user = auth.user;

  const admin = createAdminSupabaseClient();
  const { data: profile } = await admin
    .from('profiles')
    .select('full_name, email')
    .eq('id', user.id)
    .maybeSingle();

  // Fetch assigned user role from user_roles table
  const { data: userRole } = await admin
    .from('user_roles')
    .select('role_id, roles(id, name, description)')
    .eq('user_id', user.id)
    .maybeSingle();

  const roleName = (userRole?.roles as any)?.name || 'HR Admin';
  const roleId = userRole?.role_id || (userRole?.roles as any)?.id || null;
  const isSuperAdmin = roleName === 'Super Admin';

  // Fetch user permissions from user_permissions table
  const { data: userPerms } = await admin
    .from('user_permissions')
    .select('permission_id, permissions(id, code, module, description)')
    .eq('user_id', user.id);

  const permissions = (userPerms || []).map((up: any) => ({
    id: up.permission_id,
    code: up.permissions?.code || '',
    module: up.permissions?.module || '',
  }));

  return NextResponse.json({
    data: {
      id: user.id,
      email: user.email || profile?.email || '',
      displayName: profile?.full_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'Admin HR',
      roleId,
      roleName,
      isSuperAdmin,
      permissions,
    },
  });
}

export async function PATCH(request: Request) {
  const auth = await requireAuth();
  if (!auth.authenticated || !auth.user.email) return jsonError('Authentication required.', 401);
  const user = auth.user;
  const userEmail = auth.user.email;

  const body = await request.json();
  const displayName = String(body.displayName || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const currentPassword = String(body.currentPassword || '');
  const newPassword = String(body.newPassword || '');

  if (displayName.length < 2 || displayName.length > 100) {
    return jsonError('Display name must be between 2 and 100 characters.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonError('Enter a valid email address.');
  }
  if (newPassword && newPassword.length < 12) {
    return jsonError('New password must be at least 12 characters.');
  }
  if (newPassword && !currentPassword) {
    return jsonError('Current password is required to change the password.');
  }

  const changes: { email?: string; password?: string; data?: { full_name: string } } = {
    data: { full_name: displayName },
  };
  const emailChanged = email !== userEmail.toLowerCase();
  if (emailChanged) changes.email = email;
  if (newPassword) changes.password = newPassword;

  const admin = createAdminSupabaseClient();
  let updatedEmail = email || userEmail;

  if (isOfflineMode()) {
    if (newPassword) {
      const ok = await authenticateOfflineUser(userEmail, currentPassword);
      if (!ok) return jsonError('Current password is incorrect.', 403);
    }
    const { error: localUpdErr } = await admin.auth.admin.updateUserById(user.id, {
      email,
      ...(newPassword ? { password: newPassword } : {}),
      user_metadata: { full_name: displayName },
    });
    if (localUpdErr) return jsonError(localUpdErr.message || 'Unable to update offline account.', 400);
  } else {
    const supabase = await createServerSupabaseClient();
    if (newPassword) {
      const verifyClient = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL || '',
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
      );
      const { error: verifyError } = await verifyClient.auth.signInWithPassword({
        email: userEmail,
        password: currentPassword,
      });
      if (verifyError) return jsonError('Current password is incorrect.', 403);
    }

    const { data: updated, error: updateError } = await supabase.auth.updateUser(changes);
    if (updateError || !updated.user) {
      return jsonError(updateError?.message || 'Unable to update account.', 400);
    }
    updatedEmail = updated.user.email || userEmail;
  }

  const { error: profileError } = await admin.from('profiles').upsert({
    id: user.id,
    email: updatedEmail,
    full_name: displayName,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' });
  if (profileError) return jsonError('Account changed, but the profile could not be synchronized.', 500);

  const desc = newPassword
    ? `Updated HR Admin account display name to "${displayName}" and updated security password.`
    : `Updated HR Admin account display name to "${displayName}".`;

  await recordAuditLog({
    actorId: user.id,
    actorEmail: user.email,
    actorName: displayName,
    action: newPassword ? 'PASSWORD_CHANGED' : 'PROFILE_UPDATED',
    entityType: 'User',
    entityId: user.id,
    entityName: `${displayName} (${user.email})`,
    details: desc,
  });

  return NextResponse.json({
    data: {
      email: updatedEmail,
      displayName,
    },
    emailConfirmationRequired: !isOfflineMode() && emailChanged && updatedEmail === user.email,
  });
}
