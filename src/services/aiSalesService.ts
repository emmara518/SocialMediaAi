import {
  ChatMessage,
  ConversationControlMode,
  KnowledgeEntry,
  MarketCode,
  Product,
  ProductPriceMatrix,
} from '../types/luster';
import { formatCurrency, resolveUnitPrice } from './pricingService';

export interface AiSalesReplyResult {
  skipped: boolean;
  reason?: string;
  reply?: string;
  shouldEscalateToHuman?: boolean;
  escalationReason?: string;
}

export async function requestRealAiSalesReply(params: {
  customerName: string;
  market: MarketCode;
  channel?: 'whatsapp' | 'facebook' | 'instagram';
  controlMode: ConversationControlMode;
  messages: ChatMessage[];
  products: Product[];
  priceMatrices: ProductPriceMatrix[];
  knowledgeBase: KnowledgeEntry[];
  draftOnly?: boolean;
}): Promise<AiSalesReplyResult> {
  const catalogSnapshot = params.products.map((p) => ({
    name: p.name,
    category: p.category,
    availability: p.availability,
    pricesBySize: p.sizes.map((sz) => ({
      size: sz,
      retail: formatCurrency(
        resolveUnitPrice(params.priceMatrices, p.id, sz, params.market, 'retail'),
        params.market
      ),
      wholesale: formatCurrency(
        resolveUnitPrice(
          params.priceMatrices,
          p.id,
          sz,
          params.market,
          'wholesale'
        ),
        params.market
      ),
      bulkWholesale: formatCurrency(
        resolveUnitPrice(
          params.priceMatrices,
          p.id,
          sz,
          params.market,
          'bulk_wholesale'
        ),
        params.market
      ),
    })),
  }));

  const activeKb = params.knowledgeBase
    .filter((k) => k.active)
    .map((k) => ({ title: k.title, summary: k.summary }));

  const res = await fetch('/api/ai-sales-reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      customerName: params.customerName,
      market: params.market,
      channel: params.channel ?? 'whatsapp',
      controlMode: params.controlMode,
      messages: params.messages.map((m) => ({
        sender: m.sender,
        text: m.text,
      })),
      products: catalogSnapshot,
      knowledgeBase: activeKb,
      draftOnly: Boolean(params.draftOnly),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as AiSalesReplyResult & {
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error || 'تعذر تشغيل المساعد الذكي لهذه المحادثة.');
  }

  return data;
}
