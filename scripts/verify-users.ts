/**
 * Local end-to-end check of panel users on a real Postgres (pglite): login,
 * create, duplicate, weak password, role guards, delete, last-admin guard, the
 * Meta authorize URL scopes, and the webhook verification handshake.
 *
 * Usage: npx tsx scripts/verify-users.ts   (listens on 127.0.0.1:4599)
 */
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

process.env['NODE_ENV'] = 'production';
process.env['ADMIN_EMAIL'] = 'admin@test.local';
process.env['ADMIN_PASSWORD'] = 'admin-password-123';
process.env['SESSION_SECRET'] = 'x'.repeat(40);
process.env['META_APP_ID'] = '1234567890';
process.env['META_APP_SECRET'] = 'app-secret';
process.env['META_WEBHOOK_VERIFY_TOKEN'] = 'verify-token';
process.env['PORT'] = '4599';
process.env['APP_URL'] = 'http://127.0.0.1:4599';
delete process.env['VERCEL'];

const db = await PGlite.create();
const { setDbExecutor } = await import('../server/db.ts');
setDbExecutor({
  async query<T>(sql: string, params?: unknown[]) {
    const result = await db.query(sql, params as unknown[] | undefined);
    return { rows: result.rows as T[], rowCount: result.affectedRows ?? result.rows.length };
  },
});
await db.exec(fs.readFileSync('server/schema.sql', 'utf8'));

const { ensureAdminUser } = await import('../server/auth.ts');
await ensureAdminUser();
const { createApp } = await import('../server.ts');
await createApp();
console.log('LOCAL_READY');
