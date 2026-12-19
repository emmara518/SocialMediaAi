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
process.env['SESSION_SECRET'] = 'test-session-secret-1234567890';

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
    'messages', 'meta_connections', 'meta_sessions', 'notifications', 'oauth_states', 'order_items',
    'product_costs', 'competitor_prices', 'carrier_rates', 'goals', 'strategist_reports',
    'strategist_plans', 'strategist_chat_messages',
    'orders', 'product_prices', 'products', 'settings', 'users', 'webhook_events',
  ]) {
    check(`table ${expected}`, names.includes(expected));
  }
  check('schema is re-runnable', names.length === 24, `got ${names.length} tables`);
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

  // Boot must never rotate an existing password: a redeploy would otherwise
  // silently lock out whoever holds the panel login.
  const beforeBoot = await query<{ password_hash: string }>('select password_hash from users where email = $1', ['admin@luster.test']);
  const originalPassword = process.env['ADMIN_PASSWORD'];
  process.env['ADMIN_PASSWORD'] = 'a-different-password-entirely';
  await auth.ensureAdminUser();
  const afterBoot = await query<{ password_hash: string }>('select password_hash from users where email = $1', ['admin@luster.test']);
  check(
    'a boot with a different ADMIN_PASSWORD leaves the stored password alone',
    beforeBoot.rows[0]?.password_hash === afterBoot.rows[0]?.password_hash
  );
  check(
    'the original password still verifies after that boot',
    await auth.verifyPassword('a-long-admin-password', afterBoot.rows[0]?.password_hash ?? '')
  );
  process.env['ADMIN_PASSWORD'] = originalPassword;

  await auth.setAdminPassword('admin@luster.test', 'explicitly-changed-password');
  const afterExplicit = await query<{ password_hash: string }>('select password_hash from users where email = $1', ['admin@luster.test']);
  check(
    'the explicit command changes the password',
    await auth.verifyPassword('explicitly-changed-password', afterExplicit.rows[0]?.password_hash ?? '')
  );
  await auth.setAdminPassword('admin@luster.test', 'a-long-admin-password');
  let unknownAdminRefused = false;
  try {
    await auth.setAdminPassword('nobody@luster.test', 'a-long-admin-password');
  } catch {
    unknownAdminRefused = true;
  }
  check('the explicit command refuses an unknown admin', unknownAdminRefused);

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

  console.log('strategist metrics (deterministic, no LLM)');
  const metrics = await import('../server/strategist/metrics.ts');

  // Fixed dataset, hand-computed expectations (spec acceptance test 1).
  await query(
    `insert into customers (id, name, phone, market, segment) values ('cust-m', 'عميل قياس', '', 'EG', 'retail')
     on conflict (id) do nothing`
  );
  const insertOrder = async (
    id: string,
    overrides: {
      payment: string;
      cod: string;
      shippingCost: number;
      units: number;
      unitCost: number | null;
    }
  ) => {
    await query(
      `insert into orders (id, status, customer_id, market, pricing_tier, payment_method, cod_status,
                           goods_total, discount_amount, shipping_charged, shipping_cost, cod_fee,
                           order_total, created_at, delivered_at)
       values ($1, 'delivered', 'cust-m', 'EG', 'retail', $2, $3, $4, 0, 50, $5, 10, $6, '2020-01-15T10:00:00Z', '2020-01-16T10:00:00Z')`,
      [id, overrides.payment, overrides.cod, overrides.units * 100, overrides.shippingCost, overrides.units * 100 + 50]
    );
    await query(
      `insert into order_items (order_id, position, product_id, product_name, product_image, size, quantity, unit_price, unit_cost)
       values ($1, 0, 'prod-degreaser', 'مزيل الدهون', '', '1 لتر', $2, 100, $3)`,
      [id, overrides.units, overrides.unitCost]
    );
  };

  // 12 collected + 4 refused: big enough for every sample gate.
  for (let i = 1; i <= 12; i += 1) {
    await insertOrder(`m-${i}`, { payment: 'cod', cod: 'collected', shippingCost: 80, units: 10, unitCost: 60 });
  }
  for (let i = 1; i <= 4; i += 1) {
    await insertOrder(`m-r${i}`, { payment: 'cod', cod: 'refused', shippingCost: 80, units: 10, unitCost: 60 });
  }

  const computed = await metrics.computeMetrics({
    market: 'EG',
    from: new Date('2020-01-01T00:00:00Z'),
    to: new Date('2020-02-01T00:00:00Z'),
  });
  const f = computed.facts;
  check('collected revenue matches the hand calculation', f['m_revenue']?.value === 12600, `got ${f['m_revenue']?.value}`);
  check('AOV matches', f['m_aov']?.value === 1050, `got ${f['m_aov']?.value}`);
  check('COGS matches', f['m_gross_margin']?.inputs.includes('cogs:7200'), JSON.stringify(f['m_gross_margin']?.inputs));
  check('gross margin matches', f['m_gross_margin']?.value === 4320, `got ${f['m_gross_margin']?.value}`);
  check('margin percentage matches', f['m_gross_margin_pct']?.value === 0.3429, `got ${f['m_gross_margin_pct']?.value}`);
  check('committed revenue excludes collected orders', f['m_committed_revenue']?.value === 0);
  check('shipping leak matches', f['m_shipping_leak']?.value === 360, `got ${f['m_shipping_leak']?.value}`);
  check('refusal rate matches', f['m_refusal_rate']?.value === 0.25, `got ${f['m_refusal_rate']?.value}`);
  check('refusal cost counts both legs', f['m_refusal_cost']?.value === 640, `got ${f['m_refusal_cost']?.value}`);
  check('no conversations in this window hides conversion', f['m_conversation_conversion']?.available === false);

  // Coverage gate: strip costs from 30% of the units -> margin must be
  // unavailable with a reason, never zero (spec acceptance test 3).
  await query(`update order_items set unit_cost = null where order_id in ('m-1', 'm-2', 'm-3', 'm-4', 'm-5')`);
  const gated = await metrics.computeMetrics({
    market: 'EG',
    from: new Date('2020-01-01T00:00:00Z'),
    to: new Date('2020-02-01T00:00:00Z'),
  });
  check('margin is hidden when cost coverage is too low', gated.facts['m_gross_margin']?.available === false);
  check(
    'the hidden margin says why',
    String(gated.facts['m_gross_margin']?.unavailableReason).includes('٪'),
    String(gated.facts['m_gross_margin']?.unavailableReason)
  );
  check('data quality drops with missing costs', (gated.dataQuality.score ?? 100) < 100);

  // Small sample: 6 COD orders -> the rate is hidden, not estimated.
  await query(`delete from order_items where order_id like 'm-%'`);
  await query(`delete from orders where id like 'm-%'`);
  for (let i = 1; i <= 6; i += 1) {
    await insertOrder(`m-s${i}`, { payment: 'cod', cod: i === 1 ? 'refused' : 'collected', shippingCost: 50, units: 1, unitCost: 40 });
  }
  const small = await metrics.computeMetrics({
    market: 'EG',
    from: new Date('2020-01-01T00:00:00Z'),
    to: new Date('2020-02-01T00:00:00Z'),
  });
  check(
    'a small sample hides the refusal rate',
    small.facts['m_refusal_rate']?.available === false &&
      String(small.facts['m_refusal_rate']?.unavailableReason).includes('6'),
    JSON.stringify(small.facts['m_refusal_rate'])
  );

  console.log('strategist rules (deterministic findings)');
  const rules = await import('../server/strategist/rules.ts');
  const findings = rules.evaluateRules(computed.facts, 'EG');
  check(
    'the shipping rule fires with the computed leak',
    findings.some(
      (finding) => finding.ruleId === 'margin_leak_shipping' && finding.expectedImpact?.value === 360
    ),
    JSON.stringify(findings.map((finding) => finding.ruleId))
  );
  check('every finding carries an action', findings.every((finding) => finding.action.length > 0));
  check('findings are capped at five', findings.length <= 5, `got ${findings.length}`);
  check(
    'a recommendation without a number is not shipped as an impact',
    findings.every((finding) => !finding.expectedImpact || Number.isFinite(finding.expectedImpact.value))
  );

  const gatedFindings = rules.evaluateRules(small.facts, 'EG');
  check(
    'a metric behind its sample gate produces no finding',
    !gatedFindings.some((finding) => finding.ruleId === 'cod_refusal_spike'),
    JSON.stringify(gatedFindings.map((finding) => finding.ruleId))
  );
  check(
    'a metric behind its sample gate produces no price-objection finding',
    !gatedFindings.some((finding) => finding.ruleId === 'price_objection_dominant')
  );

  console.log('every rule fires when its own condition holds');
  type Fixture = Array<[string, number, string?]>;
  const factsFor = (entries: Fixture): Record<string, never> =>
    Object.fromEntries(
      entries.map(([id, factValue, unit]) => [
        id,
        {
          id,
          label: id,
          value: factValue,
          unit: unit ?? 'pct',
          available: true,
          coverage: 1,
          inputs: [],
          source: 'test',
        },
      ])
    ) as Record<string, never>;

  const ruleCases: Array<{
    ruleId: string;
    fires: Fixture;
    quiet: Fixture;
  }> = [
    {
      ruleId: 'coverage_low',
      fires: [['m_data_quality', 40]],
      quiet: [['m_data_quality', 80]],
    },
    {
      ruleId: 'price_objection_dominant',
      fires: [
        ['m_price_objection_share', 0.5],
        ['m_lost_value', 10000, 'EGP'],
        ['m_aov', 800, 'EGP'],
      ],
      quiet: [
        ['m_price_objection_share', 0.2],
        ['m_lost_value', 10000, 'EGP'],
        ['m_aov', 800, 'EGP'],
      ],
    },
    {
      ruleId: 'margin_leak_shipping',
      fires: [
        ['m_shipping_leak', 500, 'EGP'],
        ['m_shipping_charged', 100, 'EGP'],
        ['m_shipping_cost', 600, 'EGP'],
      ],
      quiet: [
        ['m_shipping_leak', 0, 'EGP'],
        ['m_shipping_share', 0.1],
      ],
    },
    {
      ruleId: 'cod_refusal_spike',
      fires: [
        ['m_refusal_rate', 0.25],
        ['m_refusal_cost', 1000, 'EGP'],
      ],
      quiet: [
        ['m_refusal_rate', 0.12],
        ['m_refusal_cost', 1000, 'EGP'],
      ],
    },
    {
      ruleId: 'slow_first_response',
      fires: [
        ['m_first_response_median', 45, 'minutes'],
        ['m_first_response_p90', 120, 'minutes'],
      ],
      quiet: [['m_first_response_median', 10, 'minutes']],
    },
    {
      ruleId: 'approval_latency',
      fires: [['m_approval_latency', 1.5, 'days']],
      quiet: [['m_approval_latency', 0.1, 'days']],
    },
    {
      ruleId: 'hero_sku_low_margin',
      fires: [
        ['m_hero_sku_share', 0.4],
        ['m_hero_sku_margin', 0.2],
        ['m_gross_margin_pct', 0.35],
        ['m_revenue', 50000, 'EGP'],
      ],
      quiet: [
        ['m_hero_sku_share', 0.4],
        ['m_hero_sku_margin', 0.5],
        ['m_gross_margin_pct', 0.35],
        ['m_revenue', 50000, 'EGP'],
      ],
    },
    {
      ruleId: 'stockout_loss',
      fires: [['m_stockout_loss', 1500, 'EGP']],
      quiet: [['m_stockout_loss', 0, 'EGP']],
    },
  ];

  const allRuleIds = rules.RULE_THRESHOLDS.map((rule: { ruleId: string }) => rule.ruleId);
  check(
    'the rule catalogue covers every rule the engine evaluates',
    allRuleIds.length === 8 && new Set(allRuleIds).size === 8,
    allRuleIds.join(',')
  );

  for (const ruleCase of ruleCases) {
    const fired = rules.evaluateRules(factsFor(ruleCase.fires), 'EG');
    check(
      `${ruleCase.ruleId} fires when its condition holds`,
      fired.some((finding: { ruleId: string }) => finding.ruleId === ruleCase.ruleId),
      fired.map((finding: { ruleId: string }) => finding.ruleId).join(',')
    );
    const quiet = rules.evaluateRules(factsFor(ruleCase.quiet), 'EG');
    check(
      `${ruleCase.ruleId} stays quiet below its threshold`,
      !quiet.some((finding: { ruleId: string }) => finding.ruleId === ruleCase.ruleId),
      quiet.map((finding: { ruleId: string }) => finding.ruleId).join(',')
    );
  }

  console.log('strategist report, comparison and plan over HTTP');
  const reportResponse = await call('POST', '/api/strategist/report', {
    market: 'EG',
    mode: 'market_analysis',
  });
  check('a report is generated', reportResponse.status === 200 && Boolean(reportResponse.json?.report?.reportId));
  const report = reportResponse.json?.report;
  check('the report is stored with an engine version', report?.engine?.rulesVersion === 'r1');
  check('the report carries a facts hash', String(report?.engine?.factsHash).startsWith('sha256:'));

  // Assumptions and data quality must be readable before any number.
  const keys = Object.keys(report ?? {});
  const assumptionsIndex = keys.indexOf('assumptions');
  const factsIndex = keys.indexOf('facts');
  check(
    'assumptions appear before the facts in the report object',
    assumptionsIndex >= 0 && factsIndex >= 0 && assumptionsIndex < factsIndex,
    keys.join(',')
  );
  check('the report names what it cannot measure', Array.isArray(report?.unknowns) && report.unknowns.length > 0);
  const factLabels = (report?.facts ?? []).map((fact: { label: string }) => fact.label);
  check(
    'the report publishes every rule threshold',
    Array.isArray(report?.thresholds) && report.thresholds.length === 8,
    String(report?.thresholds?.length)
  );
  const codThreshold = (report?.thresholds ?? []).find(
    (threshold: { ruleId: string }) => threshold.ruleId === 'cod_refusal_spike'
  );
  check(
    'the refusal threshold the merchant is shown is the one the engine uses',
    codThreshold?.threshold === 0.2 && String(codThreshold?.text).includes('20%'),
    JSON.stringify(codThreshold)
  );
  check(
    'no two facts share a label',
    new Set(factLabels).size === factLabels.length,
    factLabels.filter((label: string, index: number) => factLabels.indexOf(label) !== index).join(',')
  );

  check(
    'every finding has an action',
    Array.isArray(report?.findings) && report.findings.every((finding: { action?: string }) => Boolean(finding.action))
  );

  const fetched = await call('GET', `/api/strategist/reports/${report.reportId}`);
  check('a stored report can be read back', fetched.status === 200 && fetched.json?.report?.reportId === report.reportId);

  const reportsList = await call('GET', '/api/strategist/reports?market=EG');
  check('reports are listed for the market', reportsList.status === 200 && reportsList.json?.reports?.length >= 1);

  const comparison = await call('GET', `/api/strategist/reports/${report.reportId}/compare`);
  check('comparison returns per-fact deltas', comparison.status === 200 && Array.isArray(comparison.json?.previous));

  // The advisor conversation is the operator's history: it must be stored per
  // account and come back exactly as it was sent.
  const chatUser = await call('POST', '/api/strategist/chat', {
    market: 'EG',
    role: 'user',
    text: 'كام طلب مستني موافقة؟',
  });
  const chatAssistant = await call('POST', '/api/strategist/chat', {
    market: 'EG',
    role: 'assistant',
    text: 'في ٣ طلبات مستنية موافقتك.',
  });
  check('a chat turn is stored', chatUser.status === 201 && Boolean(chatUser.json?.turn?.id));
  check('the assistant reply is stored too', chatAssistant.status === 201);
  const chatBack = await call('GET', '/api/strategist/chat?market=EG');
  const storedTurns = chatBack.json?.turns ?? [];
  check(
    'the conversation comes back in order',
    chatBack.status === 200 &&
      storedTurns.length === 2 &&
      storedTurns[0]?.role === 'user' &&
      storedTurns[1]?.role === 'assistant'
  );
  const emptyChat = await call('POST', '/api/strategist/chat', { market: 'EG', role: 'user', text: '   ' });
  check('an empty chat turn is rejected', emptyChat.status === 400);

  const planResponse = await call('POST', '/api/strategist/plan', {
    market: 'EG',
    period: 'week',
    reportId: report.reportId,
  });
  const plan = planResponse.json?.plan;
  check('a weekly plan is generated', planResponse.status === 200 && Boolean(plan?.id));
  check('the week starts on a Sunday', new Date(`${plan?.startsOn}T00:00:00Z`).getUTCDay() === 0, plan?.startsOn);
  check(
    'every objective has baseline, target, how to check and a deadline',
    Array.isArray(plan?.objectives) &&
      plan.objectives.length > 0 &&
      plan.objectives.every(
        (objective: { baseline?: unknown; target?: unknown; checkHow?: string; deadline?: string }) =>
          objective.baseline && objective.target && objective.checkHow && objective.deadline
      )
  );
  check('a weekly plan holds at most three objectives', (plan?.objectives?.length ?? 0) <= 3, String(plan?.objectives?.length));

  const objectiveId = plan?.objectives?.[0]?.id;
  const patched = await call('PATCH', `/api/strategist/plan/${plan?.id}/objectives/${objectiveId}`, {
    status: 'done',
    note: 'اتنفذ',
  });
  check(
    'an objective can be marked done',
    patched.status === 200 &&
      patched.json?.plan?.objectives?.some((objective: { id: string; status: string }) => objective.id === objectiveId && objective.status === 'done')
  );

  const current = await call('GET', '/api/strategist/plan/current?market=EG');
  check('the current plan is returned', current.status === 200 && Boolean(current.json?.plan?.id));

  const metricsQuery = await call('POST', '/api/strategist/metrics', {
    market: 'EG',
    keys: ['m_revenue', 'm_gross_margin'],
  });
  check('the metrics endpoint filters by key', metricsQuery.status === 200 && metricsQuery.json?.facts?.length === 2);

  console.log('strategy templates (pricing ladder, bundle, free-shipping threshold)');
  // A cost row is what the ladder needs; without it the template must refuse.
  const noCost = await call('POST', '/api/strategist/strategy/pricing_ladder', {
    market: 'EG',
    productId: 'prod-degreaser',
    size: '4 لتر',
  });
  check(
    'pricing ladder refuses when no cost is recorded',
    noCost.status === 200 && noCost.json?.result?.ok === false && Boolean(noCost.json?.result?.rejectedReason),
    noCost.json?.result?.rejectedReason
  );
  check('a refused ladder returns no invented numbers', (noCost.json?.result?.steps?.length ?? 0) === 0);

  await query(
    `insert into product_costs (product_id, market, size, unit_cost, effective_from)
     values ('prod-degreaser', 'EG', '4 لتر', 200, now() - interval '1 day')
     on conflict do nothing`
  );

  const ladder = await call('POST', '/api/strategist/strategy/pricing_ladder', {
    market: 'EG',
    productId: 'prod-degreaser',
    size: '4 لتر',
  });
  check('pricing ladder computes three tiers', ladder.status === 200 && ladder.json?.result?.steps?.length === 3);
  const ladderSteps = ladder.json?.result?.steps ?? [];
  check(
    'ladder tiers step down from retail',
    ladderSteps.length === 3 &&
      ladderSteps[0].value > ladderSteps[1].value &&
      ladderSteps[1].value > ladderSteps[2].value
  );
  check(
    'every ladder tier keeps the 15% floor with a real cost',
    ladder.json?.result?.ok === true && (ladder.json?.result?.warnings?.length ?? 0) === 0,
    JSON.stringify(ladder.json?.result?.warnings)
  );
  check(
    'ladder impact is a per-unit margin from the recorded cost',
    Math.round(ladder.json?.result?.impact?.value) === Math.round(ladderSteps[1].value - 200),
    String(ladder.json?.result?.impact?.value)
  );

  const greedyBundle = await call('POST', '/api/strategist/strategy/bundle', {
    market: 'EG',
    items: [{ productId: 'prod-degreaser', size: '4 لتر', quantity: 2 }],
    discountPct: 0.5,
  });
  check(
    'bundle rejects a discount that breaks the margin floor',
    greedyBundle.status === 200 &&
      greedyBundle.json?.result?.ok === false &&
      Boolean(greedyBundle.json?.result?.rejectedReason),
    greedyBundle.json?.result?.rejectedReason
  );

  const safeBundle = await call('POST', '/api/strategist/strategy/bundle', {
    market: 'EG',
    items: [{ productId: 'prod-degreaser', size: '4 لتر', quantity: 2 }],
    discountPct: 0.05,
  });
  check(
    'bundle accepts a small discount above the floor',
    safeBundle.status === 200 && safeBundle.json?.result?.ok === true,
    JSON.stringify(safeBundle.json?.result?.warnings)
  );

  const threshold = await call('POST', '/api/strategist/strategy/threshold_offer', { market: 'EG' });
  const thresholdResult = threshold.json?.result;
  check('free-shipping threshold answers over HTTP', threshold.status === 200 && Boolean(thresholdResult));
  check(
    'the threshold never returns a number without its inputs',
    thresholdResult?.ok === true
      ? Boolean(thresholdResult?.impact?.inputs && Object.keys(thresholdResult.impact.inputs).length > 0)
      : Boolean(thresholdResult?.rejectedReason)
  );

  const unknownTemplate = await call('POST', '/api/strategist/strategy/nope', { market: 'EG' });
  check('an unknown template is refused', unknownTemplate.status === 404, String(unknownTemplate.status));

  console.log('acceptance: numeric fidelity, snapshot, currencies, performance');

  const fidelityResponse = await call('POST', '/api/strategist/report', { market: 'EG', mode: 'market_analysis' });
  const fidelityReport = fidelityResponse.json?.report;

  // (4) A stored report is a snapshot: later price and cost changes must not
  // rewrite the numbers the merchant already read.
  const snapshotBefore = JSON.stringify(
    (await call('GET', `/api/strategist/reports/${fidelityReport.reportId}`)).json?.report?.facts
  );
  await call('PATCH', '/api/products/prod-degreaser/price', {
    size: '4 لتر',
    market: 'EG',
    tier: 'retail',
    price: 777,
  });
  await query(
    `insert into product_costs (product_id, market, size, unit_cost, effective_from)
     values ('prod-degreaser', 'EG', '4 لتر', 333, now() + interval '1 minute')
     on conflict do nothing`
  );
  const snapshotAfter = JSON.stringify(
    (await call('GET', `/api/strategist/reports/${fidelityReport.reportId}`)).json?.report?.facts
  );
  check('a stored report keeps its numbers when prices change later', snapshotBefore === snapshotAfter);

  // (5) Currencies never mix: each market's report carries only its own unit.
  const saReport = await call('POST', '/api/strategist/report', { market: 'SA', mode: 'market_analysis' });
  const egUnits = (fidelityReport?.facts ?? []).map((fact: { unit: string }) => fact.unit);
  const saUnits = (saReport.json?.report?.facts ?? []).map((fact: { unit: string }) => fact.unit);
  check('the Egypt report carries no SAR amounts', !egUnits.includes('SAR'));
  check('the Saudi report carries no EGP amounts', !saUnits.includes('EGP'));
  const allMarkets = await call('POST', '/api/strategist/report', { market: 'ALL', mode: 'market_analysis' });
  check('an all-markets report is refused instead of mixing currencies', allMarkets.status === 400, String(allMarkets.status));

  // (10) Performance: a report over 5,000 orders and 20,000 messages.
  await query(
    `insert into orders (id, status, customer_id, market, pricing_tier, created_at, updated_at,
       customer_confirmed_at, goods_total, discount_amount, shipping_charged, shipping_cost,
       cod_fee, order_total, payment_method, cod_status)
     select 'perf-' || g,
            'delivered',
            (select id from customers where market = 'EG' limit 1),
            'EG',
            'retail',
            now() - ((g % 28) || ' days')::interval,
            now(),
            now(),
            500, 0, 45, 55, 8, 545,
            'cod',
            'collected'
       from generate_series(1, 5000) as g`
  );
  await query(
    `insert into messages (id, conversation_id, sender, sender_name, body, created_at)
     select 'perf-msg-' || g,
            (select id from conversations limit 1),
            'customer',
            'عميل',
            'رسالة اختبار الأداء',
            now() - ((g % 28) || ' days')::interval
       from generate_series(1, 20000) as g`
  );
  const startedAt = Date.now();
  const bigReport = await call('POST', '/api/strategist/report', { market: 'EG', mode: 'market_analysis' });
  const elapsed = Date.now() - startedAt;
  check('a report over 5,000 orders and 20,000 messages stays under 3 seconds', elapsed < 3000, `${elapsed}ms`);
  check('the big report still returns its numbers', bigReport.status === 200 && Boolean(bigReport.json?.report?.reportId));

  // (1) The number the merchant sees equals an independent SQL sum over the
  // same window, computed here by hand rather than by the metrics engine.
  const bigPeriod = bigReport.json?.report?.period as { from: string; to: string };
  const mirror = await query<{ revenue: string; orders: string }>(
    `select coalesce(sum(coalesce(order_total, goods_total, 0)), 0)::text as revenue,
            count(*)::text as orders
       from orders
      where market = 'EG' and created_at >= $1 and created_at < $2
        and status not in ('draft', 'cancelled')
        and (cod_status = 'collected' or (payment_method = 'prepaid' and status = 'delivered'))`,
    [bigPeriod.from, bigPeriod.to]
  );
  const revenueFact = (bigReport.json?.report?.facts ?? []).find((fact: { id: string }) => fact.id === 'm_revenue');
  check(
    'realized revenue matches an independent SQL sum',
    Math.round(Number(mirror.rows[0]?.revenue ?? -1)) === Math.round(Number(revenueFact?.value ?? -2)),
    `sql=${mirror.rows[0]?.revenue} report=${revenueFact?.value}`
  );
  const ordersFact = (bigReport.json?.report?.facts ?? []).find((fact: { id: string }) => fact.id === 'm_aov');
  check(
    'average order value equals revenue over realized orders',
    ordersFact
      ? Math.round(Number(ordersFact.value)) === Math.round(Number(mirror.rows[0]?.revenue) / Number(mirror.rows[0]?.orders))
      : true,
    `aov=${ordersFact?.value}`
  );

  console.log('error handling: a bad id must not kill the server');
  const badPrice = await call('PATCH', '/api/products/prod-does-not-exist/price', {
    size: '1 لتر',
    market: 'EG',
    tier: 'retail',
    price: 10,
  });
  check(
    'a foreign-key violation answers with a status, not a crash',
    badPrice.status === 409 || badPrice.status === 400 || badPrice.status === 500,
    String(badPrice.status)
  );
  const afterBad = await call('GET', '/api/bootstrap');
  check('the server still answers after that error', afterBad.status === 200, String(afterBad.status));

  console.log('capture: costs, fulfilment, conversation outcome');
  const costWrite = await call('POST', '/api/products/prod-degreaser/cost', {
    market: 'EG',
    size: '4 لتر',
    unitCost: 210,
  });
  check('a product cost can be captured', costWrite.status === 200 && costWrite.json?.cost?.unitCost === 210);
  const costList = costWrite.json?.costs ?? [];
  check(
    'cost history is returned newest first',
    Array.isArray(costList) &&
      costList.some((row: { unitCost: number }) => row.unitCost === 210) &&
      costList.every(
        (row: { effectiveFrom: string }, index: number) =>
          index === 0 || Date.parse(costList[index - 1].effectiveFrom) >= Date.parse(row.effectiveFrom)
      )
  );
  const badCost = await call('POST', '/api/products/prod-degreaser/cost', {
    market: 'EG',
    size: '4 لتر',
    unitCost: -5,
  });
  check('a negative cost is refused', badCost.status === 400, String(badCost.status));

  const fulfilment = await call('PATCH', '/api/orders/2001/fulfilment', {
    paymentMethod: 'cod',
    codStatus: 'collected',
    shippingCost: 55,
    shippingCharged: 45,
    codFee: 10,
  });
  check('fulfilment is captured on an order', fulfilment.status === 200 && Boolean(fulfilment.json?.order));
  const storedFulfilment = await query<{ shipping_cost: string; cod_status: string }>(
    'select shipping_cost, cod_status from orders where id = $1',
    ['2001']
  );
  check(
    'fulfilment values reach the database',
    Number(storedFulfilment.rows[0]?.shipping_cost) === 55 && storedFulfilment.rows[0]?.cod_status === 'collected'
  );
  const badFulfilment = await call('PATCH', '/api/orders/2001/fulfilment', { codStatus: 'maybe' });
  check('an invalid COD status is refused', badFulfilment.status === 400, String(badFulfilment.status));

  const outcome = await call('PATCH', `/api/conversations/${conversationId}/outcome`, {
    disposition: 'lost',
    lostReason: 'price',
  });
  check('a lost conversation keeps its reason', outcome.status === 200);
  const lostWithoutReason = await call('PATCH', `/api/conversations/${conversationId}/outcome`, {
    disposition: 'lost',
  });
  check('a lost conversation without a reason is refused', lostWithoutReason.status === 400);
  const wonOutcome = await call('PATCH', `/api/conversations/${conversationId}/outcome`, {
    disposition: 'won',
  });
  check('a won conversation clears the lost reason', wonOutcome.status === 200);

  console.log('inbox loop');
  const { setGraphSender } = await import('../server/meta/graph.ts');
  const { setSalesReplyGenerator } = await import('../server/ai/salesReply.ts');
  const { ingestIncomingMessage } = await import('../server/inbox.ts');
  const connections = await import('../server/connections.ts');
  const secrets = await import('../server/secrets.ts');

  const encrypted = secrets.encryptSecret('page-token-123');
  check('access tokens encrypt and decrypt', secrets.decryptSecret(encrypted) === 'page-token-123');
  check('stored token is not plaintext', !encrypted.includes('page-token-123'));

  await connections.upsertPageConnection({
    pageId: 'page-1',
    pageName: 'LUSTER',
    accessToken: 'page-token-123',
    instagramId: 'ig-1',
  });
  const connection = await connections.findConnection('facebook', 'page-1');
  check('connection round-trips through the database', connection?.accessToken === 'page-token-123');
  const listed = await connections.listConnections();
  check('listing connections never exposes the token', JSON.stringify(listed).indexOf('page-token-123') === -1);

  await data.updateSettings({ aiAutoReplyEnabled: true });

  const sends: Array<{ channel: string; recipientId: string; text: string; pageId?: string | null }> = [];
  setGraphSender(async (input) => {
    sends.push({ channel: input.channel, recipientId: input.recipientId, text: input.text, pageId: input.pageId });
    return { ok: true, messageId: `sent-${sends.length}` };
  });
  setSalesReplyGenerator(async () => ({
    reply: 'أهلاً بك، سعر مزيل الدهون 4 لتر 390 ج.م.',
    shouldEscalateToHuman: false,
  }));

  const first = await ingestIncomingMessage({
    channel: 'facebook',
    senderId: 'psid-777',
    senderName: 'عميل جديد',
    text: 'بكام مزيل الدهون؟',
    externalId: 'mid-777',
    recipientId: 'page-1',
  });
  check('an incoming message is answered', first.replied === true, JSON.stringify(first));
  check('the answer goes to the customer', sends[0]?.recipientId === 'psid-777');
  check('the answer goes out from the connected page', sends[0]?.pageId === 'page-1');

  const loopConversation = first.conversationId ? await data.loadConversation(first.conversationId) : null;
  check('customer message and AI answer are both stored', (loopConversation?.messages.length ?? 0) === 2, `got ${loopConversation?.messages.length}`);
  check('the stored answer is the AI one', loopConversation?.messages.at(-1)?.sender === 'ai');

  const duplicate = await ingestIncomingMessage({
    channel: 'facebook',
    senderId: 'psid-777',
    senderName: 'عميل جديد',
    text: 'بكام مزيل الدهون؟',
    externalId: 'mid-777',
    recipientId: 'page-1',
  });
  check('a redelivered webhook does not answer twice', duplicate.duplicate === true && sends.length === 1, `sends=${sends.length}`);

  setSalesReplyGenerator(async () => ({
    reply: 'سأحوّلك لأحد مسؤولي المبيعات.',
    shouldEscalateToHuman: true,
    escalationReason: 'خصم خاص',
  }));
  const escalated = await ingestIncomingMessage({
    channel: 'facebook',
    senderId: 'psid-777',
    senderName: 'عميل جديد',
    text: 'عايز خصم خاص',
    externalId: 'mid-778',
    recipientId: 'page-1',
  });
  check('an escalation still answers the customer', escalated.replied === true);
  const escalatedConversation = first.conversationId ? await data.loadConversation(first.conversationId) : null;
  check('an escalated conversation is handed to a human', escalatedConversation?.controlMode === 'needs_human');

  await query(`update conversations set control_mode = 'human_active' where id = $1`, [first.conversationId]);
  const beforeHuman = sends.length;
  const silent = await ingestIncomingMessage({
    channel: 'facebook',
    senderId: 'psid-777',
    senderName: 'عميل جديد',
    text: 'السلام عليكم',
    externalId: 'mid-779',
    recipientId: 'page-1',
  });
  check(
    'the assistant stays silent after a human takeover',
    silent.replied === false && silent.reason === 'HUMAN_ACTIVE' && sends.length === beforeHuman,
    JSON.stringify(silent)
  );

  await data.updateSettings({ aiAutoReplyEnabled: false });
  await query(`update conversations set control_mode = 'ai' where id = $1`, [first.conversationId]);
  const aiOff = await ingestIncomingMessage({
    channel: 'facebook',
    senderId: 'psid-777',
    senderName: 'عميل جديد',
    text: 'مرحبا',
    externalId: 'mid-780',
    recipientId: 'page-1',
  });
  check('the auto-reply switch is respected', aiOff.replied === false && aiOff.reason === 'AI_DISABLED', JSON.stringify(aiOff));
  await data.updateSettings({ aiAutoReplyEnabled: true });

  const humanReply = await call('POST', `/api/conversations/${first.conversationId}/messages`, {
    text: 'تم، سأرسل لك التفاصيل',
  });
  check('an operator message is delivered to Meta', humanReply.json?.delivery?.sent === true, JSON.stringify(humanReply.json?.delivery));
  check('delivery uses the customer thread', sends.at(-1)?.recipientId === 'psid-777');

  console.log('AI provider');
  setSalesReplyGenerator(null);
  const noProvider = await call('POST', '/api/ai-sales-reply', {
    customerName: 'x',
    market: 'EG',
    channel: 'whatsapp',
    messages: [{ sender: 'customer', text: 'hi' }],
    products: [],
    knowledgeBase: [],
  });
  check(
    'the AI route degrades with a clear message when no provider is configured',
    noProvider.status === 503 && String(noProvider.json?.error).includes('متوقفة'),
    `got ${noProvider.status}`
  );
  const panelStillWorks = await call('GET', '/api/bootstrap');
  check('the rest of the panel works without an AI key', panelStillWorks.status === 200);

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

  const chatOnSecondInstance = await fetch(
    `http://127.0.0.1:${secondPort}/api/strategist/chat?market=EG`,
    { headers: { Cookie: jar.cookie ?? '' } }
  );
  const chatOnSecondBody = (await chatOnSecondInstance.json().catch(() => ({}))) as {
    turns?: unknown[];
  };
  check(
    'the advisor conversation is on the second instance too',
    chatOnSecondInstance.status === 200 && (chatOnSecondBody.turns?.length ?? 0) === 2,
    `got ${chatOnSecondInstance.status} / ${chatOnSecondBody.turns?.length ?? 0} turns`
  );
  secondServer.close();

  const logout = await call('POST', '/api/logout');
  check('logout succeeds', logout.status === 200);
  const afterLogout = await call('GET', '/api/bootstrap');
  check('session is gone after logout', afterLogout.status === 401, `got ${afterLogout.status}`);

  // The pglite executor above proves the SQL and the routes, but not the path
  // production actually uses: a pool built from DATABASE_URL. A TLS or
  // credential failure there used to show up only on the live panel, so the
  // real connection is exercised here whenever a URL is available.
  const liveUrl = process.env['DATABASE_URL'];
  if (liveUrl) {
    const { verifyLiveConnection } = await import('../server/db.ts');
    try {
      const live = await verifyLiveConnection(liveUrl);
      check(`live Postgres connection from DATABASE_URL (${live.ms}ms)`, true);
    } catch (error) {
      check(
        'live Postgres connection from DATABASE_URL',
        false,
        error instanceof Error ? error.message : String(error)
      );
    }
  } else {
    console.log('  SKIP  live Postgres connection — DATABASE_URL is not set');
  }

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll checks passed.');
}

await main();
