import { NextResponse } from 'next/server';
import { createAdminSupabaseClient, createServerSupabaseClient } from '@/lib/supabase/server';
import { requireAuth } from '@/lib/auth/require-auth';
import { recordAuditLog } from '@/lib/audit/logger';
import { isOfflineMode } from '@/lib/offline/config';

const DEFAULT_SETTINGS = {
  allowSelfServiceReprint: true,
  restrictCrossBranchPrinting: false,
  kioskInactivityTimeoutSeconds: 45,
  defaultBleedMm: 1.5,
  defaultSafeMarginMm: 3.0,
  qrCodeMode: 'OFFLINE_CARD' as 'OFFLINE_CARD' | 'OFFLINE_VCARD' | 'WEB_URL',
  verificationBaseUrl: 'OFFLINE_CARD',
  customVerificationUrl: process.env.NEXT_PUBLIC_APP_URL || '',
  defaultPreviewPhotoUrl: '',
  defaultCompanyLogoUrl: '',
  defaultPreviewName: 'Wilbert Gamis',
  defaultPreviewEmployeeNumber: 'EMP-000111',
  defaultPreviewDepartment: 'MISD',
  defaultPreviewPosition: 'Software Engineer',
};

let settingsCache: { data: any; timestamp: number } | null = null;
const CACHE_TTL_MS = 60 * 1000;

function cleanVerificationUrl(rawUrl: any): string {
  if (!rawUrl) return '';
  let str = String(rawUrl).trim();
  try {
    while (typeof str === 'string' && ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith('\\"') && str.endsWith('\\"')))) {
      const parsed = JSON.parse(str);
      if (typeof parsed === 'string') str = parsed;
      else break;
    }
  } catch {}
  return str.replace(/^"|"$/g, '').replace(/\\/g, '').trim().replace(/\/+$/, '');
}

export async function GET() {
  try {
    const now = Date.now();
    if (settingsCache && (now - settingsCache.timestamp < CACHE_TTL_MS)) {
      return NextResponse.json({ data: settingsCache.data });
    }

    const admin = createAdminSupabaseClient();
    const [{ data: company }, { data: sysSettings }] = await Promise.all([
      admin.from('companies').select('id, settings').limit(1).maybeSingle(),
      admin.from('system_settings').select('key, value'),
    ]);

    const sysMap = new Map((sysSettings || []).map((s: any) => [s.key, s.value]));
    const rawSysUrl = sysMap.get('verification_base_url');
    const rawSysQrMode = sysMap.get('qr_code_mode');

    const settings = company?.settings || {};
    const rawUrl = rawSysUrl ?? settings.customVerificationUrl ?? settings.verificationBaseUrl ?? settings.verification_base_url;
    const cleanedUrl = cleanVerificationUrl(rawUrl);

    const parsedSysMode = cleanVerificationUrl(rawSysQrMode);
    const savedMode = parsedSysMode || settings.qrCodeMode || settings.qr_code_mode;
    const qrCodeMode: 'OFFLINE_CARD' | 'OFFLINE_VCARD' | 'WEB_URL' =
      savedMode === 'OFFLINE_CARD' || savedMode === 'OFFLINE_VCARD' || savedMode === 'WEB_URL'
        ? savedMode
        : isOfflineMode()
          ? 'OFFLINE_CARD'
          : 'WEB_URL';

    const rawCustomUrl =
      cleanedUrl && cleanedUrl !== 'OFFLINE_CARD' && cleanedUrl !== 'OFFLINE_VCARD'
        ? cleanedUrl
        : cleanVerificationUrl(settings.customVerificationUrl || '');
    const customVerificationUrl =
      rawCustomUrl && !rawCustomUrl.toLowerCase().includes('vercel.app')
        ? rawCustomUrl
        : 'https://sample.com';

    const effectiveVerificationBaseUrl =
      qrCodeMode === 'OFFLINE_CARD'
        ? 'OFFLINE_CARD'
        : qrCodeMode === 'OFFLINE_VCARD'
          ? 'OFFLINE_VCARD'
          : customVerificationUrl || 'OFFLINE_CARD';

    const merged = {
      allowSelfServiceReprint: settings.allowSelfServiceReprint ?? settings.allow_self_service_reprint ?? DEFAULT_SETTINGS.allowSelfServiceReprint,
      restrictCrossBranchPrinting: settings.restrictCrossBranchPrinting ?? settings.restrict_cross_branch_printing ?? DEFAULT_SETTINGS.restrictCrossBranchPrinting,
      kioskInactivityTimeoutSeconds: settings.kioskInactivityTimeoutSeconds ?? settings.kiosk_inactivity_timeout_seconds ?? DEFAULT_SETTINGS.kioskInactivityTimeoutSeconds,
      defaultBleedMm: settings.defaultBleedMm ?? settings.default_bleed_mm ?? DEFAULT_SETTINGS.defaultBleedMm,
      defaultSafeMarginMm: settings.defaultSafeMarginMm ?? settings.default_safe_margin_mm ?? DEFAULT_SETTINGS.defaultSafeMarginMm,
      qrCodeMode,
      customVerificationUrl,
      verificationBaseUrl: effectiveVerificationBaseUrl,
      defaultPreviewPhotoUrl: settings.defaultPreviewPhotoUrl ?? settings.default_preview_photo_url ?? '',
      defaultCompanyLogoUrl: settings.defaultCompanyLogoUrl ?? settings.default_company_logo_url ?? '',
      defaultPreviewName: settings.defaultPreviewName ?? settings.default_preview_name ?? 'Sample Employee',
      defaultPreviewEmployeeNumber: settings.defaultPreviewEmployeeNumber ?? settings.default_preview_employee_number ?? 'EMP-000125',
      defaultPreviewDepartment: settings.defaultPreviewDepartment ?? settings.default_preview_department ?? 'Engineering & Technology',
      defaultPreviewPosition: settings.defaultPreviewPosition ?? settings.default_preview_position ?? 'Software Engineer',
    };

    settingsCache = { data: merged, timestamp: now };

    return NextResponse.json({ data: merged });
  } catch (err: any) {
    return NextResponse.json({ data: DEFAULT_SETTINGS, error: err.message });
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.authenticated) return auth.response;

  try {
    const body = await request.json();
    const admin = createAdminSupabaseClient();

    const { data: company } = await admin.from('companies').select('id, settings').limit(1).single();
    
    const requestedMode = body.qrCodeMode;
    const qrCodeMode: 'OFFLINE_CARD' | 'OFFLINE_VCARD' | 'WEB_URL' =
      requestedMode === 'OFFLINE_CARD' || requestedMode === 'OFFLINE_VCARD' || requestedMode === 'WEB_URL'
        ? requestedMode
        : isOfflineMode()
          ? 'OFFLINE_CARD'
          : 'WEB_URL';
    const customUrl = cleanVerificationUrl(body.customVerificationUrl ?? body.verificationBaseUrl);
    const effectiveBaseUrl =
      qrCodeMode === 'OFFLINE_CARD'
        ? 'OFFLINE_CARD'
        : qrCodeMode === 'OFFLINE_VCARD'
          ? 'OFFLINE_VCARD'
          : customUrl;

    const newSettings = {
      ...(company?.settings || {}),
      allowSelfServiceReprint: typeof body.allowSelfServiceReprint === 'boolean' ? body.allowSelfServiceReprint : true,
      restrictCrossBranchPrinting: typeof body.restrictCrossBranchPrinting === 'boolean' ? body.restrictCrossBranchPrinting : false,
      kioskInactivityTimeoutSeconds: Number(body.kioskInactivityTimeoutSeconds) || 45,
      defaultBleedMm: Number(body.defaultBleedMm) || 1.5,
      defaultSafeMarginMm: Number(body.defaultSafeMarginMm) || 3.0,
      qrCodeMode,
      customVerificationUrl: customUrl,
      verificationBaseUrl: effectiveBaseUrl,
      defaultPreviewPhotoUrl: body.defaultPreviewPhotoUrl ?? '',
      defaultCompanyLogoUrl: body.defaultCompanyLogoUrl ?? '',
      defaultPreviewName: body.defaultPreviewName ?? 'Sample Employee',
      defaultPreviewEmployeeNumber: body.defaultPreviewEmployeeNumber ?? 'EMP-000125',
      defaultPreviewDepartment: body.defaultPreviewDepartment ?? 'Engineering & Technology',
      defaultPreviewPosition: body.defaultPreviewPosition ?? 'Software Engineer',
    };

    if (company?.id) {
      const { error } = await admin
        .from('companies')
        .update({
          settings: newSettings,
          updated_at: new Date().toISOString(),
        })
        .eq('id', company.id);

      if (error) throw error;
    }

    settingsCache = null; // Invalidate cache

    // Try to update system_settings table if it exists
    if (company?.id) {
      try {
        const settingsToUpsert = [
          { company_id: company.id, key: 'allow_self_service_reprint', value: JSON.stringify(newSettings.allowSelfServiceReprint) },
          { company_id: company.id, key: 'restrict_cross_branch_printing', value: JSON.stringify(newSettings.restrictCrossBranchPrinting) },
          { company_id: company.id, key: 'kiosk_inactivity_timeout_seconds', value: JSON.stringify(newSettings.kioskInactivityTimeoutSeconds) },
          { company_id: company.id, key: 'default_bleed_mm', value: JSON.stringify(newSettings.defaultBleedMm) },
          { company_id: company.id, key: 'default_safe_margin_mm', value: JSON.stringify(newSettings.defaultSafeMarginMm) },
          { company_id: company.id, key: 'qr_code_mode', value: JSON.stringify(qrCodeMode) },
          { company_id: company.id, key: 'verification_base_url', value: JSON.stringify(effectiveBaseUrl) },
          { company_id: company.id, key: 'default_preview_photo_url', value: JSON.stringify(newSettings.defaultPreviewPhotoUrl) },
          { company_id: company.id, key: 'default_company_logo_url', value: JSON.stringify(newSettings.defaultCompanyLogoUrl) },
        ];
        await admin.from('system_settings').upsert(settingsToUpsert, { onConflict: 'company_id,key' });
      } catch {
        // Fallback silently if system_settings RLS/schema differs
      }
    }

    await recordAuditLog({
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: 'UPDATE_SETTINGS',
      entityType: 'SystemSettings',
      entityName: 'KIOSK & Template Policies',
      details: `Updated system settings & badge preview defaults.`,
    });

    return NextResponse.json({ success: true, data: newSettings });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
