/**
 * Edge-safe HMAC-SHA256 session token helper for Offline / Desktop mode.
 * Uses Web Crypto API so it works in both Next.js Edge Middleware and Node.js API routes.
 */

export const LOCAL_SESSION_COOKIE = 'magiccard_local_session';

export interface LocalSessionPayload {
  id: string;
  email: string;
  fullName: string;
  roleName: string;
  exp: number; // Unix timestamp in seconds
}

function getSecret(): string {
  return (
    process.env.LOCAL_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'magiccard-offline-local-session-secret-2026'
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getHmacKey(): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(getSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signLocalSessionToken(
  payload: Omit<LocalSessionPayload, 'exp'>,
  ttlSeconds = 60 * 60 * 24 * 7 // 7 days
): Promise<string> {
  const fullPayload: LocalSessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const enc = new TextEncoder();
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(fullPayload)));
  const key = await getHmacKey();
  const sigBuf = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

export async function verifyLocalSessionToken(token: string | undefined | null): Promise<LocalSessionPayload | null> {
  if (!token || !token.includes('.')) return null;
  try {
    const [payloadB64, sigB64] = token.split('.');
    if (!payloadB64 || !sigB64) return null;

    const enc = new TextEncoder();
    const key = await getHmacKey();
    const sigBytes = fromBase64Url(sigB64);
    const valid = await globalThis.crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      enc.encode(payloadB64)
    );
    if (!valid) return null;

    const decoded = new TextDecoder().decode(fromBase64Url(payloadB64));
    const payload = JSON.parse(decoded) as LocalSessionPayload;
    if (!payload.id || !payload.email || !payload.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function localSessionToSupabaseUser(session: LocalSessionPayload): any {
  return {
    id: session.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: session.email,
    email_confirmed_at: new Date().toISOString(),
    app_metadata: { provider: 'local-offline', role: session.roleName },
    user_metadata: { full_name: session.fullName, role: session.roleName },
    created_at: new Date().toISOString(),
  };
}
