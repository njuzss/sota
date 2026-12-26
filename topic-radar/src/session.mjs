import { sameSecret } from './events.mjs';

const hours = 3600;
const encoder = new TextEncoder();
const name = 'radar_session';

function cookie(request, value, lifetime) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return name + '=' + value + '; Path=/; HttpOnly; SameSite=Lax' + secure + lifetime;
}

async function sign(secret, value) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode('research-session-v1:' + value));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
}

export async function issueSession(request, secret, remember) {
  const duration = (remember ? 30 * 24 : 12) * hours;
  const payload = Date.now() + duration * 1000 + '.' + crypto.randomUUID();
  return cookie(
    request,
    payload + '.' + (await sign(secret, payload)),
    remember ? '; Max-Age=' + duration : '',
  );
}

export function clearSession(request) {
  return cookie(request, '', '; Max-Age=0');
}

export async function verifiedSession(request, secret) {
  if (!secret || request.headers.has('Authorization')) return false;
  const raw = request.headers
    .get('Cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))
    ?.slice(name.length + 1);
  if (!raw || !/^\d{13}\.[0-9a-f-]{36}\.[0-9a-f]{64}$/.test(raw)) return false;
  const [expires, nonce, mac] = raw.split('.');
  if (Number(expires) <= Date.now()) return false;
  if (request.method !== 'GET' && request.headers.get('Origin') !== new URL(request.url).origin) return false;
  return sameSecret(mac, await sign(secret, expires + '.' + nonce));
}
