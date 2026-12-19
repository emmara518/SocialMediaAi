import { MarketCode, PricingTier, ProductPriceMatrix } from '../types/luster';

export const MARKET_META: Record<
  MarketCode,
  { label: string; currencyCode: string; currencySymbol: string; flag: string }
> = {
  EG: {
    label: 'مصر',
    currencyCode: 'EGP',
    currencySymbol: 'ج.م',
    flag: '🇪🇬',
  },
  SA: {
    label: 'السعودية',
    currencyCode: 'SAR',
    currencySymbol: 'ر.س',
    flag: '🇸🇦',
  },
};

export const PRICING_TIER_META: Record<
  PricingTier,
  { label: string; description: string }
> = {
  retail: {
    label: 'تجزئة',
    description: 'سعر المستهلك النهائي',
  },
  wholesale: {
    label: 'جملة',
    description: 'طلبات المتاجر والتوزيع (10+ وحدات)',
  },
  bulk_wholesale: {
    label: 'جملة الجملة',
    description: 'الكميات الكبرى والموزعين المعتمدين',
  },
};

/**
 * Resolves a unit price from the dynamic pricing matrices (never hardcoded in UI).
 * Returns null if no price is configured for the selected product/size/market/tier.
 */
export function resolveUnitPrice(
  matrices: ProductPriceMatrix[],
  productId: string,
  size: string,
  market: MarketCode,
  tier: PricingTier
): number | null {
  const matrix = matrices.find((m) => m.productId === productId);
  if (!matrix) return null;
  const sizePricing = matrix.bySize[size];
  if (!sizePricing) return null;
  const marketPricing = sizePricing[market];
  if (!marketPricing) return null;
  const value = marketPricing[tier];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function formatCurrency(amount: number | null, market: MarketCode): string {
  if (amount === null || !Number.isFinite(amount)) {
    return 'غير محدد';
  }
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(amount);
  return `${formatted} ${MARKET_META[market].currencySymbol}`;
}

export function calculateOrderTotal(
  items: Array<{ productId: string; size: string; quantity: number }>,
  matrices: ProductPriceMatrix[],
  market: MarketCode,
  tier: PricingTier
): { total: number | null; allPriced: boolean } {
  let sum = 0;
  let allPriced = items.length > 0;
  for (const item of items) {
    const unit = resolveUnitPrice(matrices, item.productId, item.size, market, tier);
    if (unit === null) {
      allPriced = false;
    } else {
      sum += unit * item.quantity;
    }
  }
  return { total: allPriced ? sum : null, allPriced };
}
