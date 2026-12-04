import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scryptSync } from 'node:crypto';
import { DEFAULT_PHONES, formatPhone, normalizePhone, validatePhones } from '../src/data/phones.mjs';
import { phonesAPI, sessionAPI } from '../server/contact-api.mjs';
import { storageConfigured, CONTACT_KEY } from '../server/contact-store.mjs';
import { DEFAULT_EMAILS, normalizeEmail, validateEmails } from '../src/data/emails.mjs';

test('contact directory, authentication and persistence', async t => {
  const previous = { ...process.env };
  const originalFetch = globalThis.fetch;
  const store = new Map();
  let failStorage = false;
  const origin = 'https://colcranes.test';
  const request = (path, method = 'GET', data, cookie, source = origin) => new Request(origin + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(source ? { Origin: source } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    ...(data !== undefined ? { body: typeof data === 'string' ? data : JSON.stringify(data) } : {}),
  });
  try {
    for (const key of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'KV_REST_API_READ_ONLY_TOKEN', 'CONTACT_ADMIN_PASSWORD_HASH', 'CONTACT_SESSION_SECRET', 'CONTACT_ADMIN_ORIGIN']) delete process.env[key];

    await t.test('static fallback and closed admin before setup', async () => {
      const response = await phonesAPI(request('/api/phones'));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual((await response.json()).phones, DEFAULT_PHONES);
      assert.equal((await (await sessionAPI(request('/api/admin/session'))).json()).configured, false);
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', { phones: DEFAULT_PHONES }))).status, 401);
      assert.equal((await sessionAPI(request('/api/admin/session', 'POST', { password: 'no' }))).status, 503);
      assert.equal((await sessionAPI(request('/api/admin/session', 'DELETE'))).status, 200);
    });

    const password = 'Only-for-automated-tests-2026';
    const salt = '1234567890abcdef1234567890abcdef';
    process.env.CONTACT_ADMIN_PASSWORD_HASH = `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
    process.env.CONTACT_SESSION_SECRET = 'automated-test-session-secret-at-least-32-chars';
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://redis.test');
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      if (failStorage) return Response.json({}, { status: 503 });
      const [op, ...args] = JSON.parse(options.body);
      let result;
      if (op === 'GET') result = store.get(args[0]) ?? null;
      else if (op === 'SET') { store.set(args[0], args[1]); result = 'OK'; }
      else if (op === 'EVAL') { const key = args[2]; result = (store.get(key) || 0) + 1; store.set(key, result); }
      else throw new Error(`Unexpected command: ${op}`);
      return Response.json({ result });
    };

    await t.test('Vercel KV variable names work without a read-only fallback', async () => {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      process.env.KV_REST_API_URL = 'https://redis.test';
      process.env.KV_REST_API_TOKEN = 'test-token';
      assert.equal(storageConfigured(), true);
      assert.equal((await (await phonesAPI(request('/api/phones'))).json()).configured, true);
      delete process.env.KV_REST_API_TOKEN;
      process.env.KV_REST_API_READ_ONLY_TOKEN = 'read-only-not-for-writing';
      assert.equal(storageConfigured(), false);
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_READ_ONLY_TOKEN;
      process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
    });

    let cookie;
    await t.test('origin checks, password checks and secure signed cookie', async () => {
      assert.equal((await sessionAPI(request('/api/admin/session', 'POST', { password }, undefined, 'https://evil.test'))).status, 403);
      assert.equal((await sessionAPI(request('/api/admin/session', 'POST', { password }, undefined, null))).status, 403);
      assert.equal((await sessionAPI(request('/api/admin/session', 'POST', { password: 'wrong' }))).status, 401);
      assert.equal((await sessionAPI(request('/api/admin/session', 'POST', '{'))).status, 400);
      const login = await sessionAPI(request('/api/admin/session', 'POST', { password }));
      assert.equal(login.status, 200);
      const header = login.headers.get('set-cookie');
      for (const flag of ['HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/api', 'Max-Age=21600']) assert.ok(header.includes(flag));
      cookie = header.split(';')[0];
      assert.equal((await (await sessionAPI(request('/api/admin/session', 'GET', undefined, cookie))).json()).authenticated, true);
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', { phones: DEFAULT_PHONES }, cookie + 'tampered'))).status, 401);
    });

    await t.test('only valid phone fields may be stored', async () => {
      assert.equal(normalizePhone('+57 (315) 629-3396'), '+573156293396');
      assert.equal(normalizePhone('3156293396'), null);
      assert.equal(normalizePhone('javascript:alert(1)'), null);
      assert.equal(normalizePhone('+012345678'), null);
      assert.equal(formatPhone('+573156293396'), '+57 315 629 3396');
      assert.throws(() => validatePhones({ ...DEFAULT_PHONES, rates: 1 }));
      assert.throws(() => validatePhones({ ...DEFAULT_PHONES, support: '<script>' }));
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', { phones: { ...DEFAULT_PHONES, sales: '123' } }, cookie))).status, 400);
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', '{', cookie))).status, 400);
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', ' '.repeat(5000), cookie))).status, 400);
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', { phones: DEFAULT_PHONES }, cookie, 'https://evil.test'))).status, 403);
    });

    await t.test('save and fresh public reads use persistent storage', async () => {
      const phones = { ...DEFAULT_PHONES, sales: '+573001112233', bogota: '+576011112233' };
      const saved = await phonesAPI(request('/api/phones', 'PUT', { phones }, cookie));
      assert.equal(saved.status, 200);
      assert.ok((await saved.json()).updatedAt);
      assert.deepEqual((await (await phonesAPI(request('/api/phones'))).json()).phones, phones);
      failStorage = true;
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', { phones: DEFAULT_PHONES }, cookie))).status, 503);
      assert.equal((await phonesAPI(request('/api/phones'))).status, 503);
      failStorage = false;
      assert.deepEqual((await (await phonesAPI(request('/api/phones'))).json()).phones, phones);
    });

    await t.test('emails migrate without changing existing phones and survive legacy clients', async () => {
      const existingPhones = { ...DEFAULT_PHONES, sales: '+573001234567' };
      const legacy = JSON.stringify({ phones: existingPhones, updatedAt: '2026-12-03T12:00:00.000Z' });
      store.set(CONTACT_KEY, legacy);
      const migrated = await (await phonesAPI(request('/api/phones'))).json();
      assert.deepEqual(migrated.phones, existingPhones);
      assert.deepEqual(migrated.emails, DEFAULT_EMAILS);
      assert.equal(store.get(CONTACT_KEY), legacy);
      const emails = { commercial: 'ventas@example.com', careers: 'talento@example.com', privacy: 'datos@example.com', estimator: 'estimador@example.com' };
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', { phones: existingPhones, emails }, cookie))).status, 200);
      assert.deepEqual((await (await phonesAPI(request('/api/phones'))).json()).emails, emails);
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', { emails: { ...emails, commercial: 'nuevo@example.com' } }, cookie))).status, 200);
      const emailOnly = await (await phonesAPI(request('/api/phones'))).json();
      assert.deepEqual(emailOnly.phones, existingPhones);
      assert.equal(emailOnly.emails.commercial, 'nuevo@example.com');
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', { phones: existingPhones }, cookie))).status, 200);
      assert.deepEqual((await (await phonesAPI(request('/api/phones'))).json()).emails, emailOnly.emails);
      assert.equal(normalizeEmail(' ventas+web@EXAMPLE.COM '), 'ventas+web@example.com');
      for (const invalid of ['x@y', 'x@y..com', 'x@y.com?bcc=z@evil.com', 'x%0abcc@y.com', 'x@y.com\r\nBcc: z@evil.com', 'a@b.com,c@d.com']) assert.equal(normalizeEmail(invalid), null);
      assert.throws(() => validateEmails({ ...emails, other: 'a@b.com' }));
      const before = store.get(CONTACT_KEY);
      for (const invalid of ['x@y', 'x@y.com?bcc=z@evil.com']) {
        assert.equal((await phonesAPI(request('/api/phones', 'PUT', { phones: existingPhones, emails: { ...emails, commercial: invalid } }, cookie))).status, 400);
        assert.equal(store.get(CONTACT_KEY), before);
      }
    });

    await t.test('logout, rotation, method restrictions and distributed attempt limit', async () => {
      const response = await sessionAPI(request('/api/admin/session', 'DELETE', undefined, cookie));
      assert.ok(response.headers.get('set-cookie').includes('Max-Age=0'));
      process.env.CONTACT_SESSION_SECRET += '-rotated';
      assert.equal((await phonesAPI(request('/api/phones', 'PUT', { phones: DEFAULT_PHONES }, cookie))).status, 401);
      assert.equal((await phonesAPI(request('/api/phones', 'POST', {}))).status, 405);
      assert.equal((await sessionAPI(request('/api/admin/session', 'PUT', {}))).status, 405);
      let limited;
      for (let i = 0; i < 11; i++) limited = await sessionAPI(request('/api/admin/session', 'POST', { password: 'wrong' }));
      assert.equal(limited.status, 429);
      assert.equal(limited.headers.get('retry-after'), '900');
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
});
