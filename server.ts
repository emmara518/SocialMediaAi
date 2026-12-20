import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteMetaSession,
  getMetaSession,
  getRecordedWebhookEvents,
  hasExpiredMetaSession,
  getRedirectUri,
  isAllowedRequestOrigin,
  recordWebhookEvent,
  renderOAuthCallbackHtml,
  saveMetaSession,
  verifyMetaWebhookSignature,
} from './server/metaOAuth.ts';
import {
  pruneExpiredMetaArtifacts,
} from './server/metaOAuth.ts';
import type {
  ConnectedFacebookGroup,
  ConnectedFacebookPage,
  ConnectedWhatsAppNumber,
} from './server/metaOAuth.ts';
import {
  createUser,
  deleteUser,
  ensureAdminUser,
  handleLogin,
  handleLogout,
  handleMe,
  listUsers,
  pruneExpiredAuthSessions,
  requireAuth,
} from './server/auth.ts';
import { assertDatabaseReady, isDbConfigured } from './server/db.ts';
import { createDataRouter } from './server/data.ts';
import { asyncHandler, errorHandler } from './server/http.ts';
import { createStrategistRouter } from './server/strategist/routes.ts';
import { ingestIncomingMessage } from './server/inbox.ts';
import { findConnection, syncConnectionsFromSession } from './server/connections.ts';
import { getPageSubscription, subscribePageToApp } from './server/meta/graph.ts';
import { generateSalesReply } from './server/ai/salesReply.ts';
import { AiNotConfiguredError, generateJson, generateText, isAiConfigured } from './server/ai/provider.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env['PORT']) || 3000;
const isProduction = process.env['NODE_ENV'] === 'production';

const META_GRAPH_VERSION = 'v21.0';
const META_AUTHORIZE_URL = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`;
const META_TOKEN_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token`;
// The permission set the connect dialog asks for lives in one place: the
// META_SCOPES env var (comma- or space-separated) when set, otherwise this
// default. Only permissions the Meta app actually has approved belong here:
// asking for one it lacks makes the dialog fail with "Invalid Scopes" for
// everyone who is not an admin or tester on the app.
const DEFAULT_META_SCOPES = [
  'pages_show_list',
  'pages_messaging',
  'pages_read_engagement',
  'pages_manage_posts',
  'instagram_basic',
  'instagram_content_publish',
];

function readMetaScopes(): string {
  const raw = (process.env['META_SCOPES'] || '').trim();
  const list = raw
    ? raw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean)
    : DEFAULT_META_SCOPES;
  return list.join(',');
}

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

interface StrategistBody {
  mode?: 'market_analysis' | 'strategy' | 'marketing' | 'chat';
  market?: 'EG' | 'SA' | 'ALL';
  prompt?: string;
  storeContext?: Record<string, unknown>;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}

const SYSTEM_PROMPT = `أنت مستشار ذكي متخصص في تحليل الأسواق، واستراتيجيات المبيعات (التجزئة، الجملة، وجملة الجملة)، والتسويق الرقمي لعلامة LUSTER للمنظفات ومنتجات العناية بالمنزل والفنادق في أسواق مصر (EGP) والسعودية (SAR).
التزم دائماً بما يلي:
1. أجب باللغة العربية الفصحى الواضحة والعملية المناسبة لمديري المبيعات والتسويق.
2. استند إلى بيانات متجر LUSTER الحية المرفقة في السياق (المنتجات، الطلبات المعلقة والمعتمدة، المحادثات، وفئات التسعير).
3. قدم توصيات قابلة للتنفيذ الفوري بأرقام أو خطوات محددة، مع مراعاة الفروق السوقية بين مصر والسعودية.
4. في النصوص التسويقية، اكتب صياغة جذابة ومختصرة جاهزة للنسخ والنشر على واتساب أو إنستغرام أو سناب شات.`;

async function fetchMetaConnectedAssets(userAccessToken: string): Promise<{
  pages: ConnectedFacebookPage[];
  groups: ConnectedFacebookGroup[];
  whatsappNumbers: ConnectedWhatsAppNumber[];
}> {
  const pages: ConnectedFacebookPage[] = [];
  const groups: ConnectedFacebookGroup[] = [];
  const whatsappNumbers: ConnectedWhatsAppNumber[] = [];

  try {
    const pagesUrl = new URL(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/me/accounts`
    );
    pagesUrl.searchParams.set(
      'fields',
      'id,name,access_token,instagram_business_account{id,username,name}'
    );
    const pagesRes = await fetch(pagesUrl.toString(), {
      headers: { Authorization: `Bearer ${userAccessToken}` },
    });
    if (pagesRes.ok) {
      const json = (await pagesRes.json()) as {
        data?: Array<{
          id: string;
          name: string;
          access_token?: string;
          instagram_business_account?: {
            id: string;
            username?: string;
            name?: string;
          };
        }>;
      };
      for (const item of json.data ?? []) {
        pages.push({
          id: item.id,
          name: item.name,
          accessToken: item.access_token ?? userAccessToken,
          instagramAccount: item.instagram_business_account,
        });
      }
    }
  } catch {
    // Non-fatal: continue to groups & WABA discovery
  }

  try {
    const wabaUrl = new URL(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/me/businesses`
    );
    wabaUrl.searchParams.set(
      'fields',
      'id,name,owned_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number,verified_name}}'
    );
    const wabaRes = await fetch(wabaUrl.toString(), {
      headers: { Authorization: `Bearer ${userAccessToken}` },
    });
    if (wabaRes.ok) {
      const json = (await wabaRes.json()) as {
        data?: Array<{
          owned_whatsapp_business_accounts?: {
            data?: Array<{
              id: string;
              phone_numbers?: {
                data?: Array<{
                  id: string;
                  display_phone_number: string;
                  verified_name?: string;
                }>;
              };
            }>;
          };
        }>;
      };
      for (const biz of json.data ?? []) {
        for (const waba of biz.owned_whatsapp_business_accounts?.data ?? []) {
          for (const phone of waba.phone_numbers?.data ?? []) {
            whatsappNumbers.push({
              id: phone.id,
              displayPhoneNumber: phone.display_phone_number,
              verifiedName: phone.verified_name,
              wabaId: waba.id,
            });
          }
        }
      }
    }
  } catch {
    // Non-fatal: env-configured WhatsApp remains usable if provided
  }

  return { pages, groups, whatsappNumbers };
}

export async function createApp(): Promise<express.Express> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as RequestWithRawBody).rawBody = buf;
      },
    })
  );

  // ---------------- ADMIN AUTH ----------------
  app.post('/api/login', asyncHandler(async (req: Request, res: Response) => {
    await handleLogin(req, res);
  }));
  app.post('/api/logout', asyncHandler(async (req: Request, res: Response) => {
    await handleLogout(req, res);
  }));
  app.get('/api/me', asyncHandler(async (req: Request, res: Response) => {
    await handleMe(req, res);
  }));

  // Every /api route is admin-only. The Meta webhook stays public because Meta
  // calls it; it authenticates itself with the x-hub-signature-256 signature.
  app.use('/api', asyncHandler(async (req: Request, res: Response, next) => {
    if (req.path.startsWith('/webhooks/')) {
      next();
      return;
    }
    await requireAuth(req, res, next);
  }));

  // ---------------- PANEL USERS (admin only) ----------------
  // A person is added here with their own login; the admin never shares their
  // password. Only a session whose user has the `admin` role may call it.
  const requireAdminRole = asyncHandler(
    async (_req: Request, res: Response, next) => {
      const user = (res.locals as { user?: { role?: string } }).user;
      if (!user || user.role !== 'admin') {
        res.status(403).json({ error: 'الإضافة متاحة لحساب المسؤول بس.' });
        return;
      }
      next();
    }
  );

  app.get(
    '/api/users',
    requireAdminRole,
    asyncHandler(async (_req: Request, res: Response) => {
      res.json({ users: await listUsers() });
    })
  );

  app.post(
    '/api/users',
    requireAdminRole,
    asyncHandler(async (req: Request, res: Response) => {
      if (!isAllowedRequestOrigin(req.headers.origin)) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }
      const body = (req.body ?? {}) as {
        email?: string;
        password?: string;
        role?: string;
      };
      if (!body.email || !body.password) {
        res.status(400).json({ error: 'البريد وكلمة المرور مطلوبين.' });
        return;
      }
      try {
        const created = await createUser({
          email: body.email,
          password: body.password,
          role: body.role,
        });
        console.log('[users] created', created.email, created.role);
        res.status(201).json({ user: created });
      } catch (error) {
        const message =
          error instanceof Error ? error.message.split(':')[0] : 'CREATE_FAILED';
        const known: Record<string, string> = {
          INVALID_EMAIL: 'اكتب بريد إلكتروني صحيح.',
          INVALID_ROLE: 'الدور لازم يكون admin أو operator.',
          WEAK_PASSWORD: 'كلمة المرور قصيرة.',
          EMAIL_TAKEN: 'فيه حساب بالبريد ده بالفعل.',
        };
        if (known[message]) {
          res.status(400).json({ error: known[message] });
          return;
        }
        throw error;
      }
    })
  );

  app.delete(
    '/api/users/:id',
    requireAdminRole,
    asyncHandler(async (req: Request, res: Response) => {
      if (!isAllowedRequestOrigin(req.headers.origin)) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }
      const current = (res.locals as { user?: { id?: string } }).user;
      const targetId = req.params['id'];
      if (!targetId) {
        res.status(400).json({ error: 'مستخدم غير معروف.' });
        return;
      }
      const users = await listUsers();
      const target = users.find((user) => user.id === targetId);
      if (!target) {
        res.status(404).json({ error: 'المستخدم مش موجود.' });
        return;
      }
      // Deleting yourself is allowed only while another admin remains: that is
      // what lets a bootstrap account clean up after itself.
      const admins = users.filter((user) => user.role === 'admin');
      const removingLastAdmin = target.role === 'admin' && admins.length <= 1;
      if (removingLastAdmin) {
        res.status(400).json({ error: 'مينفعش تشيل آخر حساب مسؤول.' });
        return;
      }
      if (current?.id === targetId) {
        console.log('[users] self-delete', target.email);
      }
      await deleteUser(targetId);
      console.log('[users] deleted', target.email);
      res.json({ ok: true });
    })
  );

  // ---------------- STORE DATA (products, conversations, orders, settings) ----------------
  app.use('/api', createDataRouter());

  // ---------------- STRATEGIST v2 (deterministic reports, plans, metrics) ----------------
  app.use('/api/strategist', createStrategistRouter());

  // ---------------- META OAUTH (FACEBOOK PAGES + INSTAGRAM + WHATSAPP) ----------------
  app.get('/api/auth/meta/url', asyncHandler(async (_req: Request, res: Response) => {
    const appId = process.env['META_APP_ID'];
    const appSecret = process.env['META_APP_SECRET'];
    if (!appId || !appSecret) {
      // The operator cannot act on env-var names, so the response says nothing
      // technical; the missing configuration is logged for whoever runs the app.
      console.warn('[meta-oauth] connect requested with no Meta app configured');
      res.status(503).json({ error: 'الربط مش متاح دلوقتي.' });
      return;
    }

    const { state, nonce } = await createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: getRedirectUri('/auth/callback'),
      response_type: 'code',
      scope: readMetaScopes(),
      state,
    });

    res.json({ url: `${META_AUTHORIZE_URL}?${params.toString()}` });
  }));

  app.get(['/auth/callback', '/auth/callback/'], asyncHandler(async (req: Request, res: Response) => {
    const error =
      typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const errorDesc =
      typeof req.query['error_description'] === 'string'
        ? req.query['error_description']
        : undefined;
    const code =
      typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state =
      typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

    if (error || !code || !(await consumeOAuthState(state, stateNonce))) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            errorDesc || error || 'Invalid or expired OAuth state'
          )
        );
      return;
    }

    try {
      const tokenUrl = new URL(META_TOKEN_URL);
      tokenUrl.searchParams.set('client_id', process.env['META_APP_ID'] || '');
      tokenUrl.searchParams.set(
        'client_secret',
        process.env['META_APP_SECRET'] || ''
      );
      tokenUrl.searchParams.set(
        'redirect_uri',
        getRedirectUri('/auth/callback')
      );
      tokenUrl.searchParams.set('code', code);

      const tokenResp = await fetch(tokenUrl.toString());
      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        error?: { message?: string };
      };

      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(
          tokenData.error?.message || 'Meta OAuth token exchange failed'
        );
      }

      const assets = await fetchMetaConnectedAssets(tokenData.access_token);
      const sessionId = crypto.randomBytes(32).toString('hex');
      const sessionData = {
        userAccessToken: tokenData.access_token,
        pages: assets.pages,
        groups: assets.groups,
        whatsappNumbers: assets.whatsappNumbers,
        selectedPageId: assets.pages[0]?.id,
        selectedWhatsAppPhoneId: assets.whatsappNumbers[0]?.id,
      };
      await saveMetaSession(sessionId, sessionData);
      // Persist the accounts the webhook will answer from, encrypted at rest.
      await syncConnectionsFromSession({ ...sessionData, expiresAt: Date.now() });

      // A page that is not subscribed to the app receives no events at all, so
      // the connection is only complete when Meta confirms the subscription.
      const pageToSubscribe =
        sessionData.pages.find((page) => page.id === sessionData.selectedPageId) ??
        sessionData.pages[0];
      let webhookSubscriptionOk: boolean | undefined;
      if (pageToSubscribe) {
        const subscribed = await subscribePageToApp(
          pageToSubscribe.id,
          pageToSubscribe.accessToken
        );
        webhookSubscriptionOk = subscribed.ok;
        if (!subscribed.ok) {
          console.error(
            '[meta-oauth] page webhook subscription failed:',
            pageToSubscribe.id,
            subscribed.error
          );
        }
      }

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res
        .type('html')
        .send(renderOAuthCallbackHtml(true, undefined, webhookSubscriptionOk));
    } catch (err) {
      console.error('Meta OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Meta token exchange failed'));
    }
  }));

  app.get('/api/integrations/meta/status', asyncHandler(async (req: Request, res: Response) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = await getMetaSession(sid);
    const envWhatsappPhoneId = process.env['WHATSAPP_PHONE_NUMBER_ID'] || '';
    const envWhatsappToken = process.env['WHATSAPP_ACCESS_TOKEN'] || '';
    const envWhatsappReady = Boolean(envWhatsappPhoneId && envWhatsappToken);

    const sanitizedPages = (session?.pages ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      instagramAccount: p.instagramAccount ?? null,
    }));

    const whatsappNumbers = [...(session?.whatsappNumbers ?? [])];
    if (
      envWhatsappReady &&
      !whatsappNumbers.some((w) => w.id === envWhatsappPhoneId)
    ) {
      whatsappNumbers.unshift({
        id: envWhatsappPhoneId,
        displayPhoneNumber: `Cloud API (${envWhatsappPhoneId})`,
        verifiedName: 'LUSTER WhatsApp Cloud API',
      });
    }

    // Live read, not a stored flag: the card only says "connected" when Meta
    // itself lists our app as subscribed to the page.
    let webhookSubscribed: boolean | null = null;
    if (session) {
      const pageConnection = await findConnection(
        'facebook',
        session.selectedPageId ?? undefined
      );
      if (pageConnection?.pageId) {
        const check = await getPageSubscription(
          pageConnection.pageId,
          pageConnection.accessToken
        );
        webhookSubscribed = check.subscribed;
        if (check.error) {
          console.warn('[meta-status] subscription read failed:', check.error);
        }
      }
    }

    res.json({
      oauthConfigured: Boolean(
        process.env['META_APP_ID'] && process.env['META_APP_SECRET']
      ),
      metaConnected: Boolean(session),
      webhookSubscribed,
      whatsappConnected: Boolean(
        envWhatsappReady || (session?.whatsappNumbers.length ?? 0) > 0
      ),
      whatsappEnvConfigured: envWhatsappReady,
      webhookVerifyConfigured: Boolean(process.env['META_WEBHOOK_VERIFY_TOKEN']),
      pages: sanitizedPages,
      groups: session?.groups ?? [],
      selectedPageId: session?.selectedPageId ?? sanitizedPages[0]?.id ?? null,
      whatsappNumbers,
      selectedWhatsAppPhoneId:
        session?.selectedWhatsAppPhoneId ??
        whatsappNumbers[0]?.id ??
        (envWhatsappReady ? envWhatsappPhoneId : null),
      sessionExpired: await hasExpiredMetaSession(sid),
      recentWebhookEvents: await getRecordedWebhookEvents(),
    });
  }));

  // Re-subscribes the connected page without making the operator connect
  // again. Used when the subscribe call failed during the OAuth callback.
  app.post('/api/integrations/meta/subscribe', asyncHandler(async (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const connection = await findConnection('facebook');
    if (!connection?.pageId) {
      res.status(400).json({ error: 'مفيش صفحة مربوطة.' });
      return;
    }

    const subscribed = await subscribePageToApp(
      connection.pageId,
      connection.accessToken
    );
    if (!subscribed.ok) {
      console.error(
        '[meta-subscribe] retry failed:',
        connection.pageId,
        subscribed.error
      );
      res
        .status(502)
        .json({ error: 'تعذر توصيل أحداث الصفحة. جرّب تاني بعد شوية.' });
      return;
    }

    const check = await getPageSubscription(
      connection.pageId,
      connection.accessToken
    );
    if (!check.subscribed) {
      console.error(
        '[meta-subscribe] subscribe returned ok but the page does not list the app'
      );
      res.status(502).json({
        error: 'ميتا قبلت الطلب بس الصفحة لسه مش موصّلة. جرّب تاني بعد شوية.',
      });
      return;
    }

    res.json({ ok: true, webhookSubscribed: true });
  }));

  app.post('/api/integrations/meta/select', asyncHandler(async (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = await getMetaSession(sid);
    if (!session) {
      res.status(401).json({ error: 'يرجى ربط حساب Meta أولاً.' });
      return;
    }

    const body = (req.body ?? {}) as {
      pageId?: string;
      whatsappPhoneId?: string;
    };

    if (typeof body.pageId === 'string') {
      const exists = session.pages.some((p) => p.id === body.pageId);
      if (!exists) {
        res.status(400).json({ error: 'الصفحة المحددة غير مرتبطة بالحساب.' });
        return;
      }
      session.selectedPageId = body.pageId;
    }

    if (typeof body.whatsappPhoneId === 'string') {
      session.selectedWhatsAppPhoneId = body.whatsappPhoneId;
    }

    res.json({ ok: true });
  }));

  app.post('/api/integrations/meta/send', asyncHandler(async (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const body = (req.body ?? {}) as {
      channel?: 'whatsapp' | 'facebook' | 'instagram';
      recipientId?: string;
      message?: string;
    };

    const channel = body.channel;
    const recipientId =
      typeof body.recipientId === 'string' ? body.recipientId.trim() : '';
    const message =
      typeof body.message === 'string' ? body.message.trim() : '';

    if (!channel || !recipientId || !message) {
      res
        .status(400)
        .json({ error: 'يرجى تحديد القناة ومعرف المستلم ونص الرسالة.' });
      return;
    }

    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = await getMetaSession(sid);

    try {
      if (channel === 'whatsapp') {
        const phoneId =
          session?.selectedWhatsAppPhoneId ||
          process.env['WHATSAPP_PHONE_NUMBER_ID'];
        const token =
          process.env['WHATSAPP_ACCESS_TOKEN'] || session?.userAccessToken;
        if (!phoneId || !token) {
          res.status(400).json({
            error:
              'تكامل واتساب غير مكتمل. قم بربط Meta OAuth أو إضافة WHATSAPP_PHONE_NUMBER_ID و WHATSAPP_ACCESS_TOKEN.',
          });
          return;
        }

        const waRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(phoneId)}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: recipientId,
              type: 'text',
              text: { body: message },
            }),
          }
        );

        const waData = (await waRes.json().catch(() => ({}))) as {
          error?: { message?: string };
          messages?: Array<{ id: string }>;
        };
        if (!waRes.ok) {
          res.status(waRes.status).json({
            error: waData.error?.message || 'فشل إرسال رسالة واتساب عبر Graph API.',
          });
          return;
        }
        res.json({ ok: true, messageId: waData.messages?.[0]?.id ?? null });
        return;
      }

      if (!session) {
        res.status(401).json({
          error: 'يرجى ربط حساب Meta OAuth لإرسال رسائل فيسبوك أو انستجرام.',
        });
        return;
      }

      const activePage =
        session.pages.find((p) => p.id === session.selectedPageId) ??
        session.pages[0];
      if (!activePage) {
        res.status(400).json({ error: 'لا توجد صفحة فيسبوك محددة حالياً.' });
        return;
      }

      const targetEdge =
        channel === 'instagram' && activePage.instagramAccount
          ? `${encodeURIComponent(activePage.instagramAccount.id)}/messages`
          : `${encodeURIComponent(activePage.id)}/messages`;

      const graphRes = await fetch(
        `https://graph.facebook.com/${META_GRAPH_VERSION}/${targetEdge}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${activePage.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            recipient: { id: recipientId },
            message: { text: message },
          }),
        }
      );

      const graphData = (await graphRes.json().catch(() => ({}))) as {
        error?: { message?: string };
        message_id?: string;
      };
      if (!graphRes.ok) {
        res.status(graphRes.status).json({
          error:
            graphData.error?.message ||
            'تعذر إرسال الرسالة عبر Meta Messaging API.',
        });
        return;
      }

      res.json({ ok: true, messageId: graphData.message_id ?? null });
    } catch {
      res
        .status(500)
        .json({ error: 'حدث خطأ أثناء الاتصال بخوادم Meta Graph API.' });
    }
  }));

  app.post('/api/auth/meta/logout', asyncHandler(async (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    await deleteMetaSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ ok: true });
  }));

  // ---------------- META SOCIAL: FETCH COMMENTS + REPLY + PUBLISH POSTS TO PAGE & GROUPS ----------------
  app.get('/api/social/posts', asyncHandler(async (req: Request, res: Response) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = await getMetaSession(sid);

    if (!session) {
      res.json({
        connected: false,
        pageName: null,
        comments: [],
      });
      return;
    }

    const activePage =
      session.pages.find((p) => p.id === session.selectedPageId) ??
      session.pages[0];

    if (!activePage) {
      res.json({
        connected: true,
        pageName: null,
        comments: [],
      });
      return;
    }

    const collectedComments: Array<{
      id: string;
      platform: 'facebook' | 'instagram';
      postId: string;
      postTitle: string;
      authorName: string;
      message: string;
      createdAt: string;
      replied: boolean;
      replies: Array<{
        id: string;
        authorName: string;
        text: string;
        createdAt: string;
      }>;
      source: 'live_meta';
    }> = [];

    try {
      const fbUrl = new URL(
        `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
          activePage.id
        )}/feed`
      );
      fbUrl.searchParams.set('limit', '10');
      fbUrl.searchParams.set(
        'fields',
        'id,message,created_time,comments.limit(15){id,message,from,created_time,comments.limit(5){id,message,from,created_time}}'
      );
      const fbRes = await fetch(fbUrl.toString(), {
        headers: { Authorization: `Bearer ${activePage.accessToken}` },
      });

      if (fbRes.ok) {
        const fbJson = (await fbRes.json()) as {
          data?: Array<{
            id: string;
            message?: string;
            comments?: {
              data?: Array<{
                id: string;
                message?: string;
                created_time?: string;
                from?: { name?: string };
                comments?: {
                  data?: Array<{
                    id: string;
                    message?: string;
                    created_time?: string;
                    from?: { name?: string };
                  }>;
                };
              }>;
            };
          }>;
        };

        for (const post of fbJson.data ?? []) {
          const postTitle = (post.message || 'منشور على صفحة فيسبوك').slice(
            0,
            65
          );
          for (const comment of post.comments?.data ?? []) {
            if (!comment.message) continue;
            const replies = (comment.comments?.data ?? []).map((r) => ({
              id: r.id,
              authorName: r.from?.name || activePage.name,
              text: r.message || '',
              createdAt: r.created_time
                ? new Date(r.created_time).toLocaleTimeString('ar-EG', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'الآن',
            }));
            collectedComments.push({
              id: comment.id,
              platform: 'facebook',
              postId: post.id,
              postTitle,
              authorName: comment.from?.name || 'متابع فيسبوك',
              message: comment.message,
              createdAt: comment.created_time
                ? new Date(comment.created_time).toLocaleTimeString('ar-EG', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'حديثاً',
              replied: replies.length > 0,
              replies,
              source: 'live_meta',
            });
          }
        }
      }

      if (activePage.instagramAccount) {
        const igUrl = new URL(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
            activePage.instagramAccount.id
          )}/media`
        );
        igUrl.searchParams.set('limit', '8');
        igUrl.searchParams.set(
          'fields',
          'id,caption,timestamp,comments.limit(15){id,text,username,timestamp,replies{id,text,username,timestamp}}'
        );
        const igRes = await fetch(igUrl.toString(), {
          headers: { Authorization: `Bearer ${activePage.accessToken}` },
        });
        if (igRes.ok) {
          const igJson = (await igRes.json()) as {
            data?: Array<{
              id: string;
              caption?: string;
              comments?: {
                data?: Array<{
                  id: string;
                  text?: string;
                  username?: string;
                  timestamp?: string;
                  replies?: {
                    data?: Array<{
                      id: string;
                      text?: string;
                      username?: string;
                      timestamp?: string;
                    }>;
                  };
                }>;
              };
            }>;
          };

          for (const media of igJson.data ?? []) {
            const postTitle = (
              media.caption || 'منشور على حساب إنستجرام'
            ).slice(0, 65);
            for (const comment of media.comments?.data ?? []) {
              if (!comment.text) continue;
              const replies = (comment.replies?.data ?? []).map((r) => ({
                id: r.id,
                authorName: r.username || activePage.instagramAccount?.username || 'LUSTER',
                text: r.text || '',
                createdAt: r.timestamp
                  ? new Date(r.timestamp).toLocaleTimeString('ar-EG', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'الآن',
              }));
              collectedComments.push({
                id: comment.id,
                platform: 'instagram',
                postId: media.id,
                postTitle,
                authorName: comment.username
                  ? `@${comment.username}`
                  : 'متابع إنستجرام',
                message: comment.text,
                createdAt: comment.timestamp
                  ? new Date(comment.timestamp).toLocaleTimeString('ar-EG', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'حديثاً',
                replied: replies.length > 0,
                replies,
                source: 'live_meta',
              });
            }
          }
        }
      }

      res.json({
        connected: true,
        pageName: activePage.name,
        comments: collectedComments,
      });
    } catch {
      res.status(500).json({
        error: 'تعذر جلب التعليقات الحية من Meta Graph API.',
      });
    }
  }));

  app.post(
    '/api/social/comments/reply',
    asyncHandler(async (req: Request, res: Response) => {
      if (!isAllowedRequestOrigin(req.headers.origin)) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }

      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = await getMetaSession(sid);
      if (!session) {
        res.status(401).json({
          error:
            'يرجى ربط حساب Meta OAuth من شاشة الإعدادات والتكاملات أولاً لإرسال الردود الفعلية على التعليقات.',
        });
        return;
      }

      const body = (req.body ?? {}) as {
        platform?: 'facebook' | 'instagram';
        commentId?: string;
        message?: string;
      };
      const commentId =
        typeof body.commentId === 'string' ? body.commentId.trim() : '';
      const message =
        typeof body.message === 'string' ? body.message.trim() : '';
      const platform = body.platform ?? 'facebook';

      if (!commentId || !message) {
        res
          .status(400)
          .json({ error: 'يرجى تحديد التعليق وكتابة نص الرد.' });
        return;
      }

      const activePage =
        session.pages.find((p) => p.id === session.selectedPageId) ??
        session.pages[0];
      if (!activePage) {
        res.status(400).json({ error: 'لا توجد صفحة فيسبوك محددة حالياً.' });
        return;
      }

      try {
        const edge =
          platform === 'instagram'
            ? `${encodeURIComponent(commentId)}/replies`
            : `${encodeURIComponent(commentId)}/comments`;

        const payload =
          platform === 'instagram'
            ? { message }
            : { message };

        const graphRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${edge}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${activePage.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
          }
        );

        const graphData = (await graphRes.json().catch(() => ({}))) as {
          id?: string;
          error?: { message?: string };
        };

        if (!graphRes.ok) {
          res.status(graphRes.status).json({
            error:
              graphData.error?.message ||
              'تعذر نشر الرد على التعليق عبر Meta Graph API.',
          });
          return;
        }

        res.json({ ok: true, replyId: graphData.id ?? null });
      } catch {
        res.status(500).json({
          error: 'تعذر الاتصال بخوادم Meta أثناء إرسال الرد على التعليق.',
        });
      }
    })
  );

  app.post('/api/social/publish', asyncHandler(async (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = await getMetaSession(sid);
    if (!session) {
      res.status(401).json({
        error:
          'يرجى ربط حساب Meta OAuth من شاشة الإعدادات والتكاملات أولاً لنشر المنشورات مباشرة على الصفحة والجروبات.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      message?: string;
      link?: string;
      imageUrl?: string;
      publishToPage?: boolean;
      publishToInstagram?: boolean;
      groupIds?: string[];
    };

    const message =
      typeof body.message === 'string' ? body.message.trim() : '';
    const link = typeof body.link === 'string' ? body.link.trim() : '';
    const imageUrl =
      typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
    const publishToPage = Boolean(body.publishToPage);
    const publishToInstagram = Boolean(body.publishToInstagram);
    const groupIds = Array.isArray(body.groupIds)
      ? body.groupIds.map((g) => String(g).trim()).filter(Boolean)
      : [];

    if (!message) {
      res.status(400).json({ error: 'يرجى كتابة محتوى المنشور أولاً.' });
      return;
    }
    if (!publishToPage && !publishToInstagram && groupIds.length === 0) {
      res.status(400).json({
        error: 'يرجى اختيار وجهة واحدة على الأقل (الصفحة أو الجروبات أو إنستجرام).',
      });
      return;
    }

    const activePage =
      session.pages.find((p) => p.id === session.selectedPageId) ??
      session.pages[0];

    const results: Array<{
      target: string;
      ok: boolean;
      postId?: string;
      error?: string;
    }> = [];

    // 1. Publish to Facebook Page
    if (publishToPage) {
      if (!activePage) {
        results.push({
          target: 'صفحة فيسبوك',
          ok: false,
          error: 'لا توجد صفحة فيسبوك محددة في الجلسة.',
        });
      } else {
        try {
          const edge = imageUrl
            ? `${encodeURIComponent(activePage.id)}/photos`
            : `${encodeURIComponent(activePage.id)}/feed`;
          const payload = imageUrl
            ? { url: imageUrl, caption: message }
            : { message, ...(link ? { link } : {}) };

          const fbRes = await fetch(
            `https://graph.facebook.com/${META_GRAPH_VERSION}/${edge}`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${activePage.accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(payload),
            }
          );
          const fbJson = (await fbRes.json().catch(() => ({}))) as {
            id?: string;
            post_id?: string;
            error?: { message?: string };
          };
          if (!fbRes.ok) {
            results.push({
              target: `صفحة: ${activePage.name}`,
              ok: false,
              error: fbJson.error?.message || 'فشل النشر على صفحة فيسبوك.',
            });
          } else {
            results.push({
              target: `صفحة: ${activePage.name}`,
              ok: true,
              postId: fbJson.post_id || fbJson.id,
            });
          }
        } catch {
          results.push({
            target: `صفحة: ${activePage.name}`,
            ok: false,
            error: 'تعذر الاتصال بخوادم فيسبوك.',
          });
        }
      }
    }

    // 2. Publish to Selected Facebook Groups
    for (const groupId of groupIds) {
      const matchedGroup = session.groups.find((g) => g.id === groupId);
      const targetLabel = matchedGroup
        ? `جروب: ${matchedGroup.name}`
        : `جروب: ${groupId}`;
      try {
        const grpRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
            groupId
          )}/feed`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session.userAccessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message,
              ...(link ? { link } : {}),
            }),
          }
        );
        const grpJson = (await grpRes.json().catch(() => ({}))) as {
          id?: string;
          error?: { message?: string };
        };
        if (!grpRes.ok) {
          results.push({
            target: targetLabel,
            ok: false,
            error:
              grpJson.error?.message ||
              'رفضت Meta Graph API النشر للجروب (تأكد من صلاحية الجروب في Meta App).',
          });
        } else {
          results.push({
            target: targetLabel,
            ok: true,
            postId: grpJson.id,
          });
        }
      } catch {
        results.push({
          target: targetLabel,
          ok: false,
          error: 'تعذر الاتصال بخوادم فيسبوك للنشر في الجروب.',
        });
      }
    }

    // 3. Publish to Instagram Business Account (requires public imageUrl per IG Graph API)
    if (publishToInstagram) {
      const igAcc = activePage?.instagramAccount;
      if (!activePage || !igAcc) {
        results.push({
          target: 'إنستجرام',
          ok: false,
          error: 'لا يوجد حساب إنستجرام أعمال مرتبط بالصفحة المحددة.',
        });
      } else if (!imageUrl) {
        results.push({
          target: `إنستجرام (@${igAcc.username || igAcc.id})`,
          ok: false,
          error: 'يتطلب النشر على إنستجرام رابط صورة عام (Image URL).',
        });
      } else {
        try {
          const createRes = await fetch(
            `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
              igAcc.id
            )}/media`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${activePage.accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                image_url: imageUrl,
                caption: message,
              }),
            }
          );
          const createJson = (await createRes.json().catch(() => ({}))) as {
            id?: string;
            error?: { message?: string };
          };
          if (!createRes.ok || !createJson.id) {
            results.push({
              target: `إنستجرام (@${igAcc.username || igAcc.id})`,
              ok: false,
              error:
                createJson.error?.message ||
                'فشل تجهيز حاوية النشر على إنستجرام.',
            });
          } else {
            const pubRes = await fetch(
              `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
                igAcc.id
              )}/media_publish`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${activePage.accessToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ creation_id: createJson.id }),
              }
            );
            const pubJson = (await pubRes.json().catch(() => ({}))) as {
              id?: string;
              error?: { message?: string };
            };
            if (!pubRes.ok) {
              results.push({
                target: `إنستجرام (@${igAcc.username || igAcc.id})`,
                ok: false,
                error:
                  pubJson.error?.message || 'فشل إتمام النشر على إنستجرام.',
              });
            } else {
              results.push({
                target: `إنستجرام (@${igAcc.username || igAcc.id})`,
                ok: true,
                postId: pubJson.id,
              });
            }
          }
        } catch {
          results.push({
            target: `إنستجرام (@${igAcc.username || igAcc.id})`,
            ok: false,
            error: 'تعذر الاتصال بخوادم إنستجرام.',
          });
        }
      }
    }

    const anyOk = results.some((r) => r.ok);
    res.status(anyOk ? 200 : 400).json({
      ok: anyOk,
      results,
    });
  }));

  // ---------------- GEMINI AI SOCIAL ASSIST (POSTS & COMMENT REPLIES) ----------------
  app.post('/api/ai-social-assist', asyncHandler(async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      mode?: 'draft_post' | 'draft_comment_reply';
      market?: 'EG' | 'SA' | 'ALL';
      targetType?: 'page' | 'groups' | 'instagram';
      productName?: string;
      goal?: string;
      commentText?: string;
      postTitle?: string;
      platform?: 'facebook' | 'instagram';
      productsContext?: unknown;
    };

    if (!isAiConfigured()) {
      res.status(503).json({
        error:
          'مسارات الذكاء الاصطناعي متوقفة: لم يُعدّ مزوّد (AI_PROVIDER ومفتاحه). باقي اللوحة يعمل طبيعياً.',
      });
      return;
    }

    try {
      const mode = body.mode ?? 'draft_post';
      let prompt = '';

      if (mode === 'draft_comment_reply') {
        prompt = `أنت مدير التواصل الاجتماعي وخدمة العملاء لعلامة LUSTER للمنظفات ومنتجات العناية بالمنزل والفنادق.
المنصة: ${body.platform === 'instagram' ? 'إنستجرام' : 'فيسبوك'}
عنوان/موضوع المنشور: ${body.postTitle || 'منشور منتجات LUSTER'}
تعليق العميل: "${body.commentText || ''}"

بيانات منتجات وأسعار LUSTER المتاحة:
${JSON.stringify(body.productsContext ?? [], null, 2)}

المطلوب:
اكتب رداً عربياً ودوداً ومختصراً ومناسباً للرد العام في التعليقات (من سطرين إلى 4 أسطر فقط).
- أجب بدقة من بيانات المنتجات والأسعار إن سأل عن سعر أو حجم أو استخدام.
- شجّع العميل بلباقة على إرسال رسالة خاصة لتأكيد الطلب أو لأسعار الجملة والكميات الكبيرة.`;
      } else {
        const marketText =
          body.market === 'EG'
            ? 'السوق المصري (بالجنيه المصري ج.م)'
            : body.market === 'SA'
            ? 'السوق السعودي (بالريال السعودي ر.س)'
            : 'أسواق مصر والسعودية';
        const targetText =
          body.targetType === 'groups'
            ? 'جروبات فيسبوك المهتمة بالتنظيف والضيافة والمنازل'
            : body.targetType === 'instagram'
            ? 'منشور إنستجرام جذاب'
            : 'منشور صفحة فيسبوك الرسمية';

        prompt = `أنت خبير تسويق ومحتوى لعلامة LUSTER للمنظفات.
اكتب منشوراً تسويقياً احترافياً باللغة العربية جاهزاً للنشر على: ${targetText}
المنتج المستهدف: ${body.productName || 'منتجات LUSTER'}
النطاق السوقي: ${marketText}
${body.goal ? `الهدف أو الزاوية المطلوبة: ${body.goal}` : ''}

بيانات المنتجات والأسعار المرجعية:
${JSON.stringify(body.productsContext ?? [], null, 2)}

المطلوب:
- عنوان قصير خاطف للانتباه في أول سطر.
- نقاط واضحة ومقنعة عن الاستخدامات والأحجام المتاحة.
- دعوة واضحة للتعليق أو مراسلة الصفحة للطلب (تجزئة وجملة).
- لا تبالغ في الرموز التعبيرية.`;
      }

      const text = (await generateText({ prompt })).trim();
      if (!text) {
        res.status(502).json({ error: 'لم يتم توليد محتوى من الذكاء الاصطناعي.' });
        return;
      }
      res.json({ text });
    } catch {
      res.status(500).json({
        error: 'تعذر توليد المحتوى عبر المساعد الذكي حالياً.',
      });
    }
  }));

  // ---------------- META UNIFIED WEBHOOK (FACEBOOK / INSTAGRAM / WHATSAPP) ----------------
  app.get('/api/webhooks/meta', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expectedToken = process.env['META_WEBHOOK_VERIFY_TOKEN'];

    if (
      mode === 'subscribe' &&
      typeof token === 'string' &&
      expectedToken &&
      token.length === expectedToken.length &&
      crypto.timingSafeEqual(
        Buffer.from(token, 'utf8'),
        Buffer.from(expectedToken, 'utf8')
      )
    ) {
      res.status(200).send(typeof challenge === 'string' ? challenge : '');
      return;
    }
    res.sendStatus(403);
  });

  app.post('/api/webhooks/meta', asyncHandler(async (req: Request, res: Response) => {
    const rawBody = (req as RequestWithRawBody).rawBody;
    const signature = req.headers['x-hub-signature-256'];
    const appSecret = process.env['META_APP_SECRET'];

    if (
      !verifyMetaWebhookSignature(
        rawBody,
        typeof signature === 'string' ? signature : undefined,
        appSecret
      )
    ) {
      res.status(403).json({ error: 'Invalid webhook signature' });
      return;
    }

    const payload = req.body as {
      object?: string;
      entry?: Array<{
        id?: string;
        messaging?: Array<{
          sender?: { id?: string };
          recipient?: { id?: string };
          timestamp?: number;
          message?: { mid?: string; text?: string };
        }>;
        changes?: Array<{
          value?: {
            metadata?: { phone_number_id?: string };
            contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
            messages?: Array<{
              id?: string;
              from?: string;
              timestamp?: string;
              text?: { body?: string };
            }>;
          };
        }>;
      }>;
    };

    const nowLabel = new Date().toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
    });

    if (payload.object === 'page' || payload.object === 'instagram') {
      const channel: 'facebook' | 'instagram' =
        payload.object === 'instagram' ? 'instagram' : 'facebook';
      for (const entry of payload.entry ?? []) {
        for (const evt of entry.messaging ?? []) {
          if (!evt.message?.text) continue;
          const event = {
            id: evt.message.mid || `meta-${Date.now()}`,
            channel,
            senderId: evt.sender?.id || 'unknown',
            senderName:
              channel === 'instagram' ? 'عميل إنستجرام' : 'عميل فيسبوك',
            text: evt.message.text,
            timestamp: nowLabel,
            recipientId: evt.recipient?.id || entry.id || '',
          };
          await recordWebhookEvent(event);
          // The loop: store, answer, deliver, escalate.
          await ingestIncomingMessage({ ...event, externalId: event.id });
        }
      }
    } else if (payload.object === 'whatsapp_business_account') {
      for (const entry of payload.entry ?? []) {
        for (const change of entry.changes ?? []) {
          const val = change.value;
          const contacts = val?.contacts ?? [];
          for (const msg of val?.messages ?? []) {
            if (!msg.text?.body) continue;
            const matchedContact = contacts.find((c) => c.wa_id === msg.from);
            const event = {
              id: msg.id || `wa-${Date.now()}`,
              channel: 'whatsapp' as const,
              senderId: msg.from || 'unknown',
              senderName:
                matchedContact?.profile?.name || msg.from || 'عميل واتساب',
              text: msg.text.body,
              timestamp: nowLabel,
              recipientId: val?.metadata?.phone_number_id || entry.id || '',
            };
            await recordWebhookEvent(event);
            await ingestIncomingMessage({ ...event, externalId: event.id });
          }
        }
      }
    }

    res.status(200).send('EVENT_RECEIVED');
  }));

  // ---------------- GEMINI AI STRATEGIST ENDPOINT ----------------
  app.post('/api/ai-strategist', asyncHandler(async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as StrategistBody;
    const mode = body.mode ?? 'market_analysis';
    const market = body.market ?? 'ALL';
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

    if (!prompt) {
      res
        .status(400)
        .json({ error: 'يرجى إدخال السؤال أو موضوع التحليل المطلوب.' });
      return;
    }

    if (!isAiConfigured()) {
      res.status(503).json({
        error:
          'مسارات الذكاء الاصطناعي متوقفة: لم يُعدّ مزوّد (AI_PROVIDER ومفتاحه). باقي اللوحة يعمل طبيعياً.',
      });
      return;
    }

    const marketLabel =
      market === 'EG'
        ? 'السوق المصري (ج.م)'
        : market === 'SA'
        ? 'السوق السعودي (ر.س)'
        : 'سوقا مصر والسعودية معاً';

    const contextBlock = body.storeContext
      ? `\nبيانات متجر LUSTER الحالية:\n${JSON.stringify(body.storeContext, null, 2)}`
      : '';

    try {
      if (mode === 'chat') {
        const historyLines = (body.history ?? [])
          .slice(-6)
          .map(
            (h) =>
              `${h.role === 'user' ? 'المستخدم' : 'المستشار الذكي'}: ${h.text}`
          )
          .join('\n');

        const fullPrompt = `النطاق السوقي المستهدف: ${marketLabel}${contextBlock}${
          historyLines ? `\n\nسياق الحوار السابق:\n${historyLines}` : ''
        }\n\nسؤال المستخدم الحالي:\n${prompt}`;

        const reply = (
          await generateText({ prompt: fullPrompt, system: SYSTEM_PROMPT })
        ).trim();
        if (!reply) {
          res.status(502).json({
            error: 'لم يتم استلام رد من المساعد الذكي، يرجى المحاولة مرة أخرى.',
          });
          return;
        }

        res.json({ mode: 'chat', reply });
        return;
      }

      const modeInstructions: Record<
        'market_analysis' | 'strategy' | 'marketing',
        string
      > = {
        market_analysis:
          'ركّز على تحليل السوق والمنافسة، وفجوة الأسعار بين التجزئة والجملة، وسلوك العملاء، والفرص غير المستغلة.',
        strategy:
          'ركّز على استراتيجيات النمو، ورفع متوسط قيمة الطلب، وتحسين تحويل المحادثات، وإدارة التسعير بين مصر والسعودية.',
        marketing:
          'ركّز على خطط الحملات التسويقية، وزوايا الإقناع، مع كتابة نص تسويقي جاهز للنشر في حقل marketingCopy.',
      };

      const fullPrompt = `المهمة: ${modeInstructions[mode]}
النطاق السوقي: ${marketLabel}
الطلب: ${prompt}${contextBlock}`;

      const parsed = await generateJson({
        prompt: fullPrompt,
        system: SYSTEM_PROMPT,
        schema: {
          type: 'object',
          properties: {
            headline: {
              type: 'string',
              description: 'عنوان تنفيذي موجز للتحليل أو الخطة',
            },
            executiveSummary: {
              type: 'string',
              description: 'ملخص تنفيذي مركز من سطرين إلى ثلاثة أسطر',
            },
            cards: {
              type: 'array',
              description: 'من 3 إلى 4 توصيات عملية مرتبة حسب الأولوية',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  insight: { type: 'string' },
                  actionStep: { type: 'string' },
                  expectedImpact: { type: 'string' },
                  tag: { type: 'string' },
                },
                required: ['title', 'insight', 'actionStep', 'expectedImpact', 'tag'],
              },
            },
            marketingCopy: {
              type: 'string',
              description: 'رسالة تسويقية أو إعلان قصير جاهز للنسخ والنشر',
            },
          },
          required: ['headline', 'executiveSummary', 'cards', 'marketingCopy'],
        },
      });
      res.json({ mode, brief: parsed });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        res.status(403).json({
          error:
            'تعذر التحقق من مفتاح Gemini API. يرجى مراجعة المفتاح في لوحة الإعدادات (Settings > Secrets).',
        });
        return;
      }
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        res.status(429).json({
          error:
            'تم تجاوز حد الاستخدام المؤقت لخدمة الذكاء الاصطناعي. يرجى الانتظار قليلاً وإعادة المحاولة.',
        });
        return;
      }
      res.status(500).json({
        error: 'حدث خطأ أثناء الاتصال بالمساعد الذكي. يرجى المحاولة مرة أخرى.',
      });
    }
  }));

  // ---------------- REAL AI SALES CHAT ASSISTANT ENDPOINT ----------------
  app.post('/api/ai-sales-reply', asyncHandler(async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      customerName?: string;
      market?: 'EG' | 'SA';
      channel?: 'whatsapp' | 'facebook' | 'instagram';
      controlMode?: 'ai' | 'needs_human' | 'human_active';
      messages?: Array<{ sender: 'customer' | 'ai' | 'human'; text: string }>;
      products?: Array<{
        name: string;
        category: string;
        availability: 'available' | 'low_stock' | 'unavailable';
        pricesBySize: Array<{ size: string; retail: string; wholesale: string; bulkWholesale: string }>;
      }>;
      knowledgeBase?: Array<{ title: string; summary: string }>;
      draftOnly?: boolean;
    };

    try {
      const result = await generateSalesReply({
        customerName: body.customerName ?? 'عميل',
        market: body.market === 'SA' ? 'SA' : 'EG',
        channel: body.channel ?? 'whatsapp',
        controlMode: body.controlMode,
        messages: body.messages ?? [],
        products: body.products ?? [],
        knowledgeBase: body.knowledgeBase ?? [],
        draftOnly: Boolean(body.draftOnly),
      });

      if (result.skipped) {
        res.json({ skipped: true, reason: result.reason });
        return;
      }
      if (!result.reply) {
        res.status(502).json({
          error: 'لم يرد المساعد الذكي بمحتوى صالح، يرجى المحاولة مرة أخرى.',
        });
        return;
      }
      res.json({
        skipped: false,
        reply: result.reply,
        shouldEscalateToHuman: Boolean(result.shouldEscalateToHuman),
        escalationReason: result.escalationReason ?? '',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof AiNotConfiguredError) {
        res.status(503).json({
          error:
            'الردود الآلية متوقفة: لم يُعدّ مزوّد الذكاء الاصطناعي (AI_PROVIDER ومفتاحه). باقي اللوحة يعمل طبيعياً.',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'تم تجاوز الحد المؤقت لطلبات الذكاء الاصطناعي، حاول بعد لحظات.',
        });
        return;
      }
      if (
        message.includes('API_KEY_INVALID') ||
        message.includes('PERMISSION_DENIED') ||
        message.includes('401')
      ) {
        res.status(403).json({ error: 'تعذر التحقق من مفتاح مزوّد الذكاء الاصطناعي.' });
        return;
      }
      res.status(500).json({ error: 'تعذر توليد رد المساعد الذكي عبر الخادم.' });
    }
  }));

  // Any async route that throws lands here instead of killing the process.
  app.use(errorHandler);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

// A rejected promise that escaped every wrapper is logged, not fatal: one bad
// request must not take the panel down for the merchant.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason instanceof Error ? reason.message : reason);
});

async function startServer(): Promise<void> {
  if (!isDbConfigured()) {
    throw new Error(
      'MISSING_DATABASE_URL: set DATABASE_URL (Postgres). All application state lives in Postgres; there is no in-memory fallback.'
    );
  }
  await assertDatabaseReady();
  await ensureAdminUser();
  await pruneExpiredAuthSessions();
  await pruneExpiredMetaArtifacts();

  const app = await createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LUSTER server listening on http://0.0.0.0:${PORT}`);
  });
}

// On Vercel the Express app is exported from api/index.ts and the platform
// owns the listener, so never call listen there.
if (!process.env['VERCEL']) {
  startServer().catch((error: unknown) => {
    console.error(
      'Failed to start LUSTER server:',
      error instanceof Error ? error.message : error
    );
    process.exit(1);
  });
}
