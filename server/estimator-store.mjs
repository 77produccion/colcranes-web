import { randomUUID } from 'node:crypto';
import { redis, storageConfigured } from './contact-store.mjs';
import { DEFAULT_ESTIMATOR_CONFIG, validateEstimatorConfig } from '../src/data/estimator-config.mjs';

export const ESTIMATOR_KEY = 'colcranes:estimator:v1';
const baseline = () => ({ config: structuredClone(DEFAULT_ESTIMATOR_CONFIG), revision: 'initial', updatedAt: null, previous: null });

export async function readEstimator() {
  if (!storageConfigured()) return { ...baseline(), configured: false };
  const raw = await redis('GET', ESTIMATOR_KEY);
  if (!raw) return { ...baseline(), configured: true };
  const record = JSON.parse(raw);
  return { config: validateEstimatorConfig(record.config), revision: record.revision, updatedAt: record.updatedAt, previous: record.previous, configured: true };
}

export async function publishEstimator(config, expectedRevision, restore = false) {
  const current = await readEstimator();
  if (current.revision !== expectedRevision) return null;
  if (restore && !current.previous) throw new Error('No existe una versión anterior.');
  const record = {
    config: validateEstimatorConfig(restore ? current.previous.config : config),
    revision: randomUUID(), updatedAt: new Date().toISOString(),
    previous: { config: current.config, revision: current.revision, updatedAt: current.updatedAt },
  };
  // Compare-and-set in Redis: a second editor cannot overwrite a newer publication.
  const script = "local raw=redis.call('GET',KEYS[1]); local revision='initial'; if raw then revision=cjson.decode(raw).revision end; if revision~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2]); return 1";
  const written = await redis('EVAL', script, 1, ESTIMATOR_KEY, expectedRevision, JSON.stringify(record));
  return Number(written) === 1 ? { ...record, configured: true } : null;
}
