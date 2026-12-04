import { DEFAULT_PHONES, validatePhones } from '../src/data/phones.mjs';
import { DEFAULT_EMAILS, validateEmails } from '../src/data/emails.mjs';

export const CONTACT_KEY = 'colcranes:phones:v1';

function storageCredentials() {
  // Keep each URL/token pair together; never substitute the read-only token.
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    return { url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN };
  }
  return { url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN };
}

export function storageConfigured() {
  const { url, token } = storageCredentials();
  return Boolean(url && token);
}

export async function redis(...command) {
  if (!storageConfigured()) throw new Error('Almacenamiento no configurado.');
  const { url, token } = storageCredentials();
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Almacenamiento no disponible.');
  const result = await response.json();
  if (result.error) throw new Error('Error de almacenamiento.');
  return result.result;
}

export async function readPhones() {
  if (!storageConfigured()) return { phones: DEFAULT_PHONES, emails: DEFAULT_EMAILS, updatedAt: null, configured: false };
  const stored = await redis('GET', CONTACT_KEY);
  if (!stored) return { phones: DEFAULT_PHONES, emails: DEFAULT_EMAILS, updatedAt: null, configured: true };
  const data = JSON.parse(stored);
  // Existing phone-only records remain valid, without overwriting them on read.
  return { phones: validatePhones(data.phones), emails: data.emails === undefined ? DEFAULT_EMAILS : validateEmails(data.emails), updatedAt: data.updatedAt, configured: true };
}

export async function writePhones(phones, emails) {
  // Older clients saving only phones must preserve any previously saved emails.
  const current = phones === undefined || emails === undefined ? await readPhones() : null;
  const data = { phones: validatePhones(phones ?? current.phones), emails: validateEmails(emails ?? current.emails), updatedAt: new Date().toISOString() };
  await redis('SET', CONTACT_KEY, JSON.stringify(data));
  return { ...data, configured: true };
}
