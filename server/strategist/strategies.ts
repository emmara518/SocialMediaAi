import { many, one } from '../db.ts';
import type { MarketCode, PricingTier } from '../../src/types/luster.ts';
import { computeMetrics } from './metrics.ts';

/**
 * Strategy templates (spec §7) — all computed, none guessed.
 *
 * Every template returns the arithmetic it used, and refuses a suggestion that
 * breaks the merchant's minimum margin (15%, his decision). A template that
 * cannot be computed from real costs says so instead of inventing a number.
 */

export const MIN_MARGIN_PCT = 0.15;

export type StrategyTemplate = 'pricing_ladder' | 'bundle' | 'threshold_offer';

export interface StrategyResult {
  template: StrategyTemplate;
  ok: boolean;
  currency: 'EGP' | 'SAR';
  steps: Array<{ label: string; value: number; unit: 'money' | 'pct'; note?: string }>;
  impact?: { formulaId: string; value: number; unit: string; inputs: Record<string, number> };
  warnings: string[];
  rejectedReason?: string;
}

const CURRENCY: Record<MarketCode, 'EGP' | 'SAR'> = { EG: 'EGP', SA: 'SAR' };

async function latestCost(productId: string, market: MarketCode, size: string): Promise<number | null> {
  const row = await one<{ unit_cost: string }>(
    `select unit_cost from product_costs
      where product_id = $1 and market = $2 and size = $3 and effective_from <= now()
      order by effective_from desc limit 1`,
    [productId, market, size]
  );
  if (row) return Number(row.unit_cost);
  const fallback = await one<{ unit_cost: string }>(
    `select unit_cost from order_items
      where product_id = $1 and size = $2 and unit_cost is not null
      order by unit_cost desc limit 1`,
    [productId, size]
  );
  return fallback ? Number(fallback.unit_cost) : null;
}

async function priceOf(
  productId: string,
  market: MarketCode,
  size: string,
  tier: PricingTier
): Promise<number | null> {
  const row = await one<{ price: string }>(
    `select price from product_prices where product_id = $1 and market = $2 and size = $3 and tier = $4`,
    [productId, market, size, tier]
  );
  return row ? Number(row.price) : null;
}

/** price_ladder: retail keeps the margin, wholesale and bulk step down safely. */
export async function pricingLadder(input: {
  productId: string;
  size: string;
  market: MarketCode;
}): Promise<StrategyResult> {
  const cost = await latestCost(input.productId, input.market, input.size);
  const retail = await priceOf(input.productId, input.market, input.size, 'retail');
  const currency = CURRENCY[input.market];

  if (cost === null || retail === null) {
    return {
      template: 'pricing_ladder',
      ok: false,
      currency,
      steps: [],
      warnings: [],
      rejectedReason:
        cost === null
          ? 'مفيش تكلفة مسجّلة للمنتج/الحجم ده — سجّلها الأول، مفيش سلم أسعار بدون تكلفة.'
          : 'مفيش سعر تجزئة مسجّل للحجم ده.',
    };
  }

  const floor = cost / (1 - MIN_MARGIN_PCT);
  const ladder: Array<{ tier: PricingTier; label: string; price: number }> = [
    { tier: 'retail', label: 'تجزئة', price: retail },
    { tier: 'wholesale', label: 'جملة', price: Math.round(retail * 0.85 * 100) / 100 },
    { tier: 'bulk_wholesale', label: 'جملة الجملة', price: Math.round(retail * 0.72 * 100) / 100 },
  ];

  const warnings: string[] = [];
  const steps = ladder.map((step) => {
    const marginPct = (step.price - cost) / step.price;
    if (step.price < floor) {
      warnings.push(`${step.label}: ${Math.round(step.price)} أقل من الحد الآمن ${Math.round(floor)} (هامش ${Math.round(marginPct * 100)}٪).`);
    }
    return {
      label: step.label,
      value: step.price,
      unit: 'money' as const,
      note: `هامش ${Math.round(marginPct * 100)}٪ · ربح ${Math.round(step.price - cost)} ${currency}`,
    };
  });

  const safe = warnings.length === 0;
  const wholesale = ladder[1];
  return {
    template: 'pricing_ladder',
    ok: safe,
    currency,
    steps,
    ...(wholesale
      ? {
          impact: {
            formulaId: 'wholesale_margin_per_unit',
            value: Math.round((wholesale.price - cost) * 100) / 100,
            unit: currency,
            inputs: { cost: Math.round(cost), wholesale: Math.round(wholesale.price), floor: Math.round(floor) },
          },
        }
      : {}),
    warnings,
    ...(safe ? {} : { rejectedReason: 'فيه درجة تحت الحد الآمن — عدّل الخصم أو التكلفة.' }),
  };
}

/** bundle: a discount is allowed only while the bundle keeps the floor margin. */
export async function bundle(input: {
  items: Array<{ productId: string; size: string; quantity: number }>;
  market: MarketCode;
  discountPct: number;
}): Promise<StrategyResult> {
  const currency = CURRENCY[input.market];
  let retailTotal = 0;
  let costTotal = 0;
  const warnings: string[] = [];

  for (const item of input.items) {
    const price = await priceOf(item.productId, input.market, item.size, 'retail');
    const cost = await latestCost(item.productId, input.market, item.size);
    if (price === null || cost === null) {
      warnings.push(`مفيش سعر أو تكلفة لـ${item.productId} / ${item.size} — الباقة مش قابلة للحساب بدقة.`);
      continue;
    }
    retailTotal += price * item.quantity;
    costTotal += cost * item.quantity;
  }

  if (retailTotal === 0) {
    return {
      template: 'bundle',
      ok: false,
      currency,
      steps: [],
      warnings,
      rejectedReason: 'مفيش بنود كاملة الأسعار والتكاليف — مش هحسب باقة على أرقام ناقصة.',
    };
  }

  const discount = Math.min(Math.max(input.discountPct, 0), 0.6);
  const bundlePrice = Math.round(retailTotal * (1 - discount) * 100) / 100;
  const marginPct = (bundlePrice - costTotal) / bundlePrice;

  if (marginPct < MIN_MARGIN_PCT) {
    return {
      template: 'bundle',
      ok: false,
      currency,
      steps: [
        { label: 'إجمالي التجزئة', value: Math.round(retailTotal), unit: 'money' as const },
        { label: `سعر الباقة بعد خصم ${Math.round(discount * 100)}٪`, value: bundlePrice, unit: 'money' as const },
        { label: 'الهامش', value: Math.round(marginPct * 100), unit: 'pct' as const },
      ],
      warnings,
      rejectedReason: `الهامش بعد الخصم ${Math.round(marginPct * 100)}٪ أقل من الحد الآمن ${Math.round(MIN_MARGIN_PCT * 100)}٪.`,
    };
  }

  return {
    template: 'bundle',
    ok: true,
    currency,
    steps: [
      { label: 'إجمالي التجزئة', value: Math.round(retailTotal), unit: 'money' as const },
      { label: `سعر الباقة بعد خصم ${Math.round(discount * 100)}٪`, value: bundlePrice, unit: 'money' as const },
      { label: 'الهامش', value: Math.round(marginPct * 100), unit: 'pct' as const },
    ],
    impact: {
      formulaId: 'bundle_margin',
      value: Math.round(bundlePrice - costTotal),
      unit: currency,
      inputs: { retailTotal: Math.round(retailTotal), bundlePrice, costTotal: Math.round(costTotal) },
    },
    warnings,
  };
}

/** threshold_offer: free shipping above a threshold, only if it still pays. */
export async function thresholdOffer(input: {
  market: MarketCode;
  threshold?: number;
}): Promise<StrategyResult> {
  const to = new Date();
  const from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  const metrics = await computeMetrics({ market: input.market, from, to });
  const currency = CURRENCY[input.market];

  const aov = metrics.facts['m_aov'];
  const shippingCost = metrics.facts['m_shipping_cost'];
  const revenue = metrics.facts['m_revenue'];
  const cogs = metrics.facts['m_gross_margin'];

  if (!aov?.available || !shippingCost?.available || !revenue?.available) {
    return {
      template: 'threshold_offer',
      ok: false,
      currency,
      steps: [],
      warnings: [],
      rejectedReason: 'محتاج متوسط قيمة الطلب وتكلفة الشحن والإيراد — واحد منهم محجوب لنقص البيانات.',
    };
  }

  const currentAov = aov.value ?? 0;
  const avgShippingCost =
    metrics.facts['m_committed_revenue']?.sampleSize && shippingCost.value !== null
      ? shippingCost.value / Math.max(1, metrics.facts['m_committed_revenue'].sampleSize)
      : shippingCost.value ?? 0;

  const threshold = input.threshold ?? Math.round(currentAov * 1.2);
  const grossMarginPct = metrics.facts['m_gross_margin_pct'];
  const marginPct = grossMarginPct?.available ? grossMarginPct.value ?? 0 : null;

  if (marginPct === null) {
    return {
      template: 'threshold_offer',
      ok: false,
      currency,
      steps: [],
      warnings: [],
      rejectedReason: 'هامش الربح غير متاح (نقص التكلفة) — مش هقترح شحن مجاني من غير ما أعرف الهامش.',
    };
  }

  const marginAtThreshold = threshold * marginPct;
  const ok = marginAtThreshold > avgShippingCost;
  const extraPerOrder = threshold - currentAov;

  return {
    template: 'threshold_offer',
    ok,
    currency,
    steps: [
      { label: 'متوسط الطلب الحالي', value: Math.round(currentAov), unit: 'money' as const },
      { label: 'حد الشحن المجاني المقترح', value: threshold, unit: 'money' as const },
      { label: 'هامش الطلب عند الحد', value: Math.round(marginAtThreshold), unit: 'money' as const, note: `هامش ${Math.round(marginPct * 100)}٪` },
      { label: 'تكلفة الشحن للطلب', value: Math.round(avgShippingCost), unit: 'money' as const },
    ],
    impact: ok
      ? {
          formulaId: 'threshold_uplift',
          value: Math.round(extraPerOrder),
          unit: currency,
          inputs: { threshold, aov: Math.round(currentAov), shipping: Math.round(avgShippingCost) },
        }
      : undefined,
    warnings: ok
      ? []
      : [`هامش الطلب عند الحد (${Math.round(marginAtThreshold)}) أقل من تكلفة الشحن (${Math.round(avgShippingCost)}) — الشحن المجاني هيخسرك.`],
    ...(ok ? {} : { rejectedReason: 'الشحن المجاني عند الحد ده مش بيكسِب.' }),
  };
}

export async function runTemplate(
  template: StrategyTemplate,
  body: Record<string, unknown>
): Promise<StrategyResult> {
  const market = body['market'] === 'SA' ? 'SA' : 'EG';

  if (template === 'pricing_ladder') {
    const productId = typeof body['productId'] === 'string' ? body['productId'] : '';
    const size = typeof body['size'] === 'string' ? body['size'] : '';
    if (!productId || !size) {
      return {
        template,
        ok: false,
        currency: CURRENCY[market],
        steps: [],
        warnings: [],
        rejectedReason: 'حدد المنتج والحجم.',
      };
    }
    return pricingLadder({ productId, size, market });
  }

  if (template === 'bundle') {
    const items = Array.isArray(body['items'])
      ? (body['items'] as Array<Record<string, unknown>>)
          .map((item) => ({
            productId: typeof item['productId'] === 'string' ? item['productId'] : '',
            size: typeof item['size'] === 'string' ? item['size'] : '',
            quantity: Number(item['quantity']) || 1,
          }))
          .filter((item) => item.productId && item.size)
      : [];
    if (items.length === 0) {
      return {
        template,
        ok: false,
        currency: CURRENCY[market],
        steps: [],
        warnings: [],
        rejectedReason: 'أضف بنداً واحداً على الأقل للباقة.',
      };
    }
    return bundle({ items, market, discountPct: Number(body['discountPct']) || 0.1 });
  }

  return thresholdOffer({
    market,
    ...(Number(body['threshold']) > 0 ? { threshold: Number(body['threshold']) } : {}),
  });
}
