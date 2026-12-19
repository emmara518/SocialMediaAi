/**
 * Security probe: every API route, called with and without an admin session.
 *
 * WARNING — do not point this at production. The authenticated pass writes
 * through the same routes the panel uses: it creates a product named "x", a
 * knowledge entry, a strategist report and plan, an activity row, and it marks
 * every notification read. Run it against a throwaway database or a local
 * server, then throw that database away.
 *
 * A route that answers 200 without a session is a hole. A protected route that
 * answers 200 with a session but an unknown id is an IDOR smell. The output is
 * a table: method, path, status without a session, status with one.
 *
 * Usage: node scripts/security-probe.mjs http://127.0.0.1:4173 email password
 */

const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const EMAIL = process.argv[3];
const PASSWORD = process.argv[4];

const ROUTES = [
  // public by design
  ['POST', '/api/login', { email: 'nobody@example.com', password: 'wrong-password' }],
  ['POST', '/api/logout', {}],
  ['GET', '/api/me', undefined],
  ['GET', '/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1', undefined],
  ['POST', '/api/webhooks/meta', { object: 'page', entry: [] }],
  // data router
  ['GET', '/api/bootstrap', undefined],
  ['POST', '/api/conversations/conv-does-not-exist/read', {}],
  ['POST', '/api/conversations/conv-does-not-exist/takeover', {}],
  ['POST', '/api/conversations/conv-does-not-exist/release', {}],
  ['POST', '/api/conversations/conv-does-not-exist/messages', { text: 'x' }],
  ['PATCH', '/api/conversations/conv-does-not-exist/outcome', { disposition: 'won' }],
  ['POST', '/api/orders', { conversationId: 'x', productId: 'y', size: 'z', quantity: 1, pricingTier: 'retail' }],
  ['POST', '/api/orders/order-does-not-exist/approve', {}],
  ['POST', '/api/orders/order-does-not-exist/request-changes', { note: 'x' }],
  ['POST', '/api/orders/order-does-not-exist/reject', { reason: 'x' }],
  ['PATCH', '/api/orders/order-does-not-exist/fulfilment', { shippingCost: 1 }],
  ['POST', '/api/products', { name: 'x', sku: 'x', category: 'أخرى', sizes: ['1 لتر'], availability: 'available' }],
  ['PATCH', '/api/products/prod-does-not-exist/price', { size: '1 لتر', market: 'EG', tier: 'retail', price: 1 }],
  ['POST', '/api/products/prod-does-not-exist/cost', { size: '1 لتر', market: 'EG', unitCost: 1 }],
  ['GET', '/api/products/prod-does-not-exist/costs', undefined],
  ['PATCH', '/api/products/prod-does-not-exist/availability', { availability: 'available' }],
  ['POST', '/api/knowledge', { title: 'x', content: 'x' }],
  ['PATCH', '/api/knowledge/kb-does-not-exist/toggle', {}],
  ['PATCH', '/api/settings', { aiAutoReplyEnabled: true }],
  ['POST', '/api/notifications/read-all', {}],
  // strategist
  ['POST', '/api/strategist/report', { market: 'EG', mode: 'market_analysis' }],
  ['GET', '/api/strategist/reports?market=EG', undefined],
  ['GET', '/api/strategist/reports/rep-does-not-exist', undefined],
  ['GET', '/api/strategist/reports/rep-does-not-exist/compare', undefined],
  ['POST', '/api/strategist/plan', { market: 'EG', period: 'week' }],
  ['GET', '/api/strategist/plan/current?market=EG', undefined],
  ['PATCH', '/api/strategist/plan/plan-x/objectives/obj-x', { status: 'done' }],
  ['POST', '/api/strategist/strategy/pricing_ladder', { market: 'EG', productId: 'x', size: 'y' }],
  ['POST', '/api/strategist/metrics', { market: 'EG', keys: ['m_revenue'] }],
  // integrations and AI
  ['GET', '/api/auth/meta/url', undefined],
  ['GET', '/api/integrations/meta/status', undefined],
  ['POST', '/api/integrations/meta/select', { pageId: 'x' }],
  ['POST', '/api/integrations/meta/send', { conversationId: 'x', text: 'x' }],
  ['POST', '/api/auth/meta/logout', {}],
  ['GET', '/api/social/posts', undefined],
  ['POST', '/api/social/publish', { text: 'x' }],
  ['POST', '/api/ai-social-assist', { prompt: 'x' }],
  ['POST', '/api/ai-strategist', { prompt: 'x' }],
  ['POST', '/api/ai-sales-reply', { conversationId: 'x' }],
];

async function call(method, path, body, cookie) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'manual',
  });
  return res.status;
}

async function freshCookie() {
  const login = await fetch(BASE + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  const rawCookies =
    typeof login.headers.getSetCookie === 'function'
      ? login.headers.getSetCookie()
      : [login.headers.get('set-cookie') || ''];
  return {
    status: login.status,
    cookie: rawCookies
      .map((entry) => entry.split(';')[0])
      .filter(Boolean)
      .join('; '),
  };
}

const firstLogin = await freshCookie();
console.log(`login: ${firstLogin.status} cookie: ${firstLogin.cookie ? 'set' : 'MISSING'}`);
console.log('');
console.log('| method | path | no session | with session |');
console.log('| --- | --- | --- | --- |');

let holes = 0;
for (const [method, path, body] of ROUTES) {
  const anonymous = await call(method, path, body, undefined);
  // A fresh session per route: /api/logout kills the session it is given, and
  // reusing one cookie would turn every later row into a false 401.
  const session = await freshCookie();
  const authed = await call(method, path, body, session.cookie);
  // Public by design: login (it issues the session), the signed Meta webhook
  // (Meta calls it), and logout (with no session it clears a cookie that is not
  // there and touches nothing).
  const publicRoute =
    path.startsWith('/api/login') ||
    path.startsWith('/api/logout') ||
    path.startsWith('/api/webhooks/meta');
  const leak = !publicRoute && anonymous !== 401;
  if (leak) holes += 1;
  console.log(`| ${method} | \`${path.split('?')[0]}\` | ${anonymous}${leak ? ' **LEAK**' : ''} | ${authed} |`);
}

console.log('');
console.log(`routes probed: ${ROUTES.length}`);
console.log(
  `routes answering without a session (excluding login, logout and the signed webhook): ${holes}`
);
