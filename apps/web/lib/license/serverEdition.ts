import { NextResponse } from 'next/server';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { getRealSystemSerialNumber } from '@/lib/license/systemHardware';
import {
  EditionFeature,
  EditionTier,
  EDITION_NAMES,
  getEditionTier,
  getMaxRecords,
  getMaxTemplates,
  getMaxAccounts,
  getMaxBranches,
  hasFeature,
} from '@/lib/license/licenseValidator';

export interface ActiveLicenseEditionInfo {
  edition: string;
  tier: EditionTier | null;
  maxRecords: number;
  maxTemplates: number;
  maxAccounts: number;
  maxBranches: number;
}

/**
 * Resolves the active license edition on the server (works in both SQLite Offline and Supabase Cloud).
 * Falls back to Pro Smart only if no license record exists yet (e.g., initial setup or dev environment).
 */
export async function getActiveServerEdition(requestedDeviceId?: string | null): Promise<ActiveLicenseEditionInfo> {
  try {
    const admin = createAdminSupabaseClient();

    const hasRealCloud =
      Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      !String(process.env.NEXT_PUBLIC_SUPABASE_URL).includes('mock-enterprise.supabase.co');
    const allowLocalHostSerial =
      process.env.NODE_ENV !== 'production' ||
      process.env.MAGICCARD_OFFLINE_MODE === 'true' ||
      !hasRealCloud;

    const targetSerial =
      requestedDeviceId?.trim() || (allowLocalHostSerial ? getRealSystemSerialNumber() : '');

    let editionName: string | null = null;

    if (targetSerial) {
      const { data: row } = await admin
        .from('system_licenses')
        .select('edition')
        .eq('product_number', targetSerial)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (row?.edition) {
        editionName = String(row.edition);
      } else {
        const { data: devSetting } = await admin
          .from('system_settings')
          .select('value')
          .eq('key', `system_license_${targetSerial}`)
          .maybeSingle();

        if (devSetting?.value) {
          try {
            const parsed = typeof devSetting.value === 'string' ? JSON.parse(devSetting.value) : devSetting.value;
            if (parsed?.edition) editionName = String(parsed.edition);
          } catch {}
        }
      }
    }

    // Fallback: latest active license in DB (handles cloud requests where client didn't attach deviceId header)
    if (!editionName) {
      const { data: latestRow } = await admin
        .from('system_licenses')
        .select('edition')
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestRow?.edition) {
        editionName = String(latestRow.edition);
      }
    }

    const effectiveEdition = editionName || 'Unlicensed';
    const tier = getEditionTier(effectiveEdition);

    return {
      edition: effectiveEdition,
      tier,
      maxRecords: getMaxRecords(effectiveEdition),
      maxTemplates: getMaxTemplates(effectiveEdition),
      maxAccounts: getMaxAccounts(effectiveEdition),
      maxBranches: getMaxBranches(effectiveEdition),
    };
  } catch {
    return {
      edition: 'Unlicensed',
      tier: null,
      maxRecords: 0,
      maxTemplates: 0,
      maxAccounts: 0,
      maxBranches: 0,
    };
  }
}

export async function requireEditionFeature(
  feature: EditionFeature,
  requestedDeviceId?: string | null
): Promise<
  | { allowed: true; info: ActiveLicenseEditionInfo }
  | { allowed: false; info: ActiveLicenseEditionInfo; response: NextResponse }
> {
  const info = await getActiveServerEdition(requestedDeviceId);
  if (hasFeature(info.edition, feature)) {
    return { allowed: true, info };
  }

  const requiredEdition =
    feature === 'kiosks' || feature === 'auditLogs' || feature === 'clearTables' || feature === 'smartCardEncoding'
      ? EDITION_NAMES.proSmart
      : EDITION_NAMES.pro;

  return {
    allowed: false,
    info,
    response: NextResponse.json(
      {
        error: `This feature requires ${requiredEdition}. Your current license is ${info.edition}.`,
        code: 'EDITION_RESTRICTED',
        currentEdition: info.edition,
        requiredEdition,
      },
      { status: 403 }
    ),
  };
}
