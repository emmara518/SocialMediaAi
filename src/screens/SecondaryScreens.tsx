import React, { useState } from 'react';
import {
  Menu,
  Tag,
  BookOpen,
  Plus,
  Users,
  BarChart2,
  Search,
  MessageCircle,
  X,
  ChevronLeft,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLuster } from '../services/lusterStore';
import { MarketCode, PricingTier } from '../types/luster';
import {
  MARKET_META,
  PRICING_TIER_META,
  formatCurrency,
  resolveUnitPrice,
} from '../services/pricingService';
import { EmptyState } from '../components/ui/FeedbackStates';

function SecondaryHeader({
  title,
  rightAction,
}: {
  title: string;
  rightAction?: React.ReactNode;
}) {
  const { setDrawerOpen } = useLuster();
  return (
    <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-[var(--luster-border)]/70">
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        aria-label="القائمة"
        className="w-10 h-10 rounded-xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#1A1625]"
      >
        <Menu className="w-5 h-5" />
      </button>
      <h1 className="text-xl font-extrabold text-[#1A1625]">{title}</h1>
      <div className="w-10 flex justify-end">{rightAction}</div>
    </header>
  );
}

/* ---------------- PRICING SCREEN ---------------- */
export function PricingScreen() {
  const { products, priceMatrices, navigate } = useLuster();
  const [market, setMarket] = useState<MarketCode>('EG');
  const [tier, setTier] = useState<PricingTier>('retail');

  return (
    <div className="pb-32 min-h-dvh bg-[#F7F6FC]">
      <SecondaryHeader title="الأسعار" />
      <main className="px-4 pt-3 space-y-4">
        <div className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
          <div className="grid grid-cols-2 gap-2 p-1 bg-[#F5F3FF] rounded-2xl">
            {(['EG', 'SA'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMarket(m)}
                className={`min-h-[44px] rounded-xl text-sm font-extrabold transition-all ${
                  market === m
                    ? 'bg-white text-[#6D28D9] shadow-xs'
                    : 'text-[#5B556B]'
                }`}
              >
                {MARKET_META[m].flag} {MARKET_META[m].label} (
                {MARKET_META[m].currencySymbol})
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(['retail', 'wholesale', 'bulk_wholesale'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTier(t)}
                className={`min-h-[42px] rounded-xl text-sm font-bold border transition-colors ${
                  tier === t
                    ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                    : 'bg-white text-[#5B556B] border-[var(--luster-border)]'
                }`}
              >
                {PRICING_TIER_META[t].label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {products.map((prod) => (
            <button
              key={prod.id}
              type="button"
              onClick={() =>
                navigate({ screen: 'product_detail', productId: prod.id })
              }
              className="w-full bg-white rounded-[18px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] text-start space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Tag className="w-4 h-4 text-[#6D28D9] shrink-0" />
                  <h2 className="text-base font-extrabold text-[#1A1625] truncate">
                    {prod.name}
                  </h2>
                </div>
                <ChevronLeft className="w-4 h-4 text-[#8E88A1] shrink-0" />
              </div>

              <div className="grid grid-cols-3 gap-2">
                {prod.sizes.map((sz) => {
                  const val = resolveUnitPrice(
                    priceMatrices,
                    prod.id,
                    sz,
                    market,
                    tier
                  );
                  return (
                    <div
                      key={sz}
                      className="rounded-xl bg-[#FAF9FE] border border-[var(--luster-border)] p-2.5 text-center"
                    >
                      <p className="text-xs font-medium text-[#6B6580]">{sz}</p>
                      <p className="text-sm font-extrabold text-[#6D28D9] tabular-nums mt-0.5">
                        {formatCurrency(val, market)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}

/* ---------------- KNOWLEDGE BASE SCREEN ---------------- */
const kbSchema = z.object({
  title: z.string().trim().min(4, 'العنوان مطلوب (4 أحرف على الأقل)'),
  category: z.string().trim().min(2, 'التصنيف مطلوب'),
  summary: z.string().trim().min(10, 'يرجى كتابة المحتوى الإرشادي'),
});
type KbFormValues = z.infer<typeof kbSchema>;

export function KnowledgeBaseScreen() {
  const { knowledgeBase, toggleKnowledgeEntry, addKnowledgeEntry } = useLuster();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<KbFormValues>({
    resolver: zodResolver(kbSchema),
    defaultValues: { title: '', category: 'إرشادات السلامة', summary: '' },
  });

  const filtered = knowledgeBase.filter((entry) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      entry.title.toLowerCase().includes(q) ||
      entry.summary.toLowerCase().includes(q) ||
      entry.category.toLowerCase().includes(q)
    );
  });

  const onSubmit = (values: KbFormValues) => {
    addKnowledgeEntry({ ...values, active: true });
    setModalOpen(false);
    reset();
  };

  return (
    <div className="pb-32 min-h-dvh bg-[#F7F6FC]">
      <SecondaryHeader
        title="قاعدة المعرفة"
        rightAction={
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            aria-label="إضافة معلومة"
            className="w-10 h-10 rounded-full bg-[#6D28D9] text-white flex items-center justify-center"
          >
            <Plus className="w-5 h-5" />
          </button>
        }
      />

      <main className="px-4 pt-3 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#8E88A1] absolute start-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث في قاعدة معرفة المساعد الذكي..."
            className="w-full h-[46px] bg-white rounded-full border border-[var(--luster-border)] ps-10 pe-4 text-base"
          />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title="لا توجد مقالات مطابقة"
            description="أضف تعليمات جديدة لتدريب المساعد الذكي على إجابات أدق."
            actionLabel="إضافة مقالة"
            onAction={() => setModalOpen(true)}
          />
        ) : (
          filtered.map((entry) => (
            <div
              key={entry.id}
              className="bg-white rounded-[18px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <BookOpen className="w-4 h-4 text-[#6D28D9] mt-1 shrink-0" />
                  <div>
                    <h2 className="text-base font-extrabold text-[#1A1625]">
                      {entry.title}
                    </h2>
                    <p className="text-xs text-[#7C7591] mt-0.5">
                      {entry.category} · {entry.updatedAt}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleKnowledgeEntry(entry.id)}
                  className={`px-3 py-1 rounded-full text-xs font-bold shrink-0 ${
                    entry.active
                      ? 'bg-[#DCFCE7] text-[#15803D]'
                      : 'bg-[#F3F4F6] text-[#6B7280]'
                  }`}
                >
                  {entry.active ? 'مفعّل' : 'متوقف'}
                </button>
              </div>
              <p className="text-sm text-[#5B556B] leading-relaxed">
                {entry.summary}
              </p>
            </div>
          ))
        )}
      </main>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-[430px] bg-white rounded-t-[26px] p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-extrabold text-[#1A1625]">
                إضافة قاعدة معرفة جديدة
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-10 h-10 rounded-full bg-[#F5F3FF] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
              <div>
                <input
                  type="text"
                  {...register('title')}
                  placeholder="عنوان القاعدة أو السياسة"
                  className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base"
                />
                {errors.title && (
                  <p className="text-sm text-[#DC2626] mt-1">
                    {errors.title.message}
                  </p>
                )}
              </div>
              <div>
                <input
                  type="text"
                  {...register('category')}
                  placeholder="التصنيف"
                  className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base"
                />
              </div>
              <div>
                <textarea
                  rows={3}
                  {...register('summary')}
                  placeholder="المحتوى المعتمد للمساعد الذكي..."
                  className="w-full rounded-xl border border-[var(--luster-border-strong)] p-3 text-base"
                />
                {errors.summary && (
                  <p className="text-sm text-[#DC2626] mt-1">
                    {errors.summary.message}
                  </p>
                )}
              </div>
              <button
                type="submit"
                className="w-full min-h-[48px] rounded-[14px] bg-[#6D28D9] text-white text-base font-bold"
              >
                حفظ في قاعدة المعرفة
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- CUSTOMERS SCREEN ---------------- */
export function CustomersScreen() {
  const { customers, conversations, navigate } = useLuster();
  const [marketFilter, setMarketFilter] = useState<'ALL' | MarketCode>('ALL');

  const filtered = customers.filter(
    (c) => marketFilter === 'ALL' || c.market === marketFilter
  );

  return (
    <div className="pb-32 min-h-dvh bg-[#F7F6FC]">
      <SecondaryHeader title="العملاء" />
      <main className="px-4 pt-3 space-y-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {(['ALL', 'EG', 'SA'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMarketFilter(m)}
              className={`min-h-[40px] px-4 rounded-full text-sm font-bold whitespace-nowrap ${
                marketFilter === m
                  ? 'bg-[#6D28D9] text-white'
                  : 'bg-white text-[#5B556B] border border-[var(--luster-border)]'
              }`}
            >
              {m === 'ALL' ? 'جميع الأسواق' : MARKET_META[m].label}
            </button>
          ))}
        </div>

        <div className="space-y-2.5">
          {filtered.map((cust) => {
            const conv = conversations.find((c) => c.customerId === cust.id);
            return (
              <div
                key={cust.id}
                className="bg-white rounded-[18px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-full bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center font-extrabold shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-extrabold text-[#1A1625] truncate">
                      {cust.name}
                    </h2>
                    <p className="text-sm text-[#6B6580] mt-0.5">
                      {MARKET_META[cust.market].label} ·{' '}
                      {PRICING_TIER_META[cust.segment].label} ·{' '}
                      <span className="tabular-nums">{cust.totalOrders}</span>{' '}
                      طلبات
                    </p>
                  </div>
                </div>

                {conv && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate({
                        screen: 'conversation_detail',
                        conversationId: conv.id,
                      })
                    }
                    aria-label={`محادثة ${cust.name}`}
                    className="w-11 h-11 rounded-xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center shrink-0"
                  >
                    <MessageCircle className="w-5 h-5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}

/* ---------------- REPORTS SCREEN ---------------- */
export function ReportsScreen() {
  const { orders, conversations } = useLuster();
  const approved = orders.filter((o) => o.status === 'approved').length;
  const pending = orders.filter((o) => o.status === 'pending_approval').length;
  const rejected = orders.filter((o) => o.status === 'rejected').length;
  const aiChats = conversations.filter((c) => c.controlMode === 'ai').length;
  const humanChats = conversations.filter(
    (c) => c.controlMode === 'human_active'
  ).length;
  const egOrders = orders.filter((o) => o.market === 'EG').length;
  const saOrders = orders.filter((o) => o.market === 'SA').length;

  return (
    <div className="pb-32 min-h-dvh bg-[#F7F6FC]">
      <SecondaryHeader title="التقارير" />
      <main className="px-4 pt-3 space-y-4">
        <div className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-[#6D28D9]" />
            <h2 className="text-base font-extrabold text-[#1A1625]">
              ملخص حالة الطلبات
            </h2>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-3.5 rounded-2xl bg-[#DCFCE7]">
              <p className="text-2xl font-extrabold text-[#15803D] tabular-nums">
                {approved}
              </p>
              <p className="text-xs font-bold text-[#166534] mt-0.5">معتمدة</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#FEF3C7]">
              <p className="text-2xl font-extrabold text-[#B45309] tabular-nums">
                {pending}
              </p>
              <p className="text-xs font-bold text-[#92400E] mt-0.5">معلقة</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#FEE2E2]">
              <p className="text-2xl font-extrabold text-[#DC2626] tabular-nums">
                {rejected}
              </p>
              <p className="text-xs font-bold text-[#991B1B] mt-0.5">مرفوضة</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3">
          <h2 className="text-base font-extrabold text-[#1A1625]">
            توزيع المحادثات والأسواق
          </h2>
          <div className="space-y-2.5 text-base">
            <div className="flex items-center justify-between py-2 border-b border-[var(--luster-border)]">
              <span className="text-[#5B556B]">محادثات بإدارة المساعد الذكي</span>
              <span className="font-extrabold text-[#6D28D9] tabular-nums">
                {aiChats}
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[var(--luster-border)]">
              <span className="text-[#5B556B]">محادثات مستلمة بشرياً</span>
              <span className="font-extrabold text-[#1D4ED8] tabular-nums">
                {humanChats}
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[var(--luster-border)]">
              <span className="text-[#5B556B]">طلبات سوق مصر (EG)</span>
              <span className="font-extrabold text-[#1A1625] tabular-nums">
                {egOrders}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#5B556B]">طلبات سوق السعودية (SA)</span>
              <span className="font-extrabold text-[#1A1625] tabular-nums">
                {saOrders}
              </span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
