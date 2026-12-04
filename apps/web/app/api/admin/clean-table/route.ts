import { NextRequest, NextResponse } from 'next/server';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { isOfflineMode } from '@/lib/offline/config';
import { hashOfflinePassword, verifyOfflinePassword } from '@/lib/offline/sqliteDb';
import { requireEditionFeature } from '@/lib/license/serverEdition';

const SUPER_ADMIN_PASSCODE_KEY = 'super_admin_clear_passcode_hash';
const DEFAULT_SUPER_ADMIN_PASSCODE = process.env.SUPER_ADMIN_CLEAR_PASSCODE || 'adminadmin2026';

function extractStoredHash(rawValue: unknown): string {
  if (!rawValue) return '';
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (trimmed.startsWith('scrypt:')) return trimmed;
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed.trim();
      if (parsed && typeof parsed === 'object' && typeof (parsed as any).hash === 'string') {
        return String((parsed as any).hash).trim();
      }
    } catch {
      return trimmed.replace(/^"|"$/g, '');
    }
  }
  if (typeof rawValue === 'object' && rawValue !== null && typeof (rawValue as any).hash === 'string') {
    return String((rawValue as any).hash).trim();
  }
  return '';
}

async function getOrSeedSuperAdminPasscodeHash(supabase: ReturnType<typeof createAdminSupabaseClient>): Promise<{ id?: string; companyId?: string | null; hash: string }> {
  const { data: existing } = await supabase
    .from('system_settings')
    .select('id, company_id, value')
    .eq('key', SUPER_ADMIN_PASSCODE_KEY)
    .limit(1)
    .maybeSingle();

  const existingHash = extractStoredHash(existing?.value);
  if (existing && existingHash.startsWith('scrypt:')) {
    return { id: existing.id, companyId: existing.company_id ?? null, hash: existingHash };
  }

  // Seed a one-way scrypt hash into protected system_settings so plaintext is never stored
  const { data: company } = await supabase.from('companies').select('id').limit(1).maybeSingle();
  const companyId = company?.id ?? null;
  const freshHash = hashOfflinePassword(DEFAULT_SUPER_ADMIN_PASSCODE);
  const now = new Date().toISOString();

  if (existing?.id) {
    await supabase
      .from('system_settings')
      .update({ value: freshHash, updated_at: now })
      .eq('id', existing.id);
    return { id: existing.id, companyId: existing.company_id ?? companyId, hash: freshHash };
  }

  await supabase.from('system_settings').insert({
    company_id: companyId,
    key: SUPER_ADMIN_PASSCODE_KEY,
    value: freshHash,
    description: 'Hashed (scrypt) Super Admin passcode required to clear database tables.',
    updated_at: now,
  });

  return { companyId, hash: freshHash };
}

// Core Security & System Tables that are STRICTLY PROTECTED and can NEVER be cleared
const PROTECTED_TABLES = [
  'profiles',
  'roles',
  'user_roles',
  'permissions',
  'role_permissions',
  'system_settings',
];

// List of allowed clearable tables and their cascading dependencies
const CLEARABLE_TABLES_MAP: Record<string, { label: string; dependencies?: string[] }> = {
  employees: {
    label: 'Employees Directory',
    dependencies: ['employee_photos', 'print_jobs'],
  },
  employee_photos: {
    label: 'Employee Photo Records',
  },
  print_jobs: {
    label: 'Print Job History',
    dependencies: ['print_job_events'],
  },
  print_job_events: {
    label: 'Print Job Hardware Events',
  },
  audit_logs: {
    label: 'System Audit Logs & Dispatches',
  },
  kiosk_devices: {
    label: 'Registered Kiosk Hardware Devices',
    dependencies: ['kiosk_heartbeats', 'kiosk_credentials'],
  },
  kiosk_credentials: {
    label: 'Kiosk Security Credentials',
  },
  kiosk_heartbeats: {
    label: 'Kiosk Telemetry & Heartbeats',
  },
  kiosks: {
    label: 'Kiosk Terminal Registry',
  },
  card_templates: {
    label: 'ID Card Templates',
    dependencies: ['card_template_versions'],
  },
  card_template_versions: {
    label: 'ID Card Template Versions',
  },
  printers: {
    label: 'Hardware Printers',
  },
  departments: {
    label: 'Departments Structure',
  },
  positions: {
    label: 'Job Positions',
  },
  branches: {
    label: 'Branch Locations',
  },
  companies: {
    label: 'Company Entities',
  },
};

export async function GET(req: NextRequest) {
  const editionCheck = await requireEditionFeature('clearTables');
  if (!editionCheck.allowed) return editionCheck.response;

  try {
    const supabase = createAdminSupabaseClient();
    
    // Fetch row counts for all known database tables
    const tableCounts: Record<string, { count: number; isProtected: boolean; label: string }> = {};

    const allTables = [
      ...PROTECTED_TABLES.map(t => ({ name: t, isProtected: true, label: `[Protected] ${t}` })),
      ...Object.entries(CLEARABLE_TABLES_MAP).map(([name, info]) => ({ name, isProtected: false, label: info.label })),
    ];

    await Promise.all(
      allTables.map(async (table) => {
        try {
          const { count, error } = await supabase
            .from(table.name)
            .select('*', { count: 'exact', head: true });
          
          tableCounts[table.name] = {
            count: error ? 0 : (count || 0),
            isProtected: table.isProtected,
            label: table.label,
          };
        } catch {
          tableCounts[table.name] = { count: 0, isProtected: table.isProtected, label: table.label };
        }
      })
    );

    // Ensure the scrypt passcode hash is seeded in protected system_settings (never returned to client)
    await getOrSeedSuperAdminPasscodeHash(supabase);

    return NextResponse.json({
      success: true,
      data: tableCounts,
      storageMode: isOfflineMode() ? 'sqlite' : 'supabase',
      passcodeProtected: true,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to fetch table metrics.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const editionCheck = await requireEditionFeature('clearTables');
  if (!editionCheck.allowed) return editionCheck.response;

  try {
    const body = await req.json().catch(() => ({}));
    const { tableName, confirmationText, passcode } = body;

    if (!tableName || typeof tableName !== 'string') {
      return NextResponse.json({ error: 'Target table name is required.' }, { status: 400 });
    }

    if (!passcode || typeof passcode !== 'string' || !passcode.trim()) {
      return NextResponse.json(
        { error: 'Super Admin passcode is required to clear database tables.' },
        { status: 401 }
      );
    }

    if (confirmationText !== 'DELETE DATA') {
      return NextResponse.json(
        { error: 'Invalid confirmation text. You must type exact text "DELETE DATA" to proceed.' },
        { status: 400 }
      );
    }

    const supabase = createAdminSupabaseClient();

    // Verify Super Admin passcode against the one-way scrypt hash stored in system_settings
    const { hash: storedHash } = await getOrSeedSuperAdminPasscodeHash(supabase);
    if (!verifyOfflinePassword(passcode, storedHash)) {
      return NextResponse.json(
        { error: 'Invalid Super Admin passcode. Access denied.' },
        { status: 401 }
      );
    }

    const normalizedTable = tableName.trim().toLowerCase();

    // 1. Strict Security Check: Block cleanup on core system tables
    if (PROTECTED_TABLES.includes(normalizedTable)) {
      return NextResponse.json(
        {
          error: `Security Policy Violation: Core system table '${normalizedTable}' (Roles, User Roles, Profiles, System Settings) is strictly protected and cannot be cleared.`,
        },
        { status: 403 }
      );
    }

    const tableConfig = CLEARABLE_TABLES_MAP[normalizedTable];
    if (!tableConfig) {
      return NextResponse.json(
        { error: `Table '${normalizedTable}' is not in the list of recognized clearable database tables.` },
        { status: 400 }
      );
    }

    // 2. Cascade cleaning of foreign key dependencies if necessary
    if (tableConfig.dependencies && tableConfig.dependencies.length > 0) {
      for (const depTable of tableConfig.dependencies) {
        try {
          await supabase.from(depTable).delete().neq('id', '00000000-0000-0000-0000-000000000000');
        } catch (depErr) {
          console.warn(`Warning: Could not clear dependency table '${depTable}':`, depErr);
        }
      }
    }

    // 3. Clear target table records
    const { count, error } = await supabase
      .from(normalizedTable)
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');

    if (error) {
      // Fallback deletion query if ID column uses non-UUID format
      const { error: fallbackErr } = await supabase.from(normalizedTable).delete().gt('created_at', '1970-01-01');
      if (fallbackErr) {
        throw new Error(`Failed to clear table '${normalizedTable}': ${error.message}`);
      }
    }

    // 4. Record audit log
    try {
      await supabase.from('audit_logs').insert({
        action: 'TABLE_CLEARED_BY_SUPER_ADMIN',
        details: `Super Admin cleared all data from table '${normalizedTable}' (${tableConfig.label}).`,
        category: 'SYSTEM_MAINTENANCE',
      });
    } catch {}

    const dbLabel = isOfflineMode() ? 'Local SQLite' : 'Supabase';

    return NextResponse.json({
      success: true,
      tableName: normalizedTable,
      label: tableConfig.label,
      deletedRecords: count || 'All',
      storageMode: isOfflineMode() ? 'sqlite' : 'supabase',
      message: `Successfully cleared all records from ${dbLabel} table '${normalizedTable}' (${tableConfig.label}).`,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to clear database table.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const editionCheck = await requireEditionFeature('clearTables');
  if (!editionCheck.allowed) return editionCheck.response;

  try {
    const body = await req.json().catch(() => ({}));
    const { currentPasscode, newPasscode } = body;

    if (!currentPasscode || typeof currentPasscode !== 'string') {
      return NextResponse.json({ error: 'Current Super Admin passcode is required.' }, { status: 400 });
    }

    if (!newPasscode || typeof newPasscode !== 'string' || newPasscode.trim().length < 6) {
      return NextResponse.json(
        { error: 'New passcode must be at least 6 characters long.' },
        { status: 400 }
      );
    }

    const supabase = createAdminSupabaseClient();
    const { id, companyId, hash: storedHash } = await getOrSeedSuperAdminPasscodeHash(supabase);

    if (!verifyOfflinePassword(currentPasscode, storedHash)) {
      return NextResponse.json(
        { error: 'Current Super Admin passcode is incorrect.' },
        { status: 401 }
      );
    }

    const nextHash = hashOfflinePassword(newPasscode.trim());
    const now = new Date().toISOString();

    if (id) {
      const { error } = await supabase
        .from('system_settings')
        .update({ value: nextHash, updated_at: now })
        .eq('id', id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase
        .from('system_settings')
        .upsert(
          {
            company_id: companyId ?? null,
            key: SUPER_ADMIN_PASSCODE_KEY,
            value: nextHash,
            description: 'Hashed (scrypt) Super Admin passcode required to clear database tables.',
            updated_at: now,
          },
          { onConflict: 'company_id,key' }
        );
      if (error) throw new Error(error.message);
    }

    try {
      await supabase.from('audit_logs').insert({
        action: 'SUPER_ADMIN_PASSCODE_UPDATED',
        details: 'Super Admin updated the encrypted table-cleanup passcode.',
        category: 'SYSTEM_MAINTENANCE',
      });
    } catch {}

    return NextResponse.json({
      success: true,
      message: 'Super Admin passcode updated and saved encrypted.',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to update Super Admin passcode.' }, { status: 500 });
  }
}
