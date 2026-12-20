export interface MetaPageItem {
  id: string;
  name: string;
  instagramAccount: {
    id: string;
    username?: string;
    name?: string;
  } | null;
}

export interface MetaGroupItem {
  id: string;
  name: string;
  privacy?: string;
  administrator?: boolean;
}

export interface MetaWhatsAppNumberItem {
  id: string;
  displayPhoneNumber: string;
  verifiedName?: string;
  wabaId?: string;
}

export interface MetaWebhookEventItem {
  id: string;
  channel: 'facebook' | 'instagram' | 'whatsapp';
  senderId: string;
  senderName: string;
  text: string;
  timestamp: string;
  recipientId: string;
}

export interface MetaIntegrationsStatus {
  oauthConfigured: boolean;
  metaConnected: boolean;
  whatsappConnected: boolean;
  whatsappEnvConfigured: boolean;
  webhookVerifyConfigured: boolean;
  /**
   * Whether Meta currently lists our app as subscribed to the connected page.
   * null while nothing is connected or the read failed.
   */
  webhookSubscribed: boolean | null;
  /** A Meta session exists but its 60-day token window has passed. */
  sessionExpired: boolean;
  pages: MetaPageItem[];
  groups: MetaGroupItem[];
  selectedPageId: string | null;
  whatsappNumbers: MetaWhatsAppNumberItem[];
  selectedWhatsAppPhoneId: string | null;
  recentWebhookEvents: MetaWebhookEventItem[];
}

export interface LiveMetaComment {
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
}

export interface PublishTargetResult {
  target: string;
  ok: boolean;
  postId?: string;
  error?: string;
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export async function fetchMetaIntegrationsStatus(): Promise<MetaIntegrationsStatus> {
  const res = await fetch('/api/integrations/meta/status', {
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error('تعذر جلب حالة التكاملات من الخادم.');
  }
  return (await res.json()) as MetaIntegrationsStatus;
}

export async function fetchMetaAuthorizeUrl(): Promise<string> {
  const res = await fetch('/api/auth/meta/url', {
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
  };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'تعذر إنشاء رابط تفويض Meta.');
  }
  return data.url;
}

export async function selectMetaChannel(payload: {
  pageId?: string;
  whatsappPhoneId?: string;
}): Promise<void> {
  const res = await fetch('/api/integrations/meta/select', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'تعذر حفظ القناة المحددة.');
  }
}

export async function sendMetaTestMessage(payload: {
  channel: 'whatsapp' | 'facebook' | 'instagram';
  recipientId: string;
  message: string;
}): Promise<{ messageId: string | null }> {
  const res = await fetch('/api/integrations/meta/send', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    messageId?: string | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'فشل إرسال الرسالة عبر Meta API.');
  }
  return { messageId: data.messageId ?? null };
}

export async function resubscribeMetaWebhook(): Promise<void> {
  const res = await fetch('/api/integrations/meta/subscribe', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'تعذر توصيل أحداث الصفحة.');
  }
}

export async function disconnectMetaAccount(): Promise<void> {
  const res = await fetch('/api/auth/meta/logout', {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error('تعذر فصل حساب Meta.');
  }
}

export async function fetchLiveMetaComments(): Promise<{
  connected: boolean;
  pageName: string | null;
  comments: LiveMetaComment[];
}> {
  const res = await fetch('/api/social/posts', {
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as {
    connected?: boolean;
    pageName?: string | null;
    comments?: LiveMetaComment[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'تعذر تحميل التعليقات من Meta.');
  }
  return {
    connected: Boolean(data.connected),
    pageName: data.pageName ?? null,
    comments: data.comments ?? [],
  };
}

export async function replyToMetaComment(payload: {
  platform: 'facebook' | 'instagram';
  commentId: string;
  message: string;
}): Promise<{ replyId: string | null }> {
  const res = await fetch('/api/social/comments/reply', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    replyId?: string | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'تعذر إرسال الرد على التعليق.');
  }
  return { replyId: data.replyId ?? null };
}

export async function publishMetaSocialPost(payload: {
  message: string;
  link?: string;
  imageUrl?: string;
  publishToPage: boolean;
  publishToInstagram: boolean;
  groupIds: string[];
}): Promise<{ ok: boolean; results: PublishTargetResult[] }> {
  const res = await fetch('/api/social/publish', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    results?: PublishTargetResult[];
    error?: string;
  };
  if (!res.ok && !data.results) {
    throw new Error(data.error || 'تعذر نشر المنشور عبر Meta.');
  }
  return {
    ok: Boolean(data.ok),
    results: data.results ?? [],
  };
}

export async function requestAiSocialAssist(payload: {
  mode: 'draft_post' | 'draft_comment_reply';
  market?: 'EG' | 'SA' | 'ALL';
  targetType?: 'page' | 'groups' | 'instagram';
  productName?: string;
  goal?: string;
  commentText?: string;
  postTitle?: string;
  platform?: 'facebook' | 'instagram';
  productsContext?: unknown;
}): Promise<string> {
  const res = await fetch('/api/ai-social-assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    text?: string;
    error?: string;
  };
  if (!res.ok || !data.text) {
    throw new Error(data.error || 'تعذر توليد النص بالذكاء الاصطناعي.');
  }
  return data.text;
}

