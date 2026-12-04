import crypto from 'node:crypto';
import type { LicenseRecord, LicenseStatusResult } from './licenseValidator';

const CLOCK_GUARD_KEY_PREFIX = 'license_clock_guard_';
const CLOCK_ROLLBACK_TOLERANCE_MS = 10 * 60 * 1000; // 10 minutes tolerance for NTP/minor drift
const WRITE_THROTTLE_MS = 5 * 60 * 1000; // Only update SQLite if day changed or >= 5 min passed

const CLOCK_GUARD_SECRET =
  process.env.MAGICCARD_CLOCK_GUARD_SECRET ||
  process.env.LOCAL_SESSION_SECRET ||
  'bismac-magiccard-clock-guard-v1-2026';

export interface ClockGuardRecord {
  productId: string;
  installedAt: string;
  endDate: string;
  totalDays: number;
  lastSeenDate: string; // YYYY-MM-DD (local calendar date)
  lastSeenMs: number;
  daysUsed: number;
  signature: string;
}

function toLocalDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateOnlyUtcMs(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (match) {
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return Date.now();
  return Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function calendarDaysBetween(startDateStr: string, endDateStr: string): number {
  const startMs = parseDateOnlyUtcMs(startDateStr);
  const endMs = parseDateOnlyUtcMs(endDateStr);
  return Math.round((endMs - startMs) / (1000 * 60 * 60 * 24));
}

function computeSignature(rec: Omit<ClockGuardRecord, 'signature'>): string {
  const canonical = [
    rec.productId,
    rec.installedAt,
    rec.endDate,
    String(rec.totalDays),
    rec.lastSeenDate,
    String(rec.lastSeenMs),
    String(rec.daysUsed),
  ].join('|');

  return crypto
    .createHmac('sha256', `${CLOCK_GUARD_SECRET}:${rec.productId}`)
    .update(canonical)
    .digest('hex');
}

export function signClockGuardRecord(rec: Omit<ClockGuardRecord, 'signature'>): ClockGuardRecord {
  return {
    ...rec,
    signature: computeSignature(rec),
  };
}

export function verifyClockGuardSignature(rec: ClockGuardRecord): boolean {
  if (!rec || typeof rec.signature !== 'string' || !rec.signature) return false;
  const expected = computeSignature({
    productId: rec.productId,
    installedAt: rec.installedAt,
    endDate: rec.endDate,
    totalDays: rec.totalDays,
    lastSeenDate: rec.lastSeenDate,
    lastSeenMs: rec.lastSeenMs,
    daysUsed: rec.daysUsed,
  });
  const a = Buffer.from(rec.signature, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseStoredGuard(rawValue: unknown): ClockGuardRecord | null {
  if (!rawValue) return null;
  try {
    const obj = typeof rawValue === 'string' ? JSON.parse(rawValue) : rawValue;
    if (!obj || typeof obj !== 'object') return null;
    if (typeof obj.productId !== 'string' || typeof obj.lastSeenMs !== 'number') return null;
    return obj as ClockGuardRecord;
  } catch {
    return null;
  }
}

async function saveGuardRecord(admin: any, key: string, record: ClockGuardRecord): Promise<void> {
  const now = new Date().toISOString();
  const { data: existing } = await admin
    .from('system_settings')
    .select('id')
    .eq('key', key)
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    await admin
      .from('system_settings')
      .update({ value: record, updated_at: now })
      .eq('id', existing.id);
    return;
  }

  const { data: company } = await admin.from('companies').select('id').limit(1).maybeSingle();
  await admin.from('system_settings').insert({
    company_id: company?.id ?? null,
    key,
    value: record,
    description: 'HMAC-signed forward-only license clock guard (prevents trial date rollback).',
    updated_at: now,
  });
}

/**
 * Initializes or resets the SQLite clock guard whenever a new license key is activated.
 * Lifetime licenses bypass the clock guard completely.
 */
export async function initClockGuard(admin: any, license: LicenseRecord): Promise<void> {
  const key = `${CLOCK_GUARD_KEY_PREFIX}${license.productId}`;
  const isLifetime = license.endDate === 'Lifetime' || license.status === 'Lifetime';

  if (isLifetime) {
    try {
      await admin.from('system_settings').delete().eq('key', key);
    } catch {}
    return;
  }

  const now = new Date();
  const todayStr = toLocalDateString(now);
  const installedDateStr = toLocalDateString(new Date(license.installedAt));
  const endDateStr = toLocalDateString(new Date(license.endDate));
  const totalDays = Math.max(1, calendarDaysBetween(installedDateStr, endDateStr));
  const initialDaysUsed = Math.max(0, calendarDaysBetween(installedDateStr, todayStr));

  const signed = signClockGuardRecord({
    productId: license.productId,
    installedAt: license.installedAt,
    endDate: license.endDate,
    totalDays,
    lastSeenDate: todayStr,
    lastSeenMs: now.getTime(),
    daysUsed: initialDaysUsed,
  });

  await saveGuardRecord(admin, key, signed);
}

/**
 * Verifies the SQLite forward-only clock guard on every GET /api/license check.
 * - Lifetime licenses skip with 0 ms overhead.
 * - Detects Windows clock rollbacks (>10 min) or manual DB tampering and locks the license.
 * - Throttles writes to SQLite (only writes when the calendar day changes or >= 5 minutes elapsed).
 */
export async function verifyAndAdvanceClockGuard(
  admin: any,
  license: LicenseRecord | null,
  evaluation: LicenseStatusResult
): Promise<LicenseStatusResult> {
  if (
    !license ||
    !evaluation.isRegistered ||
    license.endDate === 'Lifetime' ||
    license.status === 'Lifetime'
  ) {
    return evaluation;
  }

  const key = `${CLOCK_GUARD_KEY_PREFIX}${license.productId}`;
  const now = new Date();
  const nowMs = now.getTime();
  const todayStr = toLocalDateString(now);
  const installedMs = new Date(license.installedAt).getTime();
  const endDateStr = toLocalDateString(new Date(license.endDate));

  const { data: row } = await admin
    .from('system_settings')
    .select('value')
    .eq('key', key)
    .limit(1)
    .maybeSingle();

  const existing = parseStoredGuard(row?.value);

  // Bootstrap if this timed license was activated before clockGuard existed
  if (!existing) {
    if (!Number.isNaN(installedMs) && nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < installedMs) {
      return {
        ...evaluation,
        isRegistered: false,
        isExpired: true,
        isGracePeriod: false,
        daysRemaining: 0,
        status: 'Clock Tampered',
        message: 'System clock rollback detected (Windows date is earlier than license activation date). Please restore your system date & time.',
      };
    }
    await initClockGuard(admin, license);
    return evaluation;
  }

  // 1. Verify HMAC signature (detects manual edits to magiccard.db)
  if (!verifyClockGuardSignature(existing)) {
    return {
      ...evaluation,
      isRegistered: false,
      isExpired: true,
      isGracePeriod: false,
      daysRemaining: 0,
      status: 'Clock Tampered',
      message: 'License clock integrity check failed. Please restore your system or activate a valid license key.',
    };
  }

  // 2. If the active license was renewed/replaced with a different endDate, re-initialize guard
  if (existing.endDate !== license.endDate || existing.installedAt !== license.installedAt) {
    await initClockGuard(admin, license);
    return evaluation;
  }

  // 3. Detect Windows Date & Time rollback (> 10 minutes behind SQLite high-water mark or installedAt)
  const rolledBackFromLastSeen = nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < existing.lastSeenMs;
  const rolledBackBeforeInstall = !Number.isNaN(installedMs) && nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < installedMs;

  if (rolledBackFromLastSeen || rolledBackBeforeInstall) {
    return {
      ...evaluation,
      isRegistered: false,
      isExpired: true,
      isGracePeriod: false,
      daysRemaining: 0,
      status: 'Clock Tampered',
      message: `System clock rollback detected. Windows date (${todayStr}) is earlier than the last verified date (${existing.lastSeenDate}). Please restore your Windows Date & Time to continue.`,
    };
  }

  // 4. Advance forward-only SQLite counter (never decreases)
  const dayDelta = Math.max(0, calendarDaysBetween(existing.lastSeenDate, todayStr));
  const nextDaysUsed = existing.daysUsed + dayDelta;
  const nextLastSeenMs = Math.max(existing.lastSeenMs, nowMs);
  const nextLastSeenDate = dayDelta > 0 ? todayStr : existing.lastSeenDate;

  const shouldPersist = dayDelta > 0 || (nowMs - existing.lastSeenMs >= WRITE_THROTTLE_MS);
  if (shouldPersist) {
    const updated = signClockGuardRecord({
      productId: existing.productId,
      installedAt: existing.installedAt,
      endDate: existing.endDate,
      totalDays: existing.totalDays,
      lastSeenDate: nextLastSeenDate,
      lastSeenMs: nextLastSeenMs,
      daysUsed: nextDaysUsed,
    });
    await saveGuardRecord(admin, key, updated);
  }

  // 5. Compute days remaining strictly from SQLite forward-only state
  const daysLeftByCounter = Math.max(0, existing.totalDays - nextDaysUsed);
  const daysLeftByCalendar = Math.max(0, calendarDaysBetween(nextLastSeenDate, endDateStr));
  const finalDaysLeft = Math.min(daysLeftByCounter, daysLeftByCalendar);

  if (finalDaysLeft <= 0) {
    return {
      ...evaluation,
      isRegistered: false,
      isExpired: true,
      isGracePeriod: false,
      daysRemaining: 0,
      status: 'Expired',
      message: 'License has expired. Please contact your software provider to renew.',
    };
  }

  const isGrace = finalDaysLeft <= 7;
  return {
    ...evaluation,
    isRegistered: true,
    isExpired: false,
    isGracePeriod: isGrace,
    daysRemaining: finalDaysLeft,
    message: isGrace
      ? `Grace Period: ${finalDaysLeft} days left on your license. Please contact your software provider.`
      : `${finalDaysLeft} days left on your license.`,
  };
}
