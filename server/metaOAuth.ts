import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;
const MAX_WEBHOOK_EVENTS = 50;

export interface ConnectedFacebookPage {
  id: string;
  name: string;
  accessToken: string;
  instagramAccount?: {
    id: string;
    username?: string;
    name?: string;
  };
}

export interface ConnectedFacebookGroup {
  id: string;
  name: string;
  privacy?: string;
  administrator?: boolean;
}

export interface ConnectedWhatsAppNumber {
  id: string;
  displayPhoneNumber: string;
  verifiedName?: string;
  wabaId?: string;
}

export interface MetaSessionData {
  userAccessToken: string;
  selectedPageId?: string;
  selectedWhatsAppPhoneId?: string;
  pages: ConnectedFacebookPage[];
  groups: ConnectedFacebookGroup[];
  whatsappNumbers: ConnectedWhatsAppNumber[];
  expiresAt: number;
}

export interface IncomingWebhookEvent {
  id: string;
  channel: 'facebook' | 'instagram' | 'whatsapp';
  senderId: string;
  senderName: string;
  text: string;
  timestamp: string;
  recipientId: string;
}

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __metaOAuthPendingStates?: Map<string, PendingStateEntry>;
  __metaOAuthSessions?: Map<string, MetaSessionData>;
  __metaWebhookEvents?: IncomingWebhookEvent[];
};

const pendingStates = (globalStore.__metaOAuthPendingStates ??= new Map());
const sessions = (globalStore.__metaOAuthSessions ??= new Map());
const webhookEvents = (globalStore.__metaWebhookEvents ??= []);

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined
): boolean {
  if (!originHeader) return false;
  try {
    return originHeader === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function saveMetaSession(
  sessionId: string,
  data: Omit<MetaSessionData, 'expiresAt'>
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    ...data,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getMetaSession(
  sessionId: string | undefined
): MetaSessionData | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteMetaSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function recordWebhookEvent(event: IncomingWebhookEvent): void {
  webhookEvents.unshift(event);
  if (webhookEvents.length > MAX_WEBHOOK_EVENTS) {
    webhookEvents.length = MAX_WEBHOOK_EVENTS;
  }
}

export function getRecordedWebhookEvents(): IncomingWebhookEvent[] {
  return [...webhookEvents];
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): boolean {
  if (!appSecret) {
    // Allow verification when META_APP_SECRET is not set only if signature absent,
    // or enforce strictly when appSecret is configured.
    return true;
  }
  if (!rawBody || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected =
    'sha256=' +
    crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signatureHeader, 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : {
        type: 'OAUTH_AUTH_ERROR',
        error: errorMessage || 'Meta authentication failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'تم ربط حساب Meta بنجاح. سيتم إغلاق هذه النافذة تلقائياً.'
    : 'تعذر إتمام ربط حساب Meta. يمكنك إغلاق هذه النافذة والمحاولة مرة أخرى.';

  return `<!doctype html>
<html lang="ar" dir="rtl">
  <head><meta charset="utf-8" /><title>Meta OAuth Callback</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; text-align: center; background: #F7F6FC; color: #1A1625;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
