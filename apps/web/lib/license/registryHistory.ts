import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const REG_KEY_PATH = 'HKCU\\Software\\BismacCard\\LicenseHistory';

const REGISTRY_HISTORY_SECRET =
  process.env.MAGICCARD_CLOCK_GUARD_SECRET ||
  process.env.LOCAL_SESSION_SECRET ||
  'bismac-magiccard-reg-history-v1-2026';

interface RegistryHistoryPayload {
  serial: string;
  keys: string[];
  sig: string;
}

function sanitizeSerial(serial: string): string {
  return String(serial || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
}

function hashTimedKey(serial: string, durationKey: string): string {
  return crypto
    .createHash('sha256')
    .update(`${serial.trim()}|${durationKey.trim()}`)
    .digest('hex')
    .slice(0, 32);
}

function computeSignature(serial: string, keys: string[]): string {
  return crypto
    .createHmac('sha256', `${REGISTRY_HISTORY_SECRET}:${serial}`)
    .update(`${serial}|${keys.join(',')}`)
    .digest('hex');
}

function verifyPayload(payload: RegistryHistoryPayload, expectedSerial: string): boolean {
  if (
    !payload ||
    typeof payload.serial !== 'string' ||
    !Array.isArray(payload.keys) ||
    typeof payload.sig !== 'string' ||
    payload.serial !== expectedSerial
  ) {
    return false;
  }

  const expectedSig = computeSignature(payload.serial, payload.keys);
  const a = Buffer.from(payload.sig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readRegistryValue(valueName: string): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync(
      'reg.exe',
      ['query', REG_KEY_PATH, '/v', valueName],
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const match = out.match(/REG_SZ\s+(.+)/);
    return match?.[1]?.trim() || null;
  } catch {
    return null;
  }
}

function writeRegistryValue(valueName: string, rawJson: string): void {
  if (process.platform !== 'win32') return;
  try {
    execFileSync(
      'reg.exe',
      ['add', REG_KEY_PATH, '/v', valueName, '/t', 'REG_SZ', '/d', rawJson, '/f'],
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] }
    );
  } catch (err) {
    console.warn('Could not write license history to Windows Registry:', err);
  }
}

/**
 * Checks whether a timed license key (15 / 30 / 45 / 60 days) was already activated
 * on this Windows PC — even across Control Panel uninstalls & SQLite resets.
 * Lifetime keys do NOT use this check.
 */
export function checkTimedKeyInRegistry(
  serial: string,
  durationKey: string
): { used: boolean; tampered: boolean } {
  if (process.platform !== 'win32' || !serial || !durationKey) {
    return { used: false, tampered: false };
  }

  const cleanSerial = serial.trim();
  const valueName = `History_${sanitizeSerial(cleanSerial)}`;
  const raw = readRegistryValue(valueName);
  if (!raw) {
    return { used: false, tampered: false };
  }

  try {
    const parsed = JSON.parse(raw) as RegistryHistoryPayload;
    if (!verifyPayload(parsed, cleanSerial)) {
      return { used: true, tampered: true };
    }
    const keyHash = hashTimedKey(cleanSerial, durationKey);
    return {
      used: parsed.keys.includes(keyHash),
      tampered: false,
    };
  } catch {
    return { used: true, tampered: true };
  }
}

/**
 * Records a newly activated timed license key (15 / 30 / 45 / 60 days) into
 * the HMAC-signed Windows Registry history. Lifetime keys must NOT be recorded here.
 */
export function recordTimedKeyInRegistry(serial: string, durationKey: string): void {
  if (process.platform !== 'win32' || !serial || !durationKey) return;

  const cleanSerial = serial.trim();
  const valueName = `History_${sanitizeSerial(cleanSerial)}`;
  const keyHash = hashTimedKey(cleanSerial, durationKey);

  let keys: string[] = [];
  const raw = readRegistryValue(valueName);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as RegistryHistoryPayload;
      if (verifyPayload(parsed, cleanSerial)) {
        keys = [...parsed.keys];
      }
    } catch {
      keys = [];
    }
  }

  if (!keys.includes(keyHash)) {
    keys.push(keyHash);
  }

  const payload: RegistryHistoryPayload = {
    serial: cleanSerial,
    keys,
    sig: computeSignature(cleanSerial, keys),
  };

  writeRegistryValue(valueName, JSON.stringify(payload));
}
