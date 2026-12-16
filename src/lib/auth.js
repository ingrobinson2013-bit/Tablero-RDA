// ============================================================
// NODIA OPS™ — Server-Side Session Auth (Web Crypto HMAC-SHA256)
// Compatible with both Next.js Edge Middleware and Node.js API routes.
// Zero secrets in client bundles.
// ============================================================

export const SESSION_COOKIE_NAME = 'nodia_ops_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const encoder = new TextEncoder();

function toBase64Url(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getSecretKeyString() {
  const secret = process.env.AUTH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'nodia-ops-dev-fallback-secret-2026';
  return String(secret);
}

async function importHmacKey() {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(getSecretKeyString()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signSession(user) {
  const payload = {
    email: user.email,
    role: user.role, // 'CEO' | 'VENDEDORA'
    name: user.name,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_SECONDS * 1000,
  };
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey();
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

export async function verifySession(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  try {
    const [payloadB64, sigB64] = token.split('.');
    if (!payloadB64 || !sigB64) return null;
    const key = await importHmacKey();
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payloadB64));
    if (!valid) return null;

    const jsonStr = new TextDecoder().decode(fromBase64Url(payloadB64));
    const payload = JSON.parse(jsonStr);
    if (!payload || !payload.role || !payload.exp || Date.now() > payload.exp) {
      return null;
    }
    return {
      email: payload.email,
      role: payload.role,
      name: payload.name || payload.role,
    };
  } catch {
    return null;
  }
}

function safeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

export function validateCredentials(emailInput, passwordInput) {
  const email = String(emailInput || '').trim().toLowerCase();
  const password = String(passwordInput || '').trim();
  if (!email || !password) return null;

  const ceoEmail = String(process.env.CEO_EMAIL || 'contacto@avipetapp.com').trim().toLowerCase();
  const ceoPass = String(process.env.CEO_PASSWORD || '').trim();
  const opsEmail = String(process.env.OPS_EMAIL || 'operaciones@avipetapp.com').trim().toLowerCase();
  const opsPass = String(process.env.OPS_PASSWORD || '').trim();

  if (ceoPass && (email === ceoEmail || email === 'ceo') && safeEqual(password, ceoPass)) {
    return { email: ceoEmail, role: 'CEO', name: 'Robinson Naranjo (CEO)' };
  }
  if (opsPass && (email === opsEmail || email === 'operaciones' || email === 'ops') && safeEqual(password, opsPass)) {
    return { email: opsEmail, role: 'VENDEDORA', name: 'Operaciones & Despachos' };
  }
  return null;
}
