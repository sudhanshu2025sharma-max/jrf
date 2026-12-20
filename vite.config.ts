import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function localApiPlugin(): Plugin {
  return {
    name: 'netforge-local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/')) return next();
        try {
          const url = new URL(req.url, 'http://localhost:5173');
          const route = url.pathname.replace(/^\/api\//, '').replace(/\/+$/, '');
          const allowed = ['health', 'papers', 'questions', 'attempts', 'analytics', 'keys', 'bookmarks', 'tutor', 'todos', 'topics'];
          if (!allowed.includes(route)) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Not found' }));
            return;
          }

          const chunks: Buffer[] = [];
          for await (const ch of req) {
            chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
          }
          const rawBody = Buffer.concat(chunks).toString('utf8');
          let parsedBody: unknown = undefined;
          if (rawBody) {
            try {
              parsedBody = JSON.parse(rawBody);
            } catch {
              parsedBody = rawBody;
            }
          }

          const query: Record<string, string> = {};
          for (const [k, v] of url.searchParams.entries()) {
            query[k] = v;
          }

          const vReq = Object.assign(req, { query, body: parsedBody });
          const vRes = Object.assign(res, {
            status(code: number) {
              res.statusCode = code;
              return vRes;
            },
            json(payload: unknown) {
              if (!res.headersSent) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
              }
              res.end(JSON.stringify(payload));
              return vRes;
            },
          });

          const mod = await server.ssrLoadModule(`/api/${route}.ts`);
          await mod.default(vReq, vRes);
        } catch (err) {
          console.error('[vite-api]', err);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Internal API error' }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localApiPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    watch: {
      ignored: ['**/dist/**', '**/db/**', '**/raw_cache/**'],
    },
  },
});
