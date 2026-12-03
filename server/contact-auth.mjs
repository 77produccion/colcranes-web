import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { redis, storageConfigured } from './contact-store.mjs';

const COOKIE = 'colcranes_admin';
const LIFETIME = 6 * 60 * 60;

export function adminConfigured() {
  return storageConfigured() && /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(process.env.CONTACT_ADMIN_PASSWORD_HASH || '')
    && (process.env.CONTACT_SESSION_SECRET || '').length >= 32;
}

function signature(value) {
  return createHmac('sha256', process.env.CONTACT_SESSION_SECRET)
    .update(`${process.env.CONTACT_ADMIN_PASSWORD_HASH}:${value}`).digest('hex');
}

function equal(a, b) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function passwordMatches(password) {
  if (!adminConfigured() || typeof password !== 'string' || password.length > 256) return false;
  const [salt, hash] = process.env.CONTACT_ADMIN_PASSWORD_HASH.split(':');
  return equal(scryptSync(password, salt, 64).toString('hex'), hash);
}

export function authenticated(request) {
  if (!adminConfigured()) return false;
  const cookie = request.headers.get('cookie') || '';
  const token = cookie.split(';').map(v => v.trim()).find(v => v.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!token) return false;
  const [expiry, nonce, mac, ...extra] = token.split('.');
  const remaining = Number(expiry) - Math.floor(Date.now() / 1000);
  if (extra.length || !/^[a-f0-9]{32}$/.test(nonce || '') || !/^[a-f0-9]{64}$/.test(mac || '') || remaining <= 0 || remaining > LIFETIME) return false;
  return equal(mac, signature(`${expiry}.${nonce}`));
}

export function sessionCookie(request, clear = false) {
  const expiry = Math.floor(Date.now() / 1000) + LIFETIME;
  const payload = `${expiry}.${randomBytes(16).toString('hex')}`;
  const secure = new URL(request.url).protocol === 'https:' || process.env.VERCEL;
  return `${COOKIE}=${clear ? '' : `${payload}.${signature(payload)}`}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${clear ? 0 : LIFETIME}${secure ? '; Secure' : ''}`;
}

export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  // On Vercel the forwarded host is the requested deployment/custom domain.
  const expected = process.env.CONTACT_ADMIN_ORIGIN || new URL(request.url).origin;
  return origin === expected && request.headers.get('content-type')?.split(';')[0].trim() === 'application/json';
}

export async function loginAllowed(request) {
  const ip = request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-forwarded-for') || 'local';
  const key = 'colcranes:login:' + signature(ip.split(',')[0].trim());
  // Atomic counters with expiry, shared by all serverless instances.
  const lua = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],900) end; return n";
  const [local, global] = await Promise.all([
    redis('EVAL', lua, 1, key),
    redis('EVAL', lua, 1, 'colcranes:login:global'),
  ]);
  return Number(local) <= 10 && Number(global) <= 100;
}
