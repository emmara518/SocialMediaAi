import { many, one } from '../db.ts';
import type { MarketCode, PricingTier } from '../../src/types/luster.ts';

/**
 * Deterministic metrics engine.
 *
 * The rule from the v2 spec: the code computes, the model interprets. Nothing
 * in this file calls an LLM. Every number a report shows comes from here, and
 * every number carries its coverage, its inputs and — when the data is too
 * thin — a reason it is unavailable instead of a guess or a zero.
 */

export type FactUnit = 'EGP' | 'SAR' | 'pct' | 'count' | 'ratio' | 'minutes' | 'days';

export interface MetricFact {
  id: string;
  label: string;
  value: number | null;
  unit: FactUnit;
  available: boolean;
  coverage: number;
  unavailableReason?: string;
  sampleSize?: number;
  inputs: string[];
  source: string;
  deltaPct?: number;
}

export interface DataQuality {
  score: number;
  missing: string[];
}

export interface MetricsResult {
  facts: Record<string, MetricFact>;
  dataQuality: DataQuality;
  period: { from: string; to: string };
  market: MarketCode;
}

export interface MetricsInput {
  market: MarketCode;
  from: Date;
  to: Date;
  compareFrom?: Date;
  compareTo?: Date;
}

const MIN_SAMPLE = 10;
const MIN_COST_COVERAGE = 0.8;
const MIN_COD_COVERAGE = 0.7;

interface OrderRow {
  id: string;
  status: string;
  pricing_tier: PricingTier;
  payment_method: string | null;
  cod_status: string | null;
  goods_total: string | null;
  discount_amount: string;
  shipping_charged: string;
  shipping_cost: string | null;
  cod_fee: string;
  order_total: string | null;
  created_at: Date;
  delivered_at: Date | null;
  collected_at: Date | null;
}

interface ItemRow {
  order_id: string;
  product_id: string;
  size: string;
  quantity: number;
  unit_price: string | null;
  unit_cost: string | null;
}

const num = (value: string | number | null | undefined): number | null => {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
}

function round(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function fact(input: Omit<MetricFact, 'available'> & { available?: boolean }): MetricFact {
  const available = input.available ?? input.value !== null;
  return {
    ...input,
    value: available ? input.value : null,
    available,
  };
}

function unavailable(
  id: string,
  label: string,
  unit: FactUnit,
  reason: string,
  extra: Partial<MetricFact> = {}
): MetricFact {
  return {
    id,
    label,
    value: null,
    unit,
    available: false,
    coverage: extra.coverage ?? 0,
    unavailableReason: reason,
    inputs: extra.inputs ?? [],
    source: extra.source ?? 'orders',
    sampleSize: extra.sampleSize,
  };
}

function moneyLabelFor(market: MarketCode): string {
  return market === 'SA' ? 'ر.س' : 'ج.م';
}

function currencyUnit(market: MarketCode): FactUnit {
  return market === 'SA' ? 'SAR' : 'EGP';
}

/** Revenue is money in hand: collected COD, or prepaid orders that arrived. */
function isRealized(order: OrderRow): boolean {
  if (order.cod_status === 'collected') return true;
  if (order.payment_method === 'prepaid' && order.status === 'delivered') return true;
  return false;
}

function isCommitted(order: OrderRow): boolean {
  return order.status === 'approved' || order.status === 'shipped';
}

async function loadOrders(market: MarketCode, from: Date, to: Date): Promise<{
  orders: OrderRow[];
  items: ItemRow[];
}> {
  const orders = await many<OrderRow>(
    `select id, status, pricing_tier, payment_method, cod_status, goods_total,
            discount_amount, shipping_charged, shipping_cost, cod_fee, order_total,
            created_at, delivered_at, collected_at
       from orders
      where market = $1 and created_at >= $2 and created_at < $3
        and status not in ('draft', 'cancelled')`,
    [market, from, to]
  );
  const items = orders.length
    ? await many<ItemRow>(
        `select oi.order_id, oi.product_id, oi.size, oi.quantity, oi.unit_price, oi.unit_cost
           from order_items oi
           join orders o on o.id = oi.order_id
          where o.market = $1 and o.created_at >= $2 and o.created_at < $3
            and o.status not in ('draft', 'cancelled')`,
        [market, from, to]
      )
    : [];
  return { orders, items };
}

interface OrderEconomics {
  realizedRevenue: number;
  committedRevenue: number;
  cogs: number;
  shippingCost: number;
  shippingCharged: number;
  codFee: number;
  grossMargin: number;
  realizedOrders: number;
  totalOrders: number;
  units: number;
  unitsWithCost: number;
  costCoverage: number;
  codOrders: number;
  codStatusKnown: number;
  codCoverage: number;
  refused: number;
  refusedCost: number;
  byTier: Record<string, number>;
  sku: Record<string, { revenue: number; margin: number; units: number }>;
}

function computeEconomics(orders: OrderRow[], items: ItemRow[]): OrderEconomics {
  const itemsByOrder = new Map<string, ItemRow[]>();
  for (const item of items) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const result: OrderEconomics = {
    realizedRevenue: 0,
    committedRevenue: 0,
    cogs: 0,
    shippingCost: 0,
    shippingCharged: 0,
    codFee: 0,
    grossMargin: 0,
    realizedOrders: 0,
    totalOrders: orders.length,
    units: 0,
    unitsWithCost: 0,
    costCoverage: 0,
    codOrders: 0,
    codStatusKnown: 0,
    codCoverage: 0,
    refused: 0,
    refusedCost: 0,
    byTier: {},
    sku: {},
  };

  for (const order of orders) {
    const total = num(order.order_total) ?? num(order.goods_total) ?? 0;
    const orderItems = itemsByOrder.get(order.id) ?? [];
    const orderUnits = orderItems.reduce((sum, item) => sum + item.quantity, 0);

    result.units += orderUnits;
    result.unitsWithCost += orderItems
      .filter((item) => num(item.unit_cost) !== null)
      .reduce((sum, item) => sum + item.quantity, 0);

    if (order.payment_method === 'cod') {
      result.codOrders += 1;
      if (order.cod_status) result.codStatusKnown += 1;
      if (order.cod_status === 'refused' || order.cod_status === 'returned') {
        result.refused += 1;
        result.refusedCost += (num(order.shipping_cost) ?? 0) * 2;
      }
    }

    if (!isRealized(order)) {
      if (isCommitted(order)) result.committedRevenue += total;
      continue;
    }

    result.realizedOrders += 1;
    result.realizedRevenue += total;
    result.shippingCharged += num(order.shipping_charged) ?? 0;
    result.shippingCost += num(order.shipping_cost) ?? 0;
    result.codFee += num(order.cod_fee) ?? 0;

    let orderCogs = 0;
    for (const item of orderItems) {
      const cost = num(item.unit_cost);
      const price = num(item.unit_price);
      if (cost !== null) orderCogs += cost * item.quantity;
      const skuKey = `${item.product_id}|${item.size}`;
      const bucket = result.sku[skuKey] ?? { revenue: 0, margin: 0, units: 0 };
      bucket.revenue += (price ?? 0) * item.quantity;
      bucket.margin += ((price ?? 0) - (cost ?? 0)) * item.quantity;
      bucket.units += item.quantity;
      result.sku[skuKey] = bucket;
    }
    result.cogs += orderCogs;

    const tier = order.pricing_tier;
    result.byTier[tier] = (result.byTier[tier] ?? 0) + total;
  }

  result.grossMargin =
    result.realizedRevenue - result.cogs - result.shippingCost - result.codFee;
  result.costCoverage = result.units > 0 ? result.unitsWithCost / result.units : 0;
  result.codCoverage = result.codOrders > 0 ? result.codStatusKnown / result.codOrders : 1;

  return result;
}

interface ConversationStats {
  total: number;
  closed: number;
  withDisposition: number;
  inbound: number;
  won: number;
  lostPrice: number;
  lostStock: number;
  lost: number;
  firstResponseMinutes: number[];
  dispositionCoverage: number;
}

async function conversationQuality(
  market: MarketCode,
  from: Date,
  to: Date
): Promise<ConversationStats> {
  const row = await one<{
    total: string;
    closed: string;
    with_disposition: string;
    inbound: string;
    won: string;
    lost: string;
    lost_price: string;
    lost_stock: string;
  }>(
    `select count(*)::text as total,
            count(*) filter (where closed_at is not null)::text as closed,
            count(*) filter (where closed_at is not null and disposition is not null)::text as with_disposition,
            count(*) filter (where first_inbound_at is not null)::text as inbound,
            count(*) filter (where disposition = 'won')::text as won,
            count(*) filter (where disposition = 'lost')::text as lost,
            count(*) filter (where lost_reason = 'price')::text as lost_price,
            count(*) filter (where lost_reason = 'no_stock')::text as lost_stock
       from conversations
      where market = $1 and created_at >= $2 and created_at < $3`,
    [market, from, to]
  );

  const responseRows = await many<{ minutes: string }>(
    `select extract(epoch from (first_response_at - first_inbound_at)) / 60 as minutes
       from conversations
      where market = $1 and created_at >= $2 and created_at < $3
        and first_inbound_at is not null and first_response_at is not null
        and first_response_at >= first_inbound_at`,
    [market, from, to]
  );

  const closed = Number(row?.closed ?? '0');
  const withDisposition = Number(row?.with_disposition ?? '0');
  return {
    total: Number(row?.total ?? '0'),
    closed,
    withDisposition,
    inbound: Number(row?.inbound ?? '0'),
    won: Number(row?.won ?? '0'),
    lost: Number(row?.lost ?? '0'),
    lostPrice: Number(row?.lost_price ?? '0'),
    lostStock: Number(row?.lost_stock ?? '0'),
    firstResponseMinutes: responseRows
      .map((entry) => Number(entry.minutes))
      .filter((value) => Number.isFinite(value)),
    dispositionCoverage: closed > 0 ? withDisposition / closed : 0,
  };
}

async function approvalLatencyHours(
  market: MarketCode,
  from: Date,
  to: Date
): Promise<number[]> {
  const rows = await many<{ hours: string }>(
    `select extract(epoch from (owner_decision_at - created_at)) / 3600 as hours
       from orders
      where market = $1 and created_at >= $2 and created_at < $3
        and owner_decision_at is not null and owner_decision_at >= created_at`,
    [market, from, to]
  );
  return rows.map((entry) => Number(entry.hours)).filter((value) => Number.isFinite(value));
}

export async function computeMetrics(input: MetricsInput): Promise<MetricsResult> {
  const { orders, items } = await loadOrders(input.market, input.from, input.to);
  const economics = computeEconomics(orders, items);
  const conversations = await conversationQuality(input.market, input.from, input.to);
  const unit = currencyUnit(input.market);
  const moneyLabel = moneyLabelFor(input.market);

  const facts: Record<string, MetricFact> = {};

  // ---- revenue ----
  if (economics.realizedOrders === 0) {
    facts['m_revenue'] = unavailable(
      'm_revenue',
      'إيراد محصّل',
      unit,
      'مفيش طلبات محصّلة في الفترة. الإيراد المحصّل بيظهر لما تُسجّل حالة التحصيل أو الدفع المقدّم.',
      { inputs: [`orders:${economics.totalOrders}`] }
    );
  } else if (economics.codCoverage < MIN_COD_COVERAGE) {
    facts['m_revenue'] = unavailable(
      'm_revenue',
      'إيراد محصّل',
      unit,
      `حالة التحصيل مسجّلة على ${Math.round(economics.codCoverage * 100)}٪ من طلبات الدفع عند الاستلام (الحد ${MIN_COD_COVERAGE * 100}٪).`,
      { coverage: economics.codCoverage, inputs: [`orders:${economics.totalOrders}`] }
    );
  } else {
    facts['m_revenue'] = fact({
      id: 'm_revenue',
      label: 'إيراد محصّل',
      value: round(economics.realizedRevenue),
      unit,
      coverage: economics.codCoverage,
      inputs: [`orders:${economics.realizedOrders}`, 'cod_status:collected'],
      source: 'orders',
      sampleSize: economics.realizedOrders,
    });
  }

  facts['m_committed_revenue'] = fact({
    id: 'm_committed_revenue',
    label: 'إيراد معتمد لم يُحصّل',
    value: round(economics.committedRevenue),
    unit,
    coverage: 1,
    inputs: ['orders:approved,shipped'],
    source: 'orders',
    sampleSize: economics.realizedOrders,
  });

  if (economics.realizedOrders >= MIN_SAMPLE) {
    facts['m_aov'] = fact({
      id: 'm_aov',
      label: 'متوسط قيمة الطلب',
      value: round(economics.realizedRevenue / economics.realizedOrders),
      unit,
      coverage: economics.codCoverage,
      inputs: [`orders:${economics.realizedOrders}`],
      source: 'orders',
      sampleSize: economics.realizedOrders,
    });
    facts['m_units_per_order'] = fact({
      id: 'm_units_per_order',
      label: 'متوسط الوحدات في الطلب',
      value: round(economics.units / economics.realizedOrders, 2),
      unit: 'ratio',
      coverage: 1,
      inputs: [`units:${economics.units}`],
      source: 'order_items',
      sampleSize: economics.realizedOrders,
    });
  } else {
    facts['m_aov'] = unavailable('m_aov', 'متوسط قيمة الطلب', unit, `عينة صغيرة (${economics.realizedOrders})`);
    facts['m_units_per_order'] = unavailable(
      'm_units_per_order',
      'متوسط الوحدات في الطلب',
      'ratio',
      `عينة صغيرة (${economics.realizedOrders})`
    );
  }

  // ---- margin ----
  if (economics.costCoverage < MIN_COST_COVERAGE) {
    const reason = `التكلفة مسجّلة على ${Math.round(economics.costCoverage * 100)}٪ من الوحدات (الحد ${MIN_COST_COVERAGE * 100}٪).`;
    facts['m_gross_margin'] = unavailable('m_gross_margin', `هامش إجمالي (${moneyLabel})`, unit, reason, {
      coverage: economics.costCoverage,
    });
    facts['m_gross_margin_pct'] = unavailable('m_gross_margin_pct', 'هامش إجمالي %', 'pct', reason, {
      coverage: economics.costCoverage,
    });
    facts['m_net_per_order'] = unavailable('m_net_per_order', 'صافي الطلب', unit, reason, {
      coverage: economics.costCoverage,
    });
  } else {
    facts['m_gross_margin'] = fact({
      id: 'm_gross_margin',
      label: `هامش إجمالي (${moneyLabel})`,
      value: round(economics.grossMargin),
      unit,
      coverage: economics.costCoverage,
      inputs: [`cogs:${round(economics.cogs)}`, `shipping_cost:${round(economics.shippingCost)}`],
      source: 'orders',
      sampleSize: economics.realizedOrders,
    });
    facts['m_gross_margin_pct'] = fact({
      id: 'm_gross_margin_pct',
      label: 'هامش إجمالي %',
      value: economics.realizedRevenue > 0 ? round(economics.grossMargin / economics.realizedRevenue, 4) : null,
      unit: 'pct',
      coverage: economics.costCoverage,
      inputs: ['m_gross_margin', 'm_revenue'],
      source: 'orders',
      sampleSize: economics.realizedOrders,
    });
    facts['m_net_per_order'] = fact({
      id: 'm_net_per_order',
      label: 'صافي الطلب بعد الشحن',
      value:
        economics.realizedOrders > 0
          ? round(
              (economics.realizedRevenue -
                economics.cogs -
                economics.shippingCost -
                economics.codFee) /
                economics.realizedOrders
            )
          : null,
      unit,
      coverage: economics.costCoverage,
      inputs: ['m_gross_margin', `orders:${economics.realizedOrders}`],
      source: 'orders',
      sampleSize: economics.realizedOrders,
    });
  }

  // ---- shipping ----
  // Shipping is recorded per order, so with no orders in the period there is
  // nothing to measure: a zero here would be an invented number, not a fact.
  const shippingCoverage = economics.totalOrders > 0 ? 1 : 0;
  if (economics.totalOrders === 0) {
    const reason = 'مفيش طلبات في الفترة — تكلفة الشحن بتتحسب من الطلبات.';
    facts['m_shipping_cost'] = unavailable('m_shipping_cost', 'تكلفة الشحن', unit, reason);
    facts['m_shipping_charged'] = unavailable('m_shipping_charged', 'شحن محصّل من العملاء', unit, reason);
    facts['m_shipping_leak'] = unavailable('m_shipping_leak', 'عجز الشحن', unit, reason);
    facts['m_shipping_share'] = unavailable('m_shipping_share', 'نسبة الشحن من الإيراد', 'pct', reason);
  } else {
    facts['m_shipping_cost'] = fact({
      id: 'm_shipping_cost',
      label: 'تكلفة الشحن',
      value: round(economics.shippingCost),
      unit,
      coverage: shippingCoverage,
      inputs: [`orders:${economics.totalOrders}`],
      source: 'orders',
    });
    facts['m_shipping_charged'] = fact({
      id: 'm_shipping_charged',
      label: 'شحن محصّل من العملاء',
      value: round(economics.shippingCharged),
      unit,
      coverage: shippingCoverage,
      inputs: [`orders:${economics.totalOrders}`],
      source: 'orders',
    });
    facts['m_shipping_leak'] = fact({
      id: 'm_shipping_leak',
      label: 'عجز الشحن',
      value: round(economics.shippingCost - economics.shippingCharged),
      unit,
      coverage: shippingCoverage,
      inputs: ['m_shipping_cost', 'm_shipping_charged'],
      source: 'orders',
    });
    facts['m_shipping_share'] = fact({
      id: 'm_shipping_share',
      label: 'نسبة الشحن من الإيراد',
      value:
        economics.realizedRevenue > 0
          ? round(economics.shippingCost / economics.realizedRevenue, 4)
          : null,
      unit: 'pct',
      coverage: shippingCoverage,
      inputs: ['m_shipping_cost', 'm_revenue'],
      source: 'orders',
    });
  }

  // ---- COD refusal ----
  if (economics.codOrders === 0) {
    facts['m_refusal_rate'] = unavailable(
      'm_refusal_rate',
      'نسبة رفض الدفع عند الاستلام',
      'pct',
      'مفيش طلبات دفع عند الاستلام في الفترة.'
    );
  } else if (economics.codCoverage < MIN_COD_COVERAGE) {
    facts['m_refusal_rate'] = unavailable(
      'm_refusal_rate',
      'نسبة رفض الدفع عند الاستلام',
      'pct',
      `حالة التحصيل مسجّلة على ${Math.round(economics.codCoverage * 100)}٪ من طلبات الدفع عند الاستلام (الحد ${MIN_COD_COVERAGE * 100}٪).`,
      { coverage: economics.codCoverage, sampleSize: economics.codOrders }
    );
  } else if (economics.codStatusKnown < MIN_SAMPLE) {
    facts['m_refusal_rate'] = unavailable(
      'm_refusal_rate',
      'نسبة رفض الدفع عند الاستلام',
      'pct',
      `عينة صغيرة (${economics.codStatusKnown})`,
      { coverage: economics.codCoverage, sampleSize: economics.codStatusKnown }
    );
  } else {
    facts['m_refusal_rate'] = fact({
      id: 'm_refusal_rate',
      label: 'نسبة رفض الدفع عند الاستلام',
      value: round(economics.refused / economics.codStatusKnown, 4),
      unit: 'pct',
      coverage: economics.codCoverage,
      inputs: [`refused:${economics.refused}`, `cod:${economics.codStatusKnown}`],
      source: 'orders',
      sampleSize: economics.codStatusKnown,
    });
  }
  facts['m_refusal_cost'] = fact({
    id: 'm_refusal_cost',
    label: 'تكلفة الرفض',
    value: round(economics.refusedCost),
    unit,
    coverage: economics.codCoverage,
    inputs: [`refused:${economics.refused}`],
    source: 'orders',
  });

  // ---- tier mix ----
  const tierTotal = Object.values(economics.byTier).reduce((sum, value) => sum + value, 0);
  facts['m_tier_mix'] = fact({
    id: 'm_tier_mix',
    label: 'حصة الجملة من الإيراد',
    value:
      tierTotal > 0
        ? round(
            ((economics.byTier['wholesale'] ?? 0) + (economics.byTier['bulk_wholesale'] ?? 0)) /
              tierTotal,
            4
          )
        : null,
    unit: 'pct',
    coverage: tierTotal > 0 ? 1 : 0,
    inputs: Object.keys(economics.byTier).map((tier) => `${tier}:${round(economics.byTier[tier] ?? 0)}`),
    source: 'orders',
    sampleSize: economics.realizedOrders,
  });

  // ---- SKU concentration ----
  const skuEntries = Object.entries(economics.sku).sort((a, b) => b[1].revenue - a[1].revenue);
  const skuRevenueTotal = skuEntries.reduce((sum, [, value]) => sum + value.revenue, 0);
  if (skuEntries.length > 0 && skuRevenueTotal > 0) {
    let cumulative = 0;
    let topCount = 0;
    for (const [, value] of skuEntries) {
      cumulative += value.revenue;
      topCount += 1;
      if (cumulative / skuRevenueTotal >= 0.8) break;
    }
    const top = skuEntries[0];
    facts['m_sku_concentration'] = fact({
      id: 'm_sku_concentration',
      label: 'تركيز الإيراد',
      value: topCount,
      unit: 'count',
      coverage: 1,
      inputs: [`skus:${skuEntries.length}`, 'share:80%'],
      source: 'order_items',
      sampleSize: skuEntries.length,
    });
    if (top) {
      facts['m_hero_sku_share'] = fact({
        id: 'm_hero_sku_share',
        label: 'حصة أكبر منتج من الإيراد',
        value: round(top[1].revenue / skuRevenueTotal, 4),
        unit: 'pct',
        coverage: economics.costCoverage,
        inputs: [`sku:${top[0]}`, `revenue:${round(top[1].revenue)}`],
        source: 'order_items',
        sampleSize: skuEntries.length,
      });
      facts['m_hero_sku_margin'] = economics.costCoverage >= MIN_COST_COVERAGE
        ? fact({
            id: 'm_hero_sku_margin',
            label: 'هامش أكبر منتج',
            value: top[1].revenue > 0 ? round(top[1].margin / top[1].revenue, 4) : null,
            unit: 'pct',
            coverage: economics.costCoverage,
            inputs: [`sku:${top[0]}`],
            source: 'order_items',
          })
        : unavailable(
            'm_hero_sku_margin',
            'هامش أكبر منتج',
            'pct',
            `التكلفة مسجّلة على ${Math.round(economics.costCoverage * 100)}٪ من الوحدات.`,
            { coverage: economics.costCoverage }
          );
    }
  }

  // ---- conversations ----
  if (conversations.closed >= MIN_SAMPLE) {
    const dispositionCoverage =
      conversations.closed > 0 ? conversations.withDisposition / conversations.closed : 0;
    if (dispositionCoverage < 0.85) {
      facts['m_conversation_conversion'] = unavailable(
        'm_conversation_conversion',
        'معدل تحويل المحادثة',
        'pct',
        `سبب الإغلاق مسجّل على ${Math.round(dispositionCoverage * 100)}٪ من المحادثات المغلقة (الحد ٨٥٪).`,
        { coverage: dispositionCoverage, sampleSize: conversations.closed }
      );
    } else {
      facts['m_conversation_conversion'] = fact({
        id: 'm_conversation_conversion',
        label: 'معدل تحويل المحادثة',
        value: round(conversations.won / conversations.closed, 4),
        unit: 'pct',
        coverage: dispositionCoverage,
        inputs: [`won:${conversations.won}`, `closed:${conversations.closed}`],
        source: 'conversations',
        sampleSize: conversations.closed,
      });
    }
  } else {
    facts['m_conversation_conversion'] = unavailable(
      'm_conversation_conversion',
      'معدل تحويل المحادثة',
      'pct',
      `عينة صغيرة (${conversations.closed})`,
      { sampleSize: conversations.closed, source: 'conversations' }
    );
  }

  // ---- conversation speed and loss ----
  const responseTimes = conversations.firstResponseMinutes;
  if (responseTimes.length >= MIN_SAMPLE) {
    const medianMinutes = median(responseTimes);
    const sorted = [...responseTimes].sort((a, b) => a - b);
    const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] ?? null;
    facts['m_first_response_median'] = fact({
      id: 'm_first_response_median',
      label: 'وسيط زمن أول رد',
      value: medianMinutes === null ? null : round(medianMinutes, 1),
      unit: 'minutes',
      coverage: conversations.inbound > 0 ? responseTimes.length / conversations.inbound : 0,
      inputs: [`conversations:${responseTimes.length}`],
      source: 'conversations',
      sampleSize: responseTimes.length,
    });
    facts['m_first_response_p90'] = fact({
      id: 'm_first_response_p90',
      label: 'زمن أول رد (p90)',
      value: p90 === null ? null : round(p90, 1),
      unit: 'minutes',
      coverage: conversations.inbound > 0 ? responseTimes.length / conversations.inbound : 0,
      inputs: [`conversations:${responseTimes.length}`],
      source: 'conversations',
      sampleSize: responseTimes.length,
    });
  } else {
    facts['m_first_response_median'] = unavailable(
      'm_first_response_median',
      'وسيط زمن أول رد',
      'minutes',
      `عينة صغيرة (${responseTimes.length})`,
      { source: 'conversations', sampleSize: responseTimes.length }
    );
  }

  const closedWithDisposition = conversations.withDisposition;
  if (closedWithDisposition >= 15) {
    facts['m_price_objection_share'] = fact({
      id: 'm_price_objection_share',
      label: 'حصة الاعتراض على السعر',
      value: round(conversations.lostPrice / closedWithDisposition, 4),
      unit: 'pct',
      coverage: conversations.dispositionCoverage,
      inputs: [`lost_price:${conversations.lostPrice}`, `closed:${closedWithDisposition}`],
      source: 'conversations',
      sampleSize: closedWithDisposition,
    });
  } else {
    facts['m_price_objection_share'] = unavailable(
      'm_price_objection_share',
      'حصة الاعتراض على السعر',
      'pct',
      `عينة صغيرة (${closedWithDisposition}) — محتاج ١٥ محادثة مغلقة على الأقل`,
      { source: 'conversations', sampleSize: closedWithDisposition }
    );
  }

  const aov = facts['m_aov']?.available ? (facts['m_aov'].value ?? 0) : null;
  if (aov !== null && conversations.lost > 0) {
    facts['m_lost_value'] = fact({
      id: 'm_lost_value',
      label: 'قيمة المحادثات الخاسرة',
      value: round(aov * conversations.lost),
      unit,
      coverage: conversations.dispositionCoverage,
      inputs: [`lost:${conversations.lost}`, `aov:${aov}`],
      source: 'conversations',
      sampleSize: conversations.lost,
    });
    facts['m_stockout_loss'] = fact({
      id: 'm_stockout_loss',
      label: 'خسارة نفاد المخزون',
      value: round(aov * conversations.lostStock),
      unit,
      coverage: conversations.dispositionCoverage,
      inputs: [`lost_stock:${conversations.lostStock}`, `aov:${aov}`],
      source: 'conversations',
      sampleSize: conversations.lostStock,
    });
  } else {
    const reason = aov === null ? 'متوسط قيمة الطلب غير متاح، فالقيمة الخاسرة مش قابلة للحساب.' : 'مفيش محادثات مسجّلة كخاسرة.';
    facts['m_lost_value'] = unavailable('m_lost_value', 'قيمة المحادثات الخاسرة', unit, reason, {
      source: 'conversations',
    });
    facts['m_stockout_loss'] = unavailable('m_stockout_loss', 'خسارة نفاد المخزون', unit, reason, {
      source: 'conversations',
    });
  }

  // ---- approval latency ----
  const approvals = await approvalLatencyHours(input.market, input.from, input.to);
  if (approvals.length >= MIN_SAMPLE) {
    const medianApproval = median(approvals);
    facts['m_approval_latency'] = fact({
      id: 'm_approval_latency',
      label: 'وسيط زمن اعتماد الطلب',
      value: medianApproval === null ? null : round(medianApproval, 1),
      unit: 'days',
      coverage: 1,
      inputs: [`orders:${approvals.length}`],
      source: 'orders',
      sampleSize: approvals.length,
    });
  } else {
    facts['m_approval_latency'] = unavailable(
      'm_approval_latency',
      'وسيط زمن اعتماد الطلب',
      'days',
      `عينة صغيرة (${approvals.length})`,
      { source: 'orders', sampleSize: approvals.length }
    );
  }

  // ---- data quality ----
  const orderTotalCoverage =
    economics.totalOrders > 0
      ? orders.filter((order) => num(order.order_total) !== null).length / economics.totalOrders
      : 0;
  const paymentCoverage =
    economics.totalOrders > 0
      ? orders.filter((order) => order.payment_method !== null).length / economics.totalOrders
      : 0;
  const dispositionCoverage =
    conversations.closed > 0 ? conversations.withDisposition / conversations.closed : 0;

  const dimensions: Array<{ key: string; coverage: number; missing: string }> = [
    { key: 'unitCost', coverage: economics.costCoverage, missing: 'تكلفة منتجات' },
    {
      key: 'shippingCost',
      coverage:
        economics.realizedOrders > 0
          ? orders.filter((order) => isRealized(order) && num(order.shipping_cost) !== null).length /
            economics.realizedOrders
          : 0,
      missing: 'تكلفة شحن',
    },
    { key: 'codStatus', coverage: economics.codCoverage, missing: 'حالة تحصيل' },
    { key: 'orderTotal', coverage: orderTotalCoverage, missing: 'إجمالي الطلب' },
    { key: 'paymentMethod', coverage: paymentCoverage, missing: 'طريقة الدفع' },
    { key: 'disposition', coverage: dispositionCoverage, missing: 'سبب إغلاق محادثة' },
  ];

  const dataQuality: DataQuality = {
    score: Math.round(
      (dimensions.reduce((sum, dimension) => sum + dimension.coverage, 0) / dimensions.length) * 100
    ),
    missing: dimensions
      .filter((dimension) => dimension.coverage < 0.9)
      .map((dimension) => `${dimension.missing}: ${Math.round((1 - dimension.coverage) * 100)}٪ ناقص`),
  };

  facts['m_data_quality'] = fact({
    id: 'm_data_quality',
    label: 'جودة البيانات',
    value: dataQuality.score,
    unit: 'count',
    coverage: 1,
    inputs: dimensions.map((dimension) => `${dimension.key}:${Math.round(dimension.coverage * 100)}%`),
    source: 'all',
  });

  // ---- period comparison ----
  if (input.compareFrom && input.compareTo) {
    const previousData = await loadOrders(input.market, input.compareFrom, input.compareTo);
    const previous = computeEconomics(previousData.orders, previousData.items);
    if (previous.realizedRevenue > 0 && economics.realizedRevenue > 0) {
      facts['m_revenue']!.deltaPct = round(
        ((economics.realizedRevenue - previous.realizedRevenue) / previous.realizedRevenue) * 100,
        2
      );
    }
  }

  return {
    facts,
    dataQuality,
    period: { from: input.from.toISOString(), to: input.to.toISOString() },
    market: input.market,
  };
}

export const metricHelpers = { median, round, isRealized, isCommitted };
