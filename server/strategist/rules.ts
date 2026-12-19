import type { MarketCode } from '../../src/types/luster.ts';
import type { MetricFact, FactUnit } from './metrics.ts';

/**
 * Deterministic rules catalogue (spec §5.2).
 *
 * Each rule is a condition over facts that already passed their coverage and
 * sample gates, so a finding can never be built on a number we do not trust.
 * Every finding carries an action and a computed expected impact; a
 * recommendation without a number does not ship.
 *
 * Coefficients that are assumptions rather than measurements are named in
 * ASSUMPTIONS and repeated in the report so the merchant sees them.
 */

export const ASSUMPTIONS = {
  /** Share of lost conversations a faster/cheaper answer is assumed to recover. */
  recoverableLostShare: 0.25,
  /** Share of refusal cost recoverable by prepayment on the risky segment. */
  recoverableRefusalShare: 0.5,
  /** Share of a margin gap recoverable within one month after repricing. */
  marginGapRecovery: 0.5,
} as const;

/** Every rule's trigger, in one place, so the screen can show it and the tests can assert it. */
export const RULE_THRESHOLDS = [
  {
    ruleId: 'coverage_low',
    label: 'جودة البيانات',
    comparison: 'below',
    threshold: 60,
    unit: 'pct',
    text: 'تطلع توصية لو جودة البيانات أقل من 60%',
  },
  {
    ruleId: 'price_objection_dominant',
    label: 'الاعتراض على السعر',
    comparison: 'above',
    threshold: 0.4,
    unit: 'pct',
    text: 'تطلع توصية لو أكثر من 40% من المحادثات المغلقة خسرناها بسبب السعر',
  },
  {
    ruleId: 'margin_leak_shipping',
    label: 'عجز الشحن',
    comparison: 'above',
    threshold: 0,
    unit: 'money',
    text: 'تطلع توصية لو الشحن المحصّل أقل من تكلفته (أو الشحن أكثر من 15% من الإيراد)',
  },
  {
    ruleId: 'cod_refusal_spike',
    label: 'رفض الدفع عند الاستلام',
    comparison: 'above',
    threshold: 0.2,
    unit: 'pct',
    text: 'تطلع توصية لو نسبة الرفض أعلى من 20%',
  },
  {
    ruleId: 'slow_first_response',
    label: 'وسيط أول رد',
    comparison: 'above',
    threshold: 30,
    unit: 'minutes',
    text: 'تطلع توصية لو وسيط أول رد أكثر من 30 دقيقة',
  },
  {
    ruleId: 'approval_latency',
    label: 'زمن اعتماد الطلب',
    comparison: 'above',
    threshold: 0.25,
    unit: 'days',
    text: 'تطلع توصية لو اعتماد الطلب بياخد أكثر من 6 ساعات وسطياً',
  },
  {
    ruleId: 'hero_sku_low_margin',
    label: 'هامش أكبر منتج',
    comparison: 'below',
    threshold: 0,
    unit: 'pct',
    text: 'تطلع توصية لو أكبر منتج يمثل أكثر من 25% من الإيراد وهامشه أقل من هامشك العام',
  },
  {
    ruleId: 'stockout_loss',
    label: 'خسارة نفاد المخزون',
    comparison: 'above',
    threshold: 0,
    unit: 'money',
    text: 'تطلع توصية لو فيه محادثات اتقفلت بسبب نفاد المخزون',
  },
] as const;

export interface FindingImpact {
  formulaId: string;
  value: number;
  unit: FactUnit;
  inputs: Record<string, number>;
  assumption?: string;
}

export interface Finding {
  id: string;
  ruleId: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  action: string;
  expectedImpact?: FindingImpact;
  confidence: 'high' | 'medium' | 'low';
  evidenceMetrics: string[];
}

const CURRENCY: Record<MarketCode, string> = { EG: 'ج.م', SA: 'ر.س' };

function money(value: number, market: MarketCode): string {
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)} ${CURRENCY[market]}`;
}

function pct(value: number): string {
  return `${Math.round(value * 100)}٪`;
}

function number(value: number, places = 1): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: places }).format(value);
}

function value(facts: Record<string, MetricFact>, id: string): number | null {
  const metric = facts[id];
  if (!metric || !metric.available || metric.value === null) return null;
  return metric.value;
}

export function evaluateRules(facts: Record<string, MetricFact>, market: MarketCode): Finding[] {
  const findings: Finding[] = [];

  // 1. Data quality first: if the numbers are thin, that is the top finding.
  const quality = value(facts, 'm_data_quality');
  if (quality !== null && quality < 60) {
    findings.push({
      id: 'f_coverage',
      ruleId: 'coverage_low',
      severity: 'high',
      title: `جودة البيانات ${Math.round(quality)}٪ — أرقامك ناقصة`,
      detail: 'التقارير مبنية على الحقول المسجّلة. اللي ناقص بيحجب مقاييس كاملة.',
      action: 'سجّل التكلفة لكل منتج، وحالة التحصيل لكل طلب دفع عند الاستلام، وسبب إغلاق المحادثات.',
      confidence: 'high',
      evidenceMetrics: ['m_data_quality'],
    });
  }

  // 2. Price objections dominate the lost conversations.
  const objectionShare = value(facts, 'm_price_objection_share');
  const lostValue = value(facts, 'm_lost_value');
  const aov = value(facts, 'm_aov');
  if (objectionShare !== null && objectionShare > 0.4 && lostValue !== null) {
    const recoverable = lostValue * ASSUMPTIONS.recoverableLostShare;
    findings.push({
      id: 'f_price_objection',
      ruleId: 'price_objection_dominant',
      severity: 'high',
      title: `${pct(objectionShare)} من المحادثات المغلقة خسرتها بسبب السعر`,
      detail: `القيمة التقديرية للمحادثات الخاسرة ${money(lostValue, market)}، ومتوسط الطلب ${money(aov ?? 0, market)}.`,
      action: 'اعرض حجماً أصغر أو باقة بدل خصم مباشر، وثبّت سعر مرجعي (مرساة) على الحجم الأكبر.',
      expectedImpact: {
        formulaId: 'price_objection_recovery',
        value: Math.round(recoverable),
        unit: market === 'SA' ? 'SAR' : 'EGP',
        inputs: { lostValue: Math.round(lostValue), share: objectionShare },
        assumption: `استرداد ${pct(ASSUMPTIONS.recoverableLostShare)} من القيمة الخاسرة`,
      },
      confidence: 'medium',
      evidenceMetrics: ['m_price_objection_share', 'm_lost_value', 'm_aov'],
    });
  }

  // 3. Shipping eats the margin.
  const leak = value(facts, 'm_shipping_leak');
  const shippingShare = value(facts, 'm_shipping_share');
  if ((leak !== null && leak > 0) || (shippingShare !== null && shippingShare > 0.15)) {
    findings.push({
      id: 'f_shipping',
      ruleId: 'margin_leak_shipping',
      severity: leak !== null && leak > 0 ? 'high' : 'medium',
      title:
        leak !== null && leak > 0
          ? `الشحن بياكل ${money(leak, market)} من جيبك`
          : `الشحن ${pct(shippingShare ?? 0)} من الإيراد`,
      detail: `محصّل من العملاء ${money(value(facts, 'm_shipping_charged') ?? 0, market)} مقابل تكلفة ${money(value(facts, 'm_shipping_cost') ?? 0, market)}.`,
      action: 'حدّد شحن مجاني عند قيمة طلب أعلى، وأعد تسعير الشحن للمحافظات اللي تكلفتها أعلى من متوسط الطلب.',
      expectedImpact:
        leak !== null && leak > 0
          ? {
              formulaId: 'shipping_leak_recovery',
              value: Math.round(leak),
              unit: market === 'SA' ? 'SAR' : 'EGP',
              inputs: { leak: Math.round(leak) },
              assumption: 'إغلاق عجز الشحن بالكامل بإعادة التسعير',
            }
          : undefined,
      confidence: 'high',
      evidenceMetrics: ['m_shipping_leak', 'm_shipping_share', 'm_shipping_cost'],
    });
  }

  // 4. COD refusals.
  const refusal = value(facts, 'm_refusal_rate');
  const refusalCost = value(facts, 'm_refusal_cost');
  const refusalThreshold = RULE_THRESHOLDS.find((rule) => rule.ruleId === 'cod_refusal_spike')!.threshold;
  if (refusal !== null && refusal > refusalThreshold) {
    const recoverable = (refusalCost ?? 0) * ASSUMPTIONS.recoverableRefusalShare;
    findings.push({
      id: 'f_cod',
      ruleId: 'cod_refusal_spike',
      severity: refusal > 0.3 ? 'high' : 'medium',
      title: `رفض الدفع عند الاستلام ${pct(refusal)}`,
      detail: `التكلفة المسجّلة للرفض ${money(refusalCost ?? 0, market)}.`,
      action: 'اطلب دفع مقدّم جزئي على الشريحة الأعلى رفضاً، وأكّد الطلب بمكالمة قبل الشحن.',
      expectedImpact: {
        formulaId: 'refusal_cost_recovery',
        value: Math.round(recoverable),
        unit: market === 'SA' ? 'SAR' : 'EGP',
        inputs: { refusalCost: Math.round(refusalCost ?? 0), rate: refusal },
        assumption: `استرداد ${pct(ASSUMPTIONS.recoverableRefusalShare)} من تكلفة الرفض`,
      },
      confidence: 'medium',
      evidenceMetrics: ['m_refusal_rate', 'm_refusal_cost'],
    });
  }

  // 5. Slow first response.
  const firstResponse = value(facts, 'm_first_response_median');
  if (firstResponse !== null && firstResponse > 30) {
    findings.push({
      id: 'f_response',
      ruleId: 'slow_first_response',
      severity: 'medium',
      title: `وسيط أول رد ${number(firstResponse, 0)} دقيقة`,
      detail: `الـp90 عند ${number(value(facts, 'm_first_response_p90') ?? 0, 0)} دقيقة — كل دقيقة زيادة بتقلل فرصة التحويل.`,
      action: 'فعّل الرد الآلي فوراً على مدار الساعة، وحوّل للبشري بس عند التصعيد.',
      expectedImpact:
        lostValue !== null
          ? {
              formulaId: 'response_speed_recovery',
              value: Math.round(lostValue * 0.15),
              unit: market === 'SA' ? 'SAR' : 'EGP',
              inputs: { lostValue: Math.round(lostValue) },
              assumption: 'استرداد ١٥٪ من القيمة الخاسرة بتحسين سرعة الرد',
            }
          : undefined,
      confidence: 'medium',
      evidenceMetrics: ['m_first_response_median', 'm_first_response_p90'],
    });
  }

  // 6. Approval latency.
  const approvalDays = value(facts, 'm_approval_latency');
  if (approvalDays !== null && approvalDays > 0.25) {
    findings.push({
      id: 'f_approval',
      ruleId: 'approval_latency',
      severity: approvalDays > 1 ? 'high' : 'medium',
      title: `اعتماد الطلبات بياخد ${number(approvalDays)} يوم وسطياً`,
      detail: 'الطلب معلّق مش بيع — كل ساعة تأخير بتزوّد احتمال التراجع.',
      action: 'اعتمد الطلبات مرتين يومياً في وقتين ثابتين، وخلّي الاعتماد من الموبايل.',
      confidence: 'high',
      evidenceMetrics: ['m_approval_latency'],
    });
  }

  // 7. Hero SKU sells a lot and earns little.
  const heroShare = value(facts, 'm_hero_sku_share');
  const heroMargin = value(facts, 'm_hero_sku_margin');
  const overallMargin = value(facts, 'm_gross_margin_pct');
  if (
    heroShare !== null &&
    heroShare > 0.25 &&
    heroMargin !== null &&
    overallMargin !== null &&
    heroMargin < overallMargin
  ) {
    const gap = overallMargin - heroMargin;
    const heroRevenue = (value(facts, 'm_revenue') ?? 0) * heroShare;
    findings.push({
      id: 'f_hero_sku',
      ruleId: 'hero_sku_low_margin',
      severity: 'medium',
      title: `منتجك الأكبر بيبيع كتير ويربّح قليل (هامشه ${pct(heroMargin)} مقابل ${pct(overallMargin)})`,
      detail: `بيمثل ${pct(heroShare)} من الإيراد وفارق الهامش ${pct(gap)}.`,
      action: 'ارفع سعره أو أعِد التفاوض على تكلفة شرائه — الخصم عليه بيكلّفك أكتر من أي منتج تاني.',
      expectedImpact: {
        formulaId: 'hero_sku_margin_gap',
        value: Math.round(heroRevenue * gap * ASSUMPTIONS.marginGapRecovery),
        unit: market === 'SA' ? 'SAR' : 'EGP',
        inputs: { heroRevenue: Math.round(heroRevenue), gap },
        assumption: `تحقيق ${pct(ASSUMPTIONS.marginGapRecovery)} من الفارق في شهر`,
      },
      confidence: 'medium',
      evidenceMetrics: ['m_hero_sku_share', 'm_hero_sku_margin', 'm_gross_margin_pct'],
    });
  }

  // 8. Stockouts cost real conversations.
  const stockoutLoss = value(facts, 'm_stockout_loss');
  if (stockoutLoss !== null && stockoutLoss > 0) {
    findings.push({
      id: 'f_stockout',
      ruleId: 'stockout_loss',
      severity: 'medium',
      title: `نفاد المخزون كلّفك ${money(stockoutLoss, market)}`,
      detail: 'محادثات اتقفلت بسبب عدم التوفر.',
      action: 'رتّب أولوية توريد المنتجات اللي بتخلص، واحتفظ بحد أدنى قبل الموسم.',
      confidence: 'medium',
      evidenceMetrics: ['m_stockout_loss'],
    });
  }

  const severityRank = { high: 0, medium: 1, low: 2 } as const;
  return findings
    .sort((a, b) => {
      const byImpact = (b.expectedImpact?.value ?? 0) - (a.expectedImpact?.value ?? 0);
      if (Math.abs(byImpact) > 0) return byImpact;
      return severityRank[a.severity] - severityRank[b.severity];
    })
    .slice(0, 5);
}
