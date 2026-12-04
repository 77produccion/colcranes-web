import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ESTIMATOR_CONFIG as defaults, ESTIMATOR_FIELDS, configValue, setConfigValue, validateEstimatorConfig } from '../src/data/estimator-config.mjs';
import { estimatorAPI } from '../server/estimator-api.mjs';
import { ESTIMATOR_KEY } from '../server/estimator-store.mjs';
import { sessionCookie } from '../server/contact-auth.mjs';

test('estimator settings: validation, publishing, concurrency and recovery', async t => {
  const env = { ...process.env };
  const originalFetch = globalThis.fetch;
  const store = new Map();
  let outage = false, race = false;
  const origin = 'https://colcranes.test';
  const request = (method = 'GET', data, cookie, source = origin) => new Request(origin + '/api/estimator', {
    method, headers: { 'Content-Type': 'application/json', ...(source ? { Origin: source } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    ...(data !== undefined ? { body: typeof data === 'string' ? data : JSON.stringify(data) } : {}),
  });
  try {
    for (const key of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'CONTACT_ADMIN_PASSWORD_HASH', 'CONTACT_SESSION_SECRET', 'CONTACT_ADMIN_ORIGIN']) delete process.env[key];
    await t.test('all numeric leaves have exactly one bounded editable field', () => {
      const leaves = (object, prefix = '') => Object.entries(object).flatMap(([key, value]) => typeof value === 'object' ? leaves(value, prefix + key + '.') : [prefix + key]);
      assert.deepEqual(ESTIMATOR_FIELDS.map(item => item.path).sort(), leaves(defaults).sort());
      assert.deepEqual(validateEstimatorConfig(defaults), defaults);
      for (const item of ESTIMATOR_FIELDS) {
        for (const invalid of [NaN, Infinity, '45000', null, item.min - 1, item.max + 1]) {
          const config = structuredClone(defaults); setConfigValue(config, item.path, invalid);
          assert.throws(() => validateEstimatorConfig(config), item.path);
        }
        assert.equal(typeof configValue(defaults, item.path), 'number');
      }
      assert.throws(() => validateEstimatorConfig({ ...defaults, code: 'return 0' }));
      assert.throws(() => validateEstimatorConfig({ ...defaults, rates: { ...defaults.rates, other: 1 } }));
    });
    await t.test('public baseline, no cache and closed writes before setup', async () => {
      const response = await estimatorAPI(request());
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const data = await response.json();
      assert.deepEqual(data.config, defaults);
      assert.equal(data.revision, 'initial');
      assert.equal(data.configured, false);
      assert.equal((await estimatorAPI(request('PUT', { config: defaults, expectedRevision: 'initial' }))).status, 401);
      assert.equal((await estimatorAPI(request('DELETE'))).status, 405);
    });
    process.env.UPSTASH_REDIS_REST_URL = 'https://estimator-redis.test';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
    process.env.CONTACT_ADMIN_PASSWORD_HASH = 'a'.repeat(32) + ':' + 'b'.repeat(128);
    process.env.CONTACT_SESSION_SECRET = 'only-for-estimator-api-tests-at-least-32-characters';
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://estimator-redis.test');
      if (outage) return Response.json({}, { status: 503 });
      const [operation, ...args] = JSON.parse(options.body);
      if (operation === 'GET') return Response.json({ result: store.get(args[0]) || null });
      assert.equal(operation, 'EVAL');
      assert.ok(args[0].includes('revision'));
      const [, count, key, expected, record] = args;
      assert.equal(count, 1);
      if (race) { const current = JSON.parse(store.get(key)); current.revision = 'a-concurrent-publication'; store.set(key, JSON.stringify(current)); race = false; }
      const revision = store.has(key) ? JSON.parse(store.get(key)).revision : 'initial';
      if (revision !== expected) return Response.json({ result: 0 });
      store.set(key, record);
      return Response.json({ result: 1 });
    };
    const cookie = sessionCookie(request()).split(';')[0];
    let version;
    const edited = structuredClone(defaults); edited.rates.technicianHour = 60000; edited.scheduleFactors.noc = 1.6;
    await t.test('auth, origin and payload validation', async () => {
      assert.equal((await estimatorAPI(request('PUT', { config: edited, expectedRevision: 'initial' }, cookie, 'https://evil.test'))).status, 403);
      assert.equal((await estimatorAPI(request('PUT', { config: edited, expectedRevision: 'initial' }, cookie + 'tampered'))).status, 401);
      for (const payload of ['{', ' '.repeat(17000), {}, { config: edited, expectedRevision: 'initial', formula: 'eval(1)' }, { config: { ...edited, rates: { ...edited.rates, technicianHour: -1 } }, expectedRevision: 'initial' }]) assert.equal((await estimatorAPI(request('PUT', payload, cookie))).status, 400);
      assert.equal(store.size, 0);
      assert.equal((await estimatorAPI(request('POST', { action: 'restore', expectedRevision: 'initial' }, cookie))).status, 400);
    });
    await t.test('publication persists current and previous, and stale writes are rejected', async () => {
      const response = await estimatorAPI(request('PUT', { config: edited, expectedRevision: 'initial' }, cookie));
      assert.equal(response.status, 200);
      const data = await response.json(); version = data.revision;
      assert.notEqual(version, 'initial');
      assert.equal(data.hasPrevious, true);
      assert.deepEqual(data.config, edited);
      assert.deepEqual(JSON.parse(store.get(ESTIMATOR_KEY)).previous.config, defaults);
      const before = store.get(ESTIMATOR_KEY);
      assert.equal((await estimatorAPI(request('PUT', { config: defaults, expectedRevision: 'initial' }, cookie))).status, 409);
      assert.equal(store.get(ESTIMATOR_KEY), before);
      const publicData = await (await estimatorAPI(request())).json();
      assert.deepEqual(publicData.config, edited);
      assert.equal('previous' in publicData, false);
    });
    await t.test('restore also publishes a version and failures never confirm a save', async () => {
      const response = await estimatorAPI(request('POST', { action: 'restore', expectedRevision: version }, cookie));
      assert.equal(response.status, 200);
      const data = await response.json(); version = data.revision;
      assert.deepEqual(data.config, defaults);
      assert.deepEqual(JSON.parse(store.get(ESTIMATOR_KEY)).previous.config, edited);
      const before = store.get(ESTIMATOR_KEY);
      outage = true;
      assert.equal((await estimatorAPI(request('PUT', { config: edited, expectedRevision: version }, cookie))).status, 503);
      assert.equal((await estimatorAPI(request())).status, 503);
      outage = false;
      assert.equal(store.get(ESTIMATOR_KEY), before);
    });
    await t.test('Redis compare-and-set catches an edit between read and write', async () => {
      race = true;
      assert.equal((await estimatorAPI(request('PUT', { config: edited, expectedRevision: version }, cookie))).status, 409);
      assert.equal(JSON.parse(store.get(ESTIMATOR_KEY)).revision, 'a-concurrent-publication');
      assert.deepEqual(JSON.parse(store.get(ESTIMATOR_KEY)).config, defaults);
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
  }
});
