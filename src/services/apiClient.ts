import type {
  BootstrapPayload,
  ChatAttachment,
  Conversation,
  IntegrationSettings,
  KnowledgeEntry,
  MarketCode,
  Order,
  PricingTier,
  Product,
  ProductAvailability,
  ProductCategory,
  ProductPriceMatrix,
} from '../types/luster';

/**
 * The only place the browser talks to the server data API.
 * 401 raises UnauthorizedError and fires 'luster:unauthorized' so the auth gate
 * can take over without every screen handling it.
 */

export class UnauthorizedError extends Error {
  constructor() {
    super('UNAUTHORIZED');
    this.name = 'UnauthorizedError';
  }
}

export class ApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export const UNAUTHORIZED_EVENT = 'luster:unauthorized';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError('تعذر الاتصال بالخادم. تحقق من الشبكة.');
  }

  if (res.status === 401) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new UnauthorizedError();
  }

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new ApiError(data.error || 'تعذر إتمام الطلب.');
  }
  return data as T;
}

function post<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function patch<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
}

export interface SessionUser {
  id: string;
  email: string;
}

export const dataApi = {
  me: () => request<{ user: SessionUser }>('/api/me'),
  login: (email: string, password: string) =>
    post<{ ok: boolean; email: string }>('/api/login', { email, password }),
  logout: () => post<{ ok: boolean }>('/api/logout'),

  bootstrap: () => request<BootstrapPayload>('/api/bootstrap'),

  markConversationRead: (id: string) =>
    post<{ conversation: Conversation }>(`/api/conversations/${encodeURIComponent(id)}/read`),
  takeOverConversation: (id: string) =>
    post<{ conversation: Conversation }>(`/api/conversations/${encodeURIComponent(id)}/takeover`),
  releaseConversationToAI: (id: string) =>
    post<{ conversation: Conversation }>(`/api/conversations/${encodeURIComponent(id)}/release`),
  sendMessage: (id: string, payload: { text: string; attachment?: ChatAttachment }) =>
    post<{ conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(id)}/messages`,
      payload
    ),

  createOrder: (payload: {
    id?: string;
    conversationId: string;
    productId: string;
    size: string;
    quantity: number;
    pricingTier: PricingTier;
  }) => post<{ order: Order }>('/api/orders', payload),
  approveOrder: (id: string) =>
    post<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}/approve`),
  requestOrderChanges: (id: string, note: string) =>
    post<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}/request-changes`, { note }),
  rejectOrder: (id: string, reason: string) =>
    post<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}/reject`, { reason }),

  setProductCost: (productId: string, payload: { market: MarketCode; size: string; unitCost: number; effectiveFrom?: string }) =>
    post<{ cost: { unitCost: number; effectiveFrom: string }; costs: Array<{ unitCost: number; effectiveFrom: string; size: string; market: MarketCode }> }>(
      `/api/products/${encodeURIComponent(productId)}/cost`,
      payload
    ),
  listProductCosts: (productId: string) =>
    request<{ costs: Array<{ productId: string; market: MarketCode; size: string; unitCost: number; effectiveFrom: string }> }>(
      `/api/products/${encodeURIComponent(productId)}/costs`
    ),
  setOrderFulfilment: (
    orderId: string,
    payload: {
      paymentMethod?: 'cod' | 'prepaid' | null;
      codStatus?: 'pending' | 'collected' | 'refused' | 'returned' | 'partial_return' | 'n_a' | null;
      shippingCost?: number | null;
      shippingCharged?: number | null;
      codFee?: number | null;
    }
  ) => patch<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/fulfilment`, payload),
  setConversationOutcome: (
    conversationId: string,
    payload: { disposition: 'won' | 'lost' | 'open' | 'abandoned'; lostReason?: string | null }
  ) =>
    patch<{ conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/outcome`,
      payload
    ),

  addProduct: (payload: {
    id?: string;
    name: string;
    sku: string;
    category: ProductCategory;
    description: string;
    sizes: string[];
    availability: ProductAvailability;
    initialPrices?: Record<MarketCode, Partial<Record<PricingTier, number>>>;
  }) => post<{ product: Product; priceMatrix: ProductPriceMatrix }>('/api/products', payload),
  setProductPrice: (
    productId: string,
    payload: { size: string; market: MarketCode; tier: PricingTier; price: number }
  ) =>
    patch<{ priceMatrix: ProductPriceMatrix }>(
      `/api/products/${encodeURIComponent(productId)}/price`,
      payload
    ),
  setProductAvailability: (productId: string, availability: ProductAvailability) =>
    patch<{ product: Product }>(
      `/api/products/${encodeURIComponent(productId)}/availability`,
      { availability }
    ),

  addKnowledgeEntry: (entry: Omit<KnowledgeEntry, 'id' | 'updatedAt'>) =>
    post<{ entry: KnowledgeEntry }>('/api/knowledge', entry),
  toggleKnowledgeEntry: (id: string) =>
    patch<{ entry: KnowledgeEntry }>(`/api/knowledge/${encodeURIComponent(id)}/toggle`, {}),

  updateSettings: (patchBody: Partial<IntegrationSettings>) =>
    patch<{ settings: IntegrationSettings }>('/api/settings', patchBody),

  markAllNotificationsRead: () => post<{ ok: boolean }>('/api/notifications/read-all'),
};
