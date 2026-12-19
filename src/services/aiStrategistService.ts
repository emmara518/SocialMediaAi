import { MarketCode } from '../types/luster';

export type StrategistMode = 'market_analysis' | 'strategy' | 'marketing';

export interface StrategistCard {
  title: string;
  insight: string;
  actionStep: string;
  expectedImpact: string;
  tag: string;
}

export interface StrategistBrief {
  headline: string;
  executiveSummary: string;
  cards: StrategistCard[];
  marketingCopy: string;
}

export interface StrategistStoreSnapshot {
  productsCount: number;
  products: Array<{
    name: string;
    category: string;
    availability: string;
    sizes: string[];
  }>;
  ordersSummary: {
    total: number;
    pendingApproval: number;
    approved: number;
    changesRequested: number;
    rejected: number;
    egOrders: number;
    saOrders: number;
  };
  conversationsSummary: {
    total: number;
    unread: number;
    needsHuman: number;
    humanActive: number;
  };
}

export async function requestStrategistBrief(params: {
  mode: StrategistMode;
  market: MarketCode | 'ALL';
  prompt: string;
  storeContext: StrategistStoreSnapshot;
}): Promise<StrategistBrief> {
  const res = await fetch('/api/ai-strategist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = (await res.json().catch(() => ({}))) as {
    brief?: StrategistBrief;
    error?: string;
  };

  if (!res.ok || !data.brief) {
    throw new Error(
      data.error || 'تعذر الحصول على التحليل من المساعد الذكي.'
    );
  }

  return data.brief;
}

export async function sendStrategistChat(params: {
  market: MarketCode | 'ALL';
  prompt: string;
  storeContext: StrategistStoreSnapshot;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<string> {
  const res = await fetch('/api/ai-strategist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'chat',
      ...params,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    reply?: string;
    error?: string;
  };

  if (!res.ok || !data.reply) {
    throw new Error(
      data.error || 'تعذر استلام الرد من المساعد الذكي.'
    );
  }

  return data.reply;
}

export interface StoredChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  market?: string;
  created_at?: string;
}

/**
 * The advisor conversation lives in Postgres, per signed-in account, so it is
 * still there after a reload, another device or a new deploy. Read it on mount,
 * append on every turn, and never delete: the history is the operator's.
 */
export async function fetchStrategistChat(
  market: MarketCode | 'ALL'
): Promise<StoredChatTurn[]> {
  const res = await fetch(`/api/strategist/chat?market=${encodeURIComponent(market)}`, {
    credentials: 'same-origin',
  });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as { turns?: StoredChatTurn[] };
  return Array.isArray(data.turns) ? data.turns : [];
}

export async function saveStrategistChatTurn(turn: {
  role: 'user' | 'assistant';
  text: string;
  market: MarketCode | 'ALL';
}): Promise<void> {
  await fetch('/api/strategist/chat', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: turn.role,
      text: turn.text,
      market: turn.market === 'ALL' ? 'EG' : turn.market,
    }),
  }).catch(() => undefined);
}
