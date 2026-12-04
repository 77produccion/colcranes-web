import { authenticated, sameOrigin } from './contact-auth.mjs';
import { readEstimator, publishEstimator } from './estimator-store.mjs';
import { validateEstimatorConfig } from '../src/data/estimator-config.mjs';
import { readJSONBody } from './contact-api.mjs';

const json = (data, status = 200, extra = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });
function publicRecord(record) {
  return { config: record.config, revision: record.revision, updatedAt: record.updatedAt, configured: record.configured, hasPrevious: Boolean(record.previous) };
}

export async function estimatorAPI(request) {
  try {
    if (request.method === 'GET') return json(publicRecord(await readEstimator()));
    if (!['PUT', 'POST'].includes(request.method)) return json({ error: 'Método no permitido.' }, 405, { Allow: 'GET, PUT, POST' });
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    if (!authenticated(request)) return json({ error: 'Inicie sesión de nuevo para publicar.' }, 401);
    let data;
    try {
      data = await readJSONBody(request, 16384);
      if (typeof data.expectedRevision !== 'string' || data.expectedRevision.length > 80) throw new Error('Falta la versión publicada.');
      const allowed = request.method === 'PUT' ? ['config', 'expectedRevision'] : ['action', 'expectedRevision'];
      if (Object.keys(data).some(key => !allowed.includes(key))) throw new Error('Campos no permitidos.');
      if (request.method === 'PUT') data.config = validateEstimatorConfig(data.config);
      else if (data.action !== 'restore') throw new Error('Acción no permitida.');
    } catch { return json({ error: 'Revise los valores del estimador y vuelva a intentarlo.' }, 400); }
    const current = await readEstimator();
    if (request.method === 'POST' && !current.previous) return json({ error: 'No hay una versión anterior para recuperar.' }, 400);
    const record = await publishEstimator(data.config, data.expectedRevision, request.method === 'POST');
    if (!record) return json({ error: 'Otra sesión publicó cambios. Recargue los valores publicados antes de volver a guardar.' }, 409);
    return json(publicRecord(record));
  } catch { return json({ error: 'No se pudo confirmar la publicación. Compruebe los valores publicados antes de volver a intentarlo.' }, 503); }
}
