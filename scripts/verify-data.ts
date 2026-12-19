import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';

/**
 * End-to-end verification with no external services.
 *
 * Runs the real schema, the real server modules and the real Express app
 * against Postgres compiled to WebAssembly (pglite), then talks to it over
 * HTTP. Covers: admin auth, session persistence across app instances, the
 * store data API, and the webhook signature rules.
 *
 * Usage: npm run db:verify
 */

// server.ts reads these at import time.
process.env['NODE_ENV'] = 'production'; // no vite middleware
process.env['VERCEL'] = '1'; // do not call listen() inside server.ts
process.env['ADMIN_EMAIL'] = 'admin@luster.test';
process.env['ADMIN_PASSWORD'] = 'a-long-admin-password';
process.env['META_APP_SECRET'] = 'test-app-secret';
process.env['APP_URL'] = 'http://127.0.0.1:3000';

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

interface CookieJar {
  cookie?: string;
}

async function main(): Promise<void> {
  const db = await PGlite.create();
  const { setDbExecutor, one, query } = await import('../server/db.ts');

  setDbExecutor({
    async query<T>(sql: string, params?: unknown[]) {
      const result = await db.query(sql, params as unknown[] | undefined);
      return {
        rows: result.rows as T[],
        rowCount: result.affectedRows ?? result.rows.length,
      };
    },
  });

  const auth = await import('../server/auth.ts');
  const meta = await import('../server/metaOAuth.ts');
  const seed = await import('../server/seedData.ts');
  const data = await import('../server/data.ts');

  console.log('schema');
  await db.exec(schema);
  await db.exec(schema); // every statement is create ... if not exists
  const tables = await db.query<{ table_name: string }>(
    `select table_name from information_schema.tables
      where table_schema = 'public' order by table_name`
  );
  const names = tables.rows.map((row) => row.table_name);
  for (const expected of [
    'activities', 'auth_sessions', 'conversations', 'customers', 'knowledge_entries',
    'messages', 'meta_sessions', 'notifications', 'oauth_states', 'order_items',
    'orders', 'product_prices', 'products', 'settings', 'users', 'webhook_events',
  ]) {
    check(`table ${expected}`, names.includes(expected));
  }
  check('schema is re-runnable', names.length === 16, `got ${names.length} tables`);
  const messageColumns = await db.query<{ column_name: string }>(
    `select column_name from information_schema.columns
      where table_name = 'messages' and column_name = 'attachment'`
  );
  check('messages.attachment exists', messageColumns.rows.length === 1);

  console.log('auth');
  const stored = await auth.hashPassword('correct horse battery');
  check('password verifies', await auth.verifyPassword('correct horse battery', stored));
  check('wrong password rejected', !(await auth.verifyPassword('wrong password', stored)));
  check('malformed hash rejected', !(await auth.verifyPassword('x', 'not-a-hash')));

  await auth.ensureAdminUser();
  await auth.ensureAdminUser();
  const users = await query<{ id: string; email: string }>('select id, email from users');
  check('exactly one admin user after two boots', users.rows.length === 1, `got ${users.rows.length}`);

  const admin = users.rows[0];
  if (!admin) throw new Error('admin user was not created');

  const session = await auth.createAuthSession(admin.id);
  check('session resolves to the user', (await auth.getSessionUser(session.token))?.email === admin.email);
  check('unknown token rejected', (await auth.getSessionUser('nope')) === null);
  const throwaway = await auth.createAuthSession(admin.id);
  await auth.destroySession(throwaway.token);
  check('destroyed session rejected', (await auth.getSessionUser(throwaway.token)) === null);

  console.log('meta oauth state + sessions');
  const state = await meta.createOAuthState();
  check('state consumes once with the right nonce', await meta.consumeOAuthState(state.state, state.nonce));
  check('state cannot be replayed', !(await meta.consumeOAuthState(state.state, state.nonce)));
  const second = await meta.createOAuthState();
  check('state rejected with the wrong nonce', !(await meta.consumeOAuthState(second.state, 'wrong-nonce')));

  await meta.saveMetaSession('sid-1', {
    userAccessToken: 'user-token',
    pages: [{ id: 'page-1', name: 'LUSTER', accessToken: 'page-token' }],
    groups: [],
    whatsappNumbers: [],
    selectedPageId: 'page-1',
  });
  const loaded = await meta.getMetaSession('sid-1');
  check('session round-trips through the database', loaded?.selectedPageId === 'page-1');
  check('session keeps its page token', loaded?.pages[0]?.accessToken === 'page-token');

  console.log('webhook signature');
  check('rejected when META_APP_SECRET is missing (fail closed)',
    !meta.verifyMetaWebhookSignature(Buffer.from('{}'), 'sha256=abc', undefined));
  check('rejected when the header is missing',
    !meta.verifyMetaWebhookSignature(Buffer.from('{}'), undefined, 'secret'));

  console.log('seed');
  const seeded = await seed.seedMockData();
  check('seed inserted products', seeded.seeded && seeded.counts['products'] === 4, JSON.stringify(seeded.counts));
  check('seed is idempotent', !(await seed.seedMockData()).seeded);
  check('seed inserted conversations', (seeded.counts['conversations'] ?? 0) >= 3);
  check('seed inserted orders', (seeded.counts['orders'] ?? 0) >= 2);

  const bootstrap = await data.getBootstrap();
  check('bootstrap returns 4 products', bootstrap.products.length === 4);
  check('bootstrap returns price matrices', bootstrap.priceMatrices.length === 4);
  check('bootstrap returns customers', bootstrap.customers.length === 5);
  check('bootstrap conversations carry messages',
    bootstrap.conversations.some((conversation) => conversation.messages.length > 0));
  check('bootstrap orders carry items',
    bootstrap.orders.every((order) => order.items.length > 0));
  const degreaser = bootstrap.priceMatrices.find((matrix) => matrix.productId === 'prod-degreaser');
  check('price matrix keeps EG retail for 4 لتر', degreaser?.bySize['4 لتر']?.EG?.retail === 390);
  check('settings are seeded', bootstrap.settings.aiAutoReplyEnabled === true);

  console.log('data API over HTTP');
  const { createApp } = await import('../server.ts');
  const app = await createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  process.env['APP_URL'] = base; // origin checks compare against this

  const jar: CookieJar = {};
  const call = async (
    method: string,
    pathname: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ): Promise<{ status: number; json: any; headers: Headers }> => {
    const headers: Record<string, string> = { ...extraHeaders };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (jar.cookie) headers['Cookie'] = jar.cookie;
    const response = await fetch(`${base}${pathname}`, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const setCookies = response.headers.getSetCookie?.() ?? [];
    const sessionCookie = setCookies.find((value) => value.startsWith('luster_session='));
    if (sessionCookie) jar.cookie = sessionCookie.split(';')[0];
    const text = await response.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: response.status, json, headers: response.headers };
  };

  const anonymous = await call('GET', '/api/bootstrap');
  check('bootstrap requires a session', anonymous.status === 401, `got ${anonymous.status}`);

  const wrongLogin = await call('POST', '/api/login', { email: 'admin@luster.test', password: 'nope' });
  check('wrong password rejected over HTTP', wrongLogin.status === 401);

  const login = await call('POST', '/api/login', { email: 'admin@luster.test', password: 'a-long-admin-password' });
  check('login succeeds', login.status === 200 && Boolean(jar.cookie), `got ${login.status}`);

  const authed = await call('GET', '/api/bootstrap');
  check('bootstrap works with a session', authed.status === 200);
  check('bootstrap over HTTP returns the catalogue', authed.json?.products?.length === 4);

  const conversationId = authed.json.conversations[0].id as string;
  const sent = await call('POST', `/api/conversations/${conversationId}/messages`, { text: 'اختبار من السكربت' });
  check('sending a message persists it', sent.status === 200);
  check('message is appended to the conversation',
    sent.json?.conversation?.messages?.some((message: { text: string }) => message.text === 'اختبار من السكربت'));
  check('human reply switches the conversation to human_active',
    sent.json?.conversation?.controlMode === 'human_active');

  const createdOrder = await call('POST', '/api/orders', {
    id: '2001',
    conversationId,
    productId: 'prod-degreaser',
    size: '4 لتر',
    quantity: 3,
    pricingTier: 'wholesale',
  });
  check('order creation works', createdOrder.status === 200 && createdOrder.json?.order?.id === '2001');
  check('new order starts pending approval', createdOrder.json?.order?.status === 'pending_approval');

  const approved = await call('POST', '/api/orders/2001/approve');
  check('order approval works', approved.status === 200 && approved.json?.order?.status === 'approved');
  check('approval records who decided', Boolean(approved.json?.order?.ownerDecisionBy));

  const rejectedNote = await call('POST', '/api/orders/2001/reject', {});
  check('rejection without a reason is refused', rejectedNote.status === 400);

  const priced = await call('PATCH', '/api/products/prod-degreaser/price', {
    size: '4 لتر',
    market: 'EG',
    tier: 'retail',
    price: 400,
  });
  check('price update works', priced.status === 200);
  check('price update is reflected', priced.json?.priceMatrix?.bySize['4 لتر']?.EG?.retail === 400);

  const newProduct = await call('POST', '/api/products', {
    id: 'prod-test',
    name: 'منتج اختبار',
    sku: 'TST-01',
    category: 'منظفات',
    description: 'وصف',
    sizes: ['1 لتر'],
    availability: 'available',
  });
  check('product creation works', newProduct.status === 200 && newProduct.json?.product?.id === 'prod-test');

  const toggled = await call('PATCH', '/api/knowledge/kb-1/toggle');
  check('knowledge toggle works', toggled.status === 200 && toggled.json?.entry?.active === false);

  const settingsPatch = await call('PATCH', '/api/settings', { aiAutoReplyEnabled: false });
  check('settings update works', settingsPatch.status === 200 && settingsPatch.json?.settings?.aiAutoReplyEnabled === false);

  const forged = await call('POST', '/api/webhooks/meta', { object: 'page', entry: [] });
  check('unsigned webhook rejected over HTTP', forged.status === 403, `got ${forged.status}`);

  const payload = JSON.stringify({
    object: 'page',
    entry: [{ id: 'page-1', messaging: [{ sender: { id: 'psid-9' }, recipient: { id: 'page-1' }, message: { mid: 'mid-9', text: 'رسالة موقعة' } }] }],
  });
  const signature = 'sha256=' + crypto.createHmac('sha256', 'test-app-secret').update(Buffer.from(payload)).digest('hex');
  const signed = await call('POST', '/api/webhooks/meta', payload, { 'x-hub-signature-256': signature });
  check('signed webhook accepted', signed.status === 200, `got ${signed.status}`);
  const storedEvents = await meta.getRecordedWebhookEvents();
  check('signed webhook stored once', storedEvents.filter((event) => event.id === 'mid-9').length === 1);
  check('duplicate delivery is deduped', await (async () => {
    await meta.recordWebhookEvent({ id: 'mid-9', channel: 'facebook', senderId: 'psid-9', senderName: 'x', text: 'y', timestamp: '00:00', recipientId: 'page-1' });
    return (await meta.getRecordedWebhookEvents()).filter((event) => event.id === 'mid-9').length === 1;
  })());

  // A second app instance shares nothing in memory; the cookie must still work
  // because sessions live in Postgres. This is what makes Vercel safe.
  const secondApp = await createApp();
  const secondServer = secondApp.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => secondServer.once('listening', () => resolve()));
  const secondPort = (secondServer.address() as AddressInfo).port;
  const secondResponse = await fetch(`http://127.0.0.1:${secondPort}/api/bootstrap`, {
    headers: { Cookie: jar.cookie ?? '' },
  });
  check('session works on a second instance', secondResponse.status === 200, `got ${secondResponse.status}`);
  secondServer.close();

  const logout = await call('POST', '/api/logout');
  check('logout succeeds', logout.status === 200);
  const afterLogout = await call('GET', '/api/bootstrap');
  check('session is gone after logout', afterLogout.status === 401, `got ${afterLogout.status}`);

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll checks passed.');
}

await main();
