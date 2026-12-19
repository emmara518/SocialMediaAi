import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { setDbExecutor, one, query } from '../server/db.ts';
import {
  createAuthSession,
  destroySession,
  ensureAdminUser,
  getSessionUser,
  hashPassword,
  verifyPassword,
} from '../server/auth.ts';
import {
  consumeOAuthState,
  createOAuthState,
  deleteMetaSession,
  getMetaSession,
  getRecordedWebhookEvents,
  recordWebhookEvent,
  saveMetaSession,
  verifyMetaWebhookSignature,
} from '../server/metaOAuth.ts';

/**
 * Runs the real schema and the real server modules against Postgres compiled to
 * WebAssembly (pglite). No external database needed, so this works in CI and on
 * a laptop before DATABASE_URL exists.
 *
 * Usage: npm run db:verify
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const schema = fs.readFileSync(path.join(here, '..', 'server', 'schema.sql'), 'utf8');

let failures = 0;
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    console.log(`  PASS  ${name}`);
    return;
  }
  failures += 1;
  console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
}

const EXPECTED_TABLES = [
  'activities',
  'auth_sessions',
  'conversations',
  'customers',
  'knowledge_entries',
  'messages',
  'meta_sessions',
  'notifications',
  'oauth_states',
  'order_items',
  'orders',
  'product_prices',
  'products',
  'settings',
  'users',
  'webhook_events',
];

async function main(): Promise<void> {
  const db = await PGlite.create();

  setDbExecutor({
    async query<T>(sql: string, params?: unknown[]) {
      const result = await db.query(sql, params as unknown[] | undefined);
      return {
        rows: result.rows as T[],
        rowCount: result.affectedRows ?? result.rows.length,
      };
    },
  });

  console.log('schema');
  await db.exec(schema);
  await db.exec(schema); // idempotent: every statement is create ... if not exists
  const tables = await db.query<{ table_name: string }>(
    `select table_name from information_schema.tables
      where table_schema = 'public' order by table_name`
  );
  const names = tables.rows.map((row) => row.table_name);
  for (const expected of EXPECTED_TABLES) {
    check(`table ${expected}`, names.includes(expected));
  }
  check('schema is re-runnable', names.length === EXPECTED_TABLES.length, `got ${names.length} tables`);

  console.log('auth');
  const stored = await hashPassword('correct horse battery');
  check('password verifies', await verifyPassword('correct horse battery', stored));
  check('wrong password rejected', !(await verifyPassword('wrong password', stored)));
  check('malformed hash rejected', !(await verifyPassword('x', 'not-a-hash')));

  process.env['ADMIN_EMAIL'] = 'admin@luster.test';
  process.env['ADMIN_PASSWORD'] = 'a-long-admin-password';
  await ensureAdminUser();
  await ensureAdminUser(); // must not duplicate or throw on a second boot
  const users = await query<{ id: string; email: string }>('select id, email from users');
  check('exactly one admin user after two boots', users.rows.length === 1, `got ${users.rows.length}`);

  const admin = users.rows[0];
  if (!admin) throw new Error('admin user was not created');

  const session = await createAuthSession(admin.id);
  check('session resolves to the user', (await getSessionUser(session.token))?.email === admin.email);
  check('unknown token rejected', (await getSessionUser('nope')) === null);
  await destroySession(session.token);
  check('destroyed session rejected', (await getSessionUser(session.token)) === null);

  console.log('meta oauth state');
  const state = await createOAuthState();
  check('state consumes once with the right nonce', await consumeOAuthState(state.state, state.nonce));
  check('state cannot be replayed', !(await consumeOAuthState(state.state, state.nonce)));

  const second = await createOAuthState();
  check('state rejected with the wrong nonce', !(await consumeOAuthState(second.state, 'wrong-nonce')));

  console.log('meta session');
  await saveMetaSession('sid-1', {
    userAccessToken: 'user-token',
    pages: [{ id: 'page-1', name: 'LUSTER', accessToken: 'page-token' }],
    groups: [],
    whatsappNumbers: [],
    selectedPageId: 'page-1',
  });
  const loaded = await getMetaSession('sid-1');
  check('session round-trips through the database', loaded?.selectedPageId === 'page-1');
  check('session keeps its page token', loaded?.pages[0]?.accessToken === 'page-token');
  await deleteMetaSession('sid-1');
  check('deleted session is gone', (await getMetaSession('sid-1')) === null);

  console.log('webhook');
  check(
    'signature rejected when META_APP_SECRET is missing (fail closed)',
    !verifyMetaWebhookSignature(Buffer.from('{}'), 'sha256=abc', undefined)
  );
  check(
    'signature rejected when the header is missing',
    !verifyMetaWebhookSignature(Buffer.from('{}'), undefined, 'secret')
  );

  await recordWebhookEvent({
    id: 'mid-1',
    channel: 'facebook',
    senderId: 'psid-1',
    senderName: 'عميل',
    text: 'بكام المزيل؟',
    timestamp: '03:19',
    recipientId: 'page-1',
  });
  await recordWebhookEvent({
    id: 'mid-1',
    channel: 'facebook',
    senderId: 'psid-1',
    senderName: 'عميل',
    text: 'بكام المزيل؟',
    timestamp: '03:19',
    recipientId: 'page-1',
  });
  const events = await getRecordedWebhookEvents();
  check('duplicate webhook delivery stored once', events.length === 1, `got ${events.length}`);
  check('webhook event body round-trips', events[0]?.text === 'بكام المزيل؟');

  const expired = await one<{ count: string }>(
    `select count(*)::text as count from meta_sessions where expires_at <= now()`
  );
  check('no expired meta sessions left behind', expired?.count === '0');

  await db.close();

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll checks passed.');
}

await main();
