import { many } from '../db.ts';
import type { MarketCode, PricingTier, ProductAvailability } from '../../src/types/luster.ts';

/**
 * The price catalogue the sales assistant is allowed to quote.
 * Prices come from product_prices, never from the model: the prompt tells it to
 * use these numbers exactly and to invent none.
 */

export interface CatalogSizePrices {
  size: string;
  retail: string;
  wholesale: string;
  bulkWholesale: string;
}

export interface CatalogProduct {
  name: string;
  category: string;
  availability: ProductAvailability;
  pricesBySize: CatalogSizePrices[];
}

const CURRENCY_SYMBOL: Record<MarketCode, string> = { EG: 'ج.م', SA: 'ر.س' };

function formatPrice(amount: number | null, market: MarketCode): string {
  if (amount === null || !Number.isFinite(amount)) return 'غير محدد';
  const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(amount);
  return `${formatted} ${CURRENCY_SYMBOL[market]}`;
}

export async function buildCatalogSnapshot(market: MarketCode): Promise<CatalogProduct[]> {
  const products = await many<{
    id: string;
    name: string;
    category: string;
    availability: ProductAvailability;
    sizes: string[];
  }>('select id, name, category, availability, sizes from products order by created_at asc, id asc');

  const prices = await many<{
    product_id: string;
    size: string;
    tier: PricingTier;
    price: string;
  }>('select product_id, size, tier, price from product_prices where market = $1', [market]);

  const index = new Map<string, Partial<Record<PricingTier, number>>>();
  for (const row of prices) {
    const key = `${row.product_id}|${row.size}`;
    const entry = index.get(key) ?? {};
    entry[row.tier] = Number(row.price);
    index.set(key, entry);
  }

  return products.map((product) => ({
    name: product.name,
    category: product.category,
    availability: product.availability,
    pricesBySize: (product.sizes ?? []).map((size) => {
      const entry = index.get(`${product.id}|${size}`) ?? {};
      return {
        size,
        retail: formatPrice(entry.retail ?? null, market),
        wholesale: formatPrice(entry.wholesale ?? null, market),
        bulkWholesale: formatPrice(entry.bulk_wholesale ?? null, market),
      };
    }),
  }));
}
