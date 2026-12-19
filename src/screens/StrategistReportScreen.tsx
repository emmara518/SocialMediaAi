import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Calculator,
  CheckCircle2,
  HelpCircle,
  Layers,
  Loader2,
  Menu,
  Package,
  RefreshCw,
  Sparkles,
  Target,
  Truck,
} from 'lucide-react';
import { useLuster } from '../services/lusterStore';
import {
  formatFactValue,
  strategistApi,
} from '../services/strategistService';
import type {
  StrategistPlan,
  StrategistReport,
  StrategyResult,
} from '../services/strategistService';
import type { MarketCode } from '../types/luster';

/**
 * Strategist report screen (v2 v1 scope).
 *
 * Reading order is deliberate: what we are not sure about first, then the
 * numbers, then the recommendations with their money impact. Every number is
 * computed on the server from the database; nothing here is a model output.
 */

const MARKET_LABEL: Record<MarketCode, string> = { EG: 'مصر', SA: 'السعودية' };

const SEVERITY_STYLE: Record<string, string> = {
  high: 'bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]',
  medium: 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]',
  low: 'bg-[#EDE9FE] text-[#5B21B6] border-[#DDD6FE]',
};

const SEVERITY_LABEL: Record<string, string> = {
  high: 'أولوية عالية',
  medium: 'أولوية متوسطة',
  low: 'أولوية منخفضة',
};

function formatStepValue(step: { value: number; unit: 'money' | 'pct' }, currency: string): string {
  const money = currency === 'SAR' ? 'ر.س' : 'ج.م';
  const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(step.value);
  return step.unit === 'pct' ? `${formatted}%` : `${formatted} ${money}`;
}

function StepList({
  steps,
  currency,
}: {
  steps: Array<{ label: string; value: number; unit: 'money' | 'pct'; note?: string }>;
  currency: string;
}) {
  return (
    <div className="mt-2 space-y-1">
      {steps.map((step) => (
        <div key={step.label}>
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="text-[#524C63] font-bold">{step.label}</span>
            <span className="text-[#1A1625] font-extrabold" dir="ltr">
              {formatStepValue(step, currency)}
            </span>
          </div>
          {step.note && (
            <p className="text-[10px] text-[#9A93AA] leading-snug">{arabicCurrency(step.note)}</p>
          )}
        </div>
      ))}
    </div>
  );
}

function arabicCurrency(note?: string): string | undefined {
  if (!note) return note;
  return note.replace(/\bEGP\b/g, 'ج.م').replace(/\bSAR\b/g, 'ر.س');
}

function AssumptionTag({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] border border-[#FDE68A] px-2 py-0.5 text-[10px] font-bold text-[#92400E]">
      <AlertTriangle className="w-3 h-3" />
      افتراض: {text}
    </span>
  );
}

function SectionTitle({
  icon: Icon,
  title,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint?: string;
}) {
  return (
    <div className="flex items-start gap-2.5 mb-2.5">
      <div className="w-8 h-8 rounded-xl bg-[#EDE9FE] text-[#5B21B6] flex items-center justify-center shrink-0">
        <Icon className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-extrabold text-[#1A1625]">{title}</p>
        {hint && <p className="text-[11px] text-[#7C7591] leading-relaxed">{hint}</p>}
      </div>
    </div>
  );
}

export function StrategistReportScreen() {
  const { setDrawerOpen, products } = useLuster();
  const [market, setMarket] = useState<MarketCode>('EG');
  const [report, setReport] = useState<StrategistReport | null>(null);
  const [plan, setPlan] = useState<StrategistPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [ladder, setLadder] = useState<StrategyResult | null>(null);
  const [bundleResult, setBundleResult] = useState<StrategyResult | null>(null);
  const [thresholdResult, setThresholdResult] = useState<StrategyResult | null>(null);
  const [bundleDiscount, setBundleDiscount] = useState('10');
  const [ladderProductId, setLadderProductId] = useState<string>('');
  const [ladderSize, setLadderSize] = useState<string>('');
  const [busyTemplate, setBusyTemplate] = useState<string | null>(null);

  const load = useCallback(
    async (regenerate: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const next = regenerate
          ? await strategistApi.generate(market)
          : (await strategistApi.latest(market)) ?? (await strategistApi.generate(market));
        setReport(next);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل التقرير.');
      } finally {
        setLoading(false);
      }
    },
    [market]
  );

  useEffect(() => {
    void load(false);
    setPlan(null);
    setLadder(null);
    setBundleResult(null);
    setThresholdResult(null);
  }, [load]);

  const runTemplate = async (template: string, body: Record<string, unknown>) => {
    setBusyTemplate(template);
    try {
      const result = await strategistApi.strategy(template, { market, ...body });
      if (template === 'pricing_ladder') setLadder(result);
      if (template === 'bundle') setBundleResult(result);
      if (template === 'threshold_offer') setThresholdResult(result);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تشغيل القالب.');
    } finally {
      setBusyTemplate(null);
    }
  };

  const generatePlan = async (period: 'week' | 'month') => {
    if (!report) return;
    try {
      setPlan(await strategistApi.plan(market, period, report.reportId));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر توليد الخطة.');
    }
  };

  const ladderProduct = products.find((product) => product.id === ladderProductId) ?? products[0];
  const ladderSizes = ladderProduct?.sizes ?? [];
  const activeSize = ladderSizes.includes(ladderSize) ? ladderSize : ladderSizes[0] ?? '';

  const visibleFacts = (report?.facts ?? []).filter(
    (fact) => fact.available && fact.id !== 'm_data_quality'
  );

  return (
    <div className="pb-[140px] min-h-dvh bg-[#F7F6FC]">
      <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-[var(--luster-border)]/70">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="القائمة"
          className="w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#1A1625]"
        >
          <Menu className="w-5 h-5" />
        </button>
        <h1 className="text-lg font-extrabold text-[#1A1625]">المستشار</h1>
        <button
          type="button"
          onClick={() => void load(true)}
          aria-label="تحديث التقرير"
          className="w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#5B556B]"
        >
          <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </header>

      <main className="px-4 pt-3 space-y-4">
        <div className="grid grid-cols-2 gap-1.5">
          {(['EG', 'SA'] as MarketCode[]).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setMarket(code)}
              className={`h-10 rounded-xl text-sm font-bold border transition-colors ${
                market === code
                  ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                  : 'bg-white text-[#524C63] border-[var(--luster-border)]'
              }`}
            >
              {MARKET_LABEL[code]}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-2xl bg-[#FEE2E2] border border-[#FECACA] px-4 py-3 text-sm font-bold text-[#B91C1C]">
            {error}
          </div>
        )}

        {loading && !report ? (
          <div className="rounded-2xl bg-white border border-[var(--luster-border)] px-4 py-10 flex flex-col items-center gap-3">
            <Loader2 className="w-6 h-6 text-[#6D28D9] animate-spin" />
            <p className="text-sm font-bold text-[#7C7591]">بنجهّز التقرير من بياناتك…</p>
          </div>
        ) : null}

        {report && (
          <>
            {/* 1. ما لا نعرفه — قبل أي رقم */}
            <section
              data-testid="unknowns-section"
              className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-3.5"
            >
              <SectionTitle
                icon={HelpCircle}
                title="اللي مش متأكد منه"
                hint={`جودة البيانات ${report.dataQuality.score}% — اقرأ ده قبل الأرقام`}
              />
              <ul className="space-y-1.5">
                {(report.assumptions ?? []).map((assumption) => (
                  <li key={assumption.id} className="text-[12px] leading-relaxed text-[#92400E]">
                    <span className="font-extrabold">افتراض: </span>
                    {assumption.text}
                  </li>
                ))}
                {(report.unknowns ?? []).map((unknown, index) => (
                  <li key={`u-${index}`} className="text-[12px] leading-relaxed text-[#92400E]">
                    <span className="font-extrabold">ناقص: </span>
                    {unknown}
                  </li>
                ))}
                {report.assumptions.length === 0 && report.unknowns.length === 0 && (
                  <li className="text-[12px] text-[#92400E]">
                    مفيش افتراضات ولا حقول ناقصة في الفترة دي.
                  </li>
                )}
              </ul>
            </section>

            {/* 2. الأرقام */}
            <section data-testid="numbers-section">
              <SectionTitle
                icon={BarChart3}
                title="الأرقام"
                hint={`${new Date(report.period.from).toLocaleDateString('ar-EG')} → ${new Date(report.period.to).toLocaleDateString('ar-EG')}`}
              />
              <div className="grid grid-cols-2 gap-2">
                {visibleFacts.map((fact) => (
                  <div
                    key={fact.id}
                    className="rounded-2xl bg-white border border-[var(--luster-border)] p-3"
                  >
                    <p className="text-[11px] font-bold text-[#7C7591] leading-tight">{fact.label}</p>
                    <p className="text-lg font-extrabold text-[#1A1625] mt-1" dir="ltr">
                      {formatFactValue(fact, market)}
                    </p>
                    <p className="text-[10px] text-[#9A93AA] mt-0.5">
                      تغطية{' '}
                      <span dir="ltr">{Math.round(fact.coverage * 100)}%</span>
                    </p>
                  </div>
                ))}
                {visibleFacts.length === 0 && (
                  <div className="col-span-2 rounded-2xl bg-white border border-[var(--luster-border)] p-4 text-sm text-[#7C7591]">
                    مفيش مقياس مكتمل التغطية في الفترة دي — شوف «اللي مش متأكد منه» فوق.
                  </div>
                )}
              </div>
            </section>

            {/* 3. التوصيات بأثرها */}
            <section data-testid="findings-section">
              <SectionTitle
                icon={Sparkles}
                title="التوصيات"
                hint="مرتبة بالأثر المالي، وكل توصية بأثرها المحسوب"
              />
              <div className="space-y-2">
                {report.findings.map((finding) => (
                  <article
                    key={finding.id}
                    className="rounded-2xl bg-white border border-[var(--luster-border)] p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-extrabold text-[#1A1625] leading-snug flex-1">
                        {finding.title}
                      </p>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border shrink-0 ${
                          SEVERITY_STYLE[finding.severity] ?? SEVERITY_STYLE.low
                        }`}
                      >
                        {SEVERITY_LABEL[finding.severity]}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#524C63] leading-relaxed mt-1.5">{finding.detail}</p>
                    <div className="mt-2 rounded-xl bg-[#F5F3FF] px-3 py-2">
                      <p className="text-[11px] font-bold text-[#5B21B6]">الإجراء</p>
                      <p className="text-[12px] text-[#3F3A50] leading-relaxed">{finding.action}</p>
                    </div>
                    {finding.expectedImpact && (
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#7C7591]">الأثر المتوقع</span>
                        <span className="text-sm font-extrabold text-[#15803D]" dir="ltr">
                          {new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(
                            finding.expectedImpact.value
                          )}{' '}
                          {finding.expectedImpact.unit === 'SAR' ? 'ر.س' : 'ج.م'}
                        </span>
                      </div>
                    )}
                    {finding.expectedImpact?.assumption && (
                      <p className="text-[10px] text-[#9A93AA] mt-1">
                        {finding.expectedImpact.assumption}
                      </p>
                    )}
                  </article>
                ))}
                {report.findings.length === 0 && (
                  <div className="rounded-2xl bg-white border border-[var(--luster-border)] p-4 text-sm text-[#7C7591]">
                    مفيش توصية قوية في الفترة دي — الأرقام الأساسية سليمة.
                  </div>
                )}

                {/* Why a report can be quiet: every rule and the line it needs. */}
                <details
                  data-testid="rule-thresholds"
                  className="rounded-2xl bg-white border border-[var(--luster-border)] px-3.5 py-3"
                >
                  <summary className="text-[12px] font-extrabold text-[#3F3A50] cursor-pointer">
                    حدود القواعد ({report.thresholds.length}) — بنقيس على إيه
                  </summary>
                  <ul className="mt-2 space-y-1.5">
                    {report.thresholds.map((rule) => (
                      <li key={rule.ruleId} className="text-[11px] leading-relaxed text-[#524C63]">
                        <span className="font-extrabold text-[#1A1625]">{rule.label}: </span>
                        {rule.text}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            </section>

            {/* 4. الخطة */}
            <section data-testid="plan-section">
              <SectionTitle icon={Target} title="الخطة" hint="كل هدف له قياس وموعد" />
              <div className="flex flex-wrap gap-1.5 mb-2">
                <AssumptionTag text="بداية الأسبوع الأحد" />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void generatePlan('week')}
                  className="flex-1 h-11 rounded-xl bg-[#6D28D9] text-white text-sm font-extrabold"
                >
                  خطة الأسبوع
                </button>
                <button
                  type="button"
                  onClick={() => void generatePlan('month')}
                  className="flex-1 h-11 rounded-xl bg-[#EDE9FE] text-[#5B21B6] text-sm font-extrabold"
                >
                  خطة الشهر
                </button>
              </div>
              {plan && (
                <div className="mt-2 space-y-2">
                  <p className="text-[11px] font-bold text-[#7C7591]">
                    {plan.startsOn} → {plan.endsOn}
                  </p>
                  {plan.objectives.map((objective) => (
                    <div
                      key={objective.id}
                      className="rounded-2xl bg-white border border-[var(--luster-border)] p-3"
                    >
                      <p className="text-[13px] font-extrabold text-[#1A1625] leading-snug">
                        {objective.title}
                      </p>
                      <p className="text-[11px] text-[#524C63] mt-1" dir="ltr">
                        {objective.baseline.value ?? '—'} → {objective.target.value ?? '—'}{' '}
                        {objective.target.unit === 'pct' ? '' : objective.target.unit}
                      </p>
                      <p className="text-[11px] text-[#7C7591] mt-1">{objective.checkHow}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 5. القوالب */}
            <section data-testid="templates-section">
              <SectionTitle icon={Layers} title="القوالب" hint="كل قالب بيحسب أثره، ومش بيقترح حاجة تحت الحد الآمن" />
              <div className="flex flex-wrap gap-1.5 mb-2">
                <AssumptionTag text="الحد الآمن للهامش 15%" />
              </div>

              <div className="rounded-2xl bg-white border border-[var(--luster-border)] p-3.5 mb-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-extrabold text-[#1A1625]">سلم الأسعار</p>
                  <Calculator className="w-4 h-4 text-[#7C7591]" />
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <select
                    value={ladderProduct?.id ?? ''}
                    onChange={(event) => {
                      setLadderProductId(event.target.value);
                      setLadderSize('');
                      setLadder(null);
                    }}
                    aria-label="المنتج"
                    className="h-10 rounded-xl bg-[#FAF9FE] border border-[#DDD6FE] px-2 text-[12px] font-bold text-[#3F3A50]"
                  >
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={activeSize}
                    onChange={(event) => {
                      setLadderSize(event.target.value);
                      setLadder(null);
                    }}
                    aria-label="الحجم"
                    className="h-10 rounded-xl bg-[#FAF9FE] border border-[#DDD6FE] px-2 text-[12px] font-bold text-[#3F3A50]"
                  >
                    {ladderSizes.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={busyTemplate === 'pricing_ladder' || !ladderProduct || !activeSize}
                  onClick={() =>
                    void runTemplate('pricing_ladder', {
                      productId: ladderProduct?.id,
                      size: activeSize,
                    })
                  }
                  className="mt-2 w-full h-10 rounded-xl bg-[#F5F3FF] text-[#5B21B6] text-xs font-extrabold disabled:opacity-60"
                >
                  {busyTemplate === 'pricing_ladder' ? 'بيحسب…' : 'احسب السلم'}
                </button>
                {ladder && (
                  <div>
                    <StepList steps={ladder.steps} currency={ladder.currency} />
                    {ladder.rejectedReason && (
                      <p className="text-[11px] text-[#B91C1C] font-bold">{ladder.rejectedReason}</p>
                    )}
                    {ladder.warnings.map((warning) => (
                      <p key={warning} className="text-[11px] text-[#B45309]">
                        {warning}
                      </p>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-white border border-[var(--luster-border)] p-3.5 mb-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-extrabold text-[#1A1625]">باقة</p>
                  <Package className="w-4 h-4 text-[#7C7591]" />
                </div>
                <div className="flex items-center gap-2 mt-2">
                  <input
                    type="number"
                    value={bundleDiscount}
                    onChange={(event) => setBundleDiscount(event.target.value)}
                    className="w-20 h-10 rounded-xl bg-[#FAF9FE] border border-[#DDD6FE] px-3 text-sm"
                    dir="ltr"
                  />
                  <span className="text-[12px] font-bold text-[#524C63]">٪ خصم</span>
                  <button
                    type="button"
                    disabled={busyTemplate === 'bundle'}
                    onClick={() =>
                      void runTemplate('bundle', {
                        items: [
                          { productId: 'prod-degreaser', size: '4 لتر', quantity: 1 },
                          { productId: 'prod-freshener', size: '2 لتر', quantity: 1 },
                        ],
                        discountPct: Number(bundleDiscount) / 100,
                      })
                    }
                    className="flex-1 h-10 rounded-xl bg-[#F5F3FF] text-[#5B21B6] text-xs font-extrabold disabled:opacity-60"
                  >
                    {busyTemplate === 'bundle' ? 'بيحسب…' : 'احسب الباقة'}
                  </button>
                </div>
                {bundleResult && (
                  <div>
                    <StepList steps={bundleResult.steps} currency={bundleResult.currency} />
                    {bundleResult.rejectedReason && (
                      <p className="text-[11px] text-[#B91C1C] font-bold">{bundleResult.rejectedReason}</p>
                    )}
                    {bundleResult.ok && (
                      <p className="text-[11px] text-[#15803D] font-bold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> الباقة آمنة على الهامش
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-white border border-[var(--luster-border)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-extrabold text-[#1A1625]">حد الشحن المجاني</p>
                  <Truck className="w-4 h-4 text-[#7C7591]" />
                </div>
                <button
                  type="button"
                  disabled={busyTemplate === 'threshold_offer'}
                  onClick={() => void runTemplate('threshold_offer', {})}
                  className="mt-2 w-full h-10 rounded-xl bg-[#F5F3FF] text-[#5B21B6] text-xs font-extrabold disabled:opacity-60"
                >
                  {busyTemplate === 'threshold_offer' ? 'بيحسب…' : 'احسب حد الشحن المجاني'}
                </button>
                {thresholdResult && (
                  <div>
                    <StepList steps={thresholdResult.steps} currency={thresholdResult.currency} />
                    {thresholdResult.rejectedReason && (
                      <p className="text-[11px] text-[#B91C1C] font-bold">{thresholdResult.rejectedReason}</p>
                    )}
                    {thresholdResult.impact && (
                      <p className="text-[11px] text-[#15803D] font-bold">
                        زيادة متوقعة في الطلب:{' '}
                        {new Intl.NumberFormat('en-US').format(thresholdResult.impact.value)}{' '}
                        {thresholdResult.currency === 'SAR' ? 'ر.س' : 'ج.م'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>

            <p className="text-[10px] text-[#9A93AA] leading-relaxed pt-1">
              محرك القواعد {report.engine.rulesVersion} · مفيش موديل في المسار ده ·{' '}
              <span dir="ltr">{report.engine.factsHash.slice(0, 18)}…</span>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
