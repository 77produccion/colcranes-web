import { adminConfigured, authenticated, loginAllowed, passwordMatches, sameOrigin, sessionCookie } from './contact-auth.mjs';
import { readPhones, writePhones } from './contact-store.mjs';
import { validatePhones } from '../src/data/phones.mjs';
import { validateEmails } from '../src/data/emails.mjs';

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: {
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers,
  } });
}

export async function readJSONBody(request, limit = 4096) {
  if (Number(request.headers.get('content-length')) > limit) throw new Error('Solicitud demasiado grande.');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Faltan datos.');
  let size = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new Error('Solicitud demasiado grande.'); }
    chunks.push(Buffer.from(value));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function phonesAPI(request) {
  try {
    if (request.method === 'GET') return json(await readPhones());
    if (request.method !== 'PUT') return json({ error: 'Método no permitido.' }, 405, { Allow: 'GET, PUT' });
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    if (!authenticated(request)) return json({ error: 'Inicie sesión de nuevo para guardar.' }, 401);
    let phones;
    let emails;
    try {
      const data = await readJSONBody(request);
      if (Object.keys(data).some(key => !['phones', 'emails'].includes(key))) throw new Error('Campos no permitidos.');
      if (data.phones === undefined && data.emails === undefined) throw new Error('Faltan contactos.');
      if (data.phones !== undefined) phones = validatePhones(data.phones);
      if (data.emails !== undefined) emails = validateEmails(data.emails);
    }
    catch { return json({ error: 'Revise los teléfonos y correos: use números internacionales y una dirección válida por campo.' }, 400); }
    return json(await writePhones(phones, emails));
  } catch {
    return json({ error: 'No se pudo acceder al almacenamiento. Inténtelo de nuevo; no se ha confirmado ningún cambio.' }, 503);
  }
}

export async function sessionAPI(request) {
  try {
    if (request.method === 'GET') return json({ authenticated: authenticated(request), configured: adminConfigured() });
    if (!['POST', 'DELETE'].includes(request.method)) return json({ error: 'Método no permitido.' }, 405, { Allow: 'GET, POST, DELETE' });
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    if (request.method === 'DELETE') return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(request, true) });
    if (!adminConfigured()) return json({ error: 'El administrador debe configurar el acceso y el almacenamiento en Vercel.' }, 503);
    if (!await loginAllowed(request)) return json({ error: 'Demasiados intentos. Espere 15 minutos antes de volver a intentar.' }, 429, { 'Retry-After': '900' });
    let password;
    try { password = (await readJSONBody(request)).password; }
    catch { return json({ error: 'Solicitud no válida.' }, 400); }
    if (!passwordMatches(password)) return json({ error: 'Contraseña incorrecta.' }, 401);
    return json({ authenticated: true }, 200, { 'Set-Cookie': sessionCookie(request) });
  } catch {
    return json({ error: 'Acceso temporalmente no disponible. Inténtelo de nuevo.' }, 503);
  }
}
