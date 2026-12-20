/**
 * Meta Graph API calls.
 *
 * The transport is injectable so the inbox loop can be tested end to end
 * without a Meta app: the verification script swaps in a fake sender and
 * asserts exactly what would have been sent to which recipient.
 */

const GRAPH_VERSION = 'v21.0';
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export type MetaChannel = 'facebook' | 'instagram' | 'whatsapp';

export interface GraphSendInput {
  channel: MetaChannel;
  recipientId: string;
  text: string;
  accessToken: string;
  pageId?: string | null;
  instagramId?: string | null;
  phoneNumberId?: string | null;
}

export interface GraphSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

export type GraphSender = (input: GraphSendInput) => Promise<GraphSendResult>;

async function realSend(input: GraphSendInput): Promise<GraphSendResult> {
  try {
    if (input.channel === 'whatsapp') {
      if (!input.phoneNumberId) {
        return { ok: false, error: 'لا يوجد رقم واتساب مربوط.' };
      }
      const response = await fetch(
        `${GRAPH_BASE}/${encodeURIComponent(input.phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${input.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: input.recipientId,
            type: 'text',
            text: { body: input.text },
          }),
        }
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
        messages?: Array<{ id: string }>;
      };
      if (!response.ok) {
        return { ok: false, error: data.error?.message || 'فشل إرسال رسالة واتساب.' };
      }
      return { ok: true, messageId: data.messages?.[0]?.id };
    }

    const edge =
      input.channel === 'instagram' && input.instagramId
        ? `${encodeURIComponent(input.instagramId)}/messages`
        : `${encodeURIComponent(input.pageId ?? '')}/messages`;

    const response = await fetch(`${GRAPH_BASE}/${edge}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { id: input.recipientId },
        messaging_type: 'RESPONSE',
        message: { text: input.text },
      }),
    });
    const data = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
      message_id?: string;
    };
    if (!response.ok) {
      return { ok: false, error: data.error?.message || 'فشل إرسال الرسالة عبر Meta.' };
    }
    return { ok: true, messageId: data.message_id };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بخوادم Meta.' };
  }
}

let override: GraphSender | null = null;

export function setGraphSender(sender: GraphSender | null): void {
  override = sender;
}

export function graphSend(input: GraphSendInput): Promise<GraphSendResult> {
  return (override ?? realSend)(input);
}

/**
 * Reads which apps the Page is currently sending webhook events to. The
 * connect flow's success is judged by this, not by the call above returning
 * 200: Meta can accept the subscribe request and still not list the app.
 */
export async function getPageSubscription(
  pageId: string,
  accessToken: string
): Promise<{ subscribed: boolean; appIds: string[]; error?: string }> {
  try {
    const response = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(pageId)}/subscribed_apps`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const data = (await response.json().catch(() => ({}))) as {
      data?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!response.ok) {
      return {
        subscribed: false,
        appIds: [],
        error: data.error?.message || 'تعذر قراءة اشتراك الصفحة في التطبيق.',
      };
    }
    const appIds = (data.data ?? [])
      .map((entry) => entry.id)
      .filter((id): id is string => Boolean(id));
    const ourAppId = (process.env['META_APP_ID'] || '').trim();
    return { subscribed: Boolean(ourAppId) && appIds.includes(ourAppId), appIds };
  } catch {
    return {
      subscribed: false,
      appIds: [],
      error: 'تعذر الاتصال بخوادم Meta لقراءة اشتراك الصفحة.',
    };
  }
}

/** Without this, Meta never delivers messages for the page to our webhook. */
export async function subscribePageToApp(
  pageId: string,
  accessToken: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(pageId)}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,feed`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      return { ok: false, error: data.error?.message || 'تعذر اشتراك التطبيق في الصفحة.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بخوادم Meta لاشتراك الصفحة.' };
  }
}
