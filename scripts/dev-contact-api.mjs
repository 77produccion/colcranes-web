import { Readable } from 'node:stream';
import { phonesAPI, sessionAPI } from '../server/contact-api.mjs';
import { estimatorAPI } from '../server/estimator-api.mjs';

// The same handlers as Vercel, available locally with `astro dev`.
export default function contactAPIPlugin() {
  return {
    name: 'colcranes-contact-api',
    configureServer(server) {
      try { process.loadEnvFile('.env'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0];
        const handler = path === '/api/phones' ? phonesAPI : path === '/api/admin/session' ? sessionAPI : path === '/api/estimator' ? estimatorAPI : null;
        if (!handler) return next();
        try {
          const request = new Request(`http://${req.headers.host}${req.url}`, {
            method: req.method, headers: req.headers,
            ...(!['GET', 'HEAD'].includes(req.method) ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
          });
          const response = await handler(request);
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch { res.writeHead(500); res.end('API no disponible'); }
      });
    },
  };
}
