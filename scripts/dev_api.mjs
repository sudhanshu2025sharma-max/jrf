import http from 'http';
import { createServer as createViteServer } from 'vite';

const PORT = 3001;

async function start() {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://localhost:${PORT}`);
      const route = url.pathname.replace(/^\/api\//, '').replace(/\/+$/, '');
      const allowed = ['health', 'papers', 'questions', 'attempts', 'analytics', 'keys', 'bookmarks', 'tutor', 'todos', 'topics'];
      if (!allowed.includes(route)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'Not found' }));
        return;
      }

      const chunks = [];
      for await (const ch of req) chunks.push(ch);
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let parsedBody = undefined;
      if (rawBody) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          parsedBody = rawBody;
        }
      }

      const query = {};
      for (const [k, v] of url.searchParams.entries()) {
        query[k] = v;
      }

      const vReq = Object.assign(req, { query, body: parsedBody });
      const vRes = Object.assign(res, {
        status(code) {
          res.statusCode = code;
          return vRes;
        },
        json(payload) {
          if (!res.headersSent) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
          }
          res.end(JSON.stringify(payload));
          return vRes;
        },
      });

      const mod = await vite.ssrLoadModule(`/api/${route}.ts`);
      await mod.default(vReq, vRes);
    } catch (err) {
      console.error('[dev_api]', err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }));
    }
  });

  server.listen(PORT, () => {
    console.log(`Local API server listening on http://localhost:${PORT}`);
  });
}

start();
