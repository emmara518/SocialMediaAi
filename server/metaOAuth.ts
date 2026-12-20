import crypto from 'node:crypto';
import { many, one, query } from './db.ts';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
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

/**
 * OAuth state, Meta sessions and webhook events live in Postgres.
 * They used to sit in process memory, which lost the Meta link on every
 * restart and made more than one instance impossible.
 */

export async function createOAuthState(): Promise<{ state: string; nonce: string }> {
  await pruneExpiredMetaArtifacts();
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  await query(
    'insert into oauth_states (state, nonce_hash, expires_at) values ($1, $2, $3)',
    [state, sha256Hex(nonce), new Date(Date.now() + STATE_TTL_MS)]
  );
  return { state, nonce };
}

export async function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): Promise<boolean> {
  if (!incomingState || !cookieNonce) return false;

  const row = await one<{ nonce_hash: string; expired: boolean }>(
    `delete from oauth_states
      where state = $1
      returning nonce_hash, (expires_at <= now()) as expired`,
    [incomingState]
  );
  if (!row || row.expired) return false;

  const expected = Buffer.from(row.nonce_hash, 'utf8');
  const actual = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
  );
}

export async function saveMetaSession(
  sessionId: string,
  data: Omit<MetaSessionData, 'expiresAt'>
): Promise<void> {
  await query(
    `insert into meta_sessions (id, data, expires_at)
     values ($1, $2::jsonb, $3)
     on conflict (id) do update set data = excluded.data, expires_at = excluded.expires_at`,
    [sessionId, JSON.stringify(data), new Date(Date.now() + SESSION_TTL_MS)]
  );
}

export async function getMetaSession(
  sessionId: string | undefined
): Promise<MetaSessionData | null> {
  if (!sessionId) return null;
  const row = await one<{ data: Omit<MetaSessionData, 'expiresAt'>; expires_at: Date }>(
    'select data, expires_at from meta_sessions where id = $1 and expires_at > now()',
    [sessionId]
  );
  if (!row) return null;
  return { ...row.data, expiresAt: new Date(row.expires_at).getTime() };
}

/**
 * True when a Meta session exists but has passed its expiry. getMetaSession
 * hides expired rows, so without this an expired connection looks exactly like
 * one that was never made, and the panel cannot tell the operator to reconnect.
 */
export async function hasExpiredMetaSession(sessionId: string | undefined): Promise<boolean> {
  if (!sessionId) return false;
  const row = await one<{ expired: boolean }>(
    'select (expires_at <= now()) as expired from meta_sessions where id = $1',
    [sessionId]
  );
  return Boolean(row?.expired);
}

export async function deleteMetaSession(sessionId: string | undefined): Promise<void> {
  if (!sessionId) return;
  await query('delete from meta_sessions where id = $1', [sessionId]);
}

export async function recordWebhookEvent(
  event: IncomingWebhookEvent
): Promise<void> {
  await query(
    `insert into webhook_events (id, channel, sender_id, sender_name, body, recipient_id)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (id) do nothing`,
    [event.id, event.channel, event.senderId, event.senderName, event.text, event.recipientId]
  );
}

export async function getRecordedWebhookEvents(): Promise<IncomingWebhookEvent[]> {
  const rows = await many<{
    id: string;
    channel: IncomingWebhookEvent['channel'];
    sender_id: string;
    sender_name: string;
    body: string;
    recipient_id: string;
    label: string;
  }>(
    `select id, channel, sender_id, sender_name, body, recipient_id,
            to_char(received_at at time zone 'Africa/Cairo', 'HH24:MI') as label
       from webhook_events
      order by received_at desc
      limit $1`,
    [MAX_WEBHOOK_EVENTS]
  );
  return rows.map((row) => ({
    id: row.id,
    channel: row.channel,
    senderId: row.sender_id,
    senderName: row.sender_name,
    text: row.body,
    timestamp: row.label,
    recipientId: row.recipient_id,
  }));
}

export async function pruneExpiredMetaArtifacts(): Promise<void> {
  await query('delete from oauth_states where expires_at <= now()');
  await query('delete from meta_sessions where expires_at <= now()');
}

/**
 * Fail closed: without META_APP_SECRET there is no way to prove a webhook came
 * from Meta, so every event is rejected. The previous version returned true
 * when the secret was missing, which let anyone POST fake customer messages.
 */
export function verifyMetaWebhookSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): boolean {
  if (!appSecret) {
    console.error(
      'Rejected Meta webhook: META_APP_SECRET is not configured, so the signature cannot be verified.'
    );
    return false;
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
  errorMessage?: string,
  webhookSubscriptionOk?: boolean
): string {
  // The person on the other side of this window is the shop owner, not an
  // engineer: Meta's own error text (English, sometimes an OAuth code) never
  // reaches them. It is logged for whoever runs the app.
  if (!success && errorMessage) {
    console.warn('[meta-oauth] callback failed:', errorMessage);
  }
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', webhookSubscriptionOk: webhookSubscriptionOk !== false }
    : {
        type: 'OAUTH_AUTH_ERROR',
        error: 'الربط مكتملش. جرّب تاني من الشاشة.',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? webhookSubscriptionOk === false
      ? 'تم الربط، بس الأحداث مش متوصلة. اقفل النافذة واضغط «إعادة محاولة توصيل الأحداث» في الإعدادات.'
      : 'تم الربط. هتقفل النافذة لوحدها.'
    : 'الربط مكتملش. اقفل النافذة وجرّب تاني.';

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
