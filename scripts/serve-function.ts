import http from 'node:http';

/**
 * Runs the Vercel serverless entry (api/index.ts) behind a plain HTTP server,
 * the closest local approximation of how Vercel invokes it: one exported
 * handler, no listen() inside the app, all state in Postgres.
 *
 * Usage: DATABASE_URL=... PORT=4180 npx tsx scripts/serve-function.ts
 */

process.env['VERCEL'] = '1';
process.env['NODE_ENV'] = 'production';
process.env['SESSION_SECRET'] = process.env['SESSION_SECRET'] || 'function-test-session-secret';
process.env['ADMIN_EMAIL'] = process.env['ADMIN_EMAIL'] || 'admin@luster.test';
process.env['ADMIN_PASSWORD'] = process.env['ADMIN_PASSWORD'] || 'function-test-password';

const { default: handler } = await import('../api/index.ts');
const port = Number(process.env['PORT'] || 4180);

http
  .createServer((req, res) => {
    Promise.resolve(handler(req as never, res as never)).catch((error: unknown) => {
      console.error('[function]', error);
      res.statusCode = 500;
      res.end(JSON.stringify({ error: 'function crashed' }));
    });
  })
  .listen(port, '127.0.0.1', () => console.log(`function listening on ${port}`));
