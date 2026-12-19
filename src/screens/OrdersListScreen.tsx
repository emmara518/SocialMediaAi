import React, { useEffect, useState } from 'react';
import {
  Menu,
  Search,
  Clock,
  CheckCircle2,
  XCircle,
  Edit3,
  ChevronLeft,
  X,
} from 'lucide-react';
import { useLuster } from '../services/lusterStore';
import { OrderFilter, OrderStatus } from '../types/luster';
import {
  MARKET_META,
  PRICING_TIER_META,
  calculateOrderTotal,
  formatCurrency,
} from '../services/pricingService';
import { EmptyState, LoadingSkeleton } from '../components/ui/FeedbackStates';

const STATUS_BADGE: Record<
  OrderStatus,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  pending_approval: {
    label: 'بانتظار الموافقة',
    className: 'bg-[#FEF3C7] text-[#B45309]',
    icon: Clock,
  },
  changes_requested: {
    label: 'طلب تعديل',
    className: 'bg-[#EDE9FE] text-[#6D28D9]',
    icon: Edit3,
  },
  approved: {
    label: 'معتمد',
    className: 'bg-[#DCFCE7] text-[#15803D]',
    icon: CheckCircle2,
  },
  rejected: {
    label: 'مرفوض',
    className: 'bg-[#FEE2E2] text-[#DC2626]',
    icon: XCircle,
  },
};

export function OrdersListScreen({
  initialFilter = 'all',
}: {
  initialFilter?: OrderFilter;
}) {
  const { orders, priceMatrices, navigate, setDrawerOpen, isLoading } =
    useLuster();
  const [filter, setFilter] = useState<OrderFilter>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  const counts = {
    all: orders.length,
    pending_approval: orders.filter((o) => o.status === 'pending_approval')
      .length,
    changes_requested: orders.filter((o) => o.status === 'changes_requested')
      .length,
    approved: orders.filter((o) => o.status === 'approved').length,
    rejected: orders.filter((o) => o.status === 'rejected').length,
  };

  const filtered = orders.filter((order) => {
    if (filter !== 'all' && order.status !== filter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        order.id.includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.items.some((i) => i.productName.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const chips: Array<{ key: OrderFilter; label: string; count: number }> = [
    { key: 'all', label: 'الكل', count: counts.all },
    {
      key: 'pending_approval',
      label: 'بانتظار الموافقة',
      count: counts.pending_approval,
    },
    {
      key: 'changes_requested',
      label: 'طلب تعديل',
      count: counts.changes_requested,
    },
    { key: 'approved', label: 'معتمد', count: counts.approved },
    { key: 'rejected', label: 'مرفوض', count: counts.rejected },
  ];

  return (
    <div className="pb-32 min-h-dvh bg-[#F7F6FC]">
      <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 pt-3 pb-2.5 border-b border-[var(--luster-border)]/70">
        <div className="flex items-center justify-between mb-3">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="القائمة"
            className="w-11 h-11 rounded-xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#1A1625]"
          >
            <Menu className="w-5 h-5" />
          </button>
          <h1 className="text-xl font-extrabold text-[#1A1625]">الطلبات</h1>
          <div className="w-11" />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2">
          {chips.map((c) => {
            const active = filter === c.key;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => setFilter(c.key)}
                className={`min-h-[40px] px-4 py-1.5 rounded-full text-sm font-bold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                  active
                    ? 'bg-[#6D28D9] text-white shadow-sm'
                    : 'bg-white text-[#4A4458] border border-[var(--luster-border)]'
                }`}
              >
                <span>{c.label}</span>
                <span className="tabular-nums opacity-90">{c.count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative mt-1.5">
          <Search className="w-4 h-4 text-[#8E88A1] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث برقم الطلب أو اسم العميل..."
            className="w-full h-[46px] bg-white rounded-full border border-[var(--luster-border)] ps-10 pe-9 text-base text-[#1A1625] placeholder:text-[#8E88A1] focus:outline-none focus:border-[#6D28D9]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح البحث"
              className="absolute end-3 top-1/2 -translate-y-1/2 text-[#8E88A1]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      <main className="px-4 pt-3 space-y-3">
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="لا توجد طلبات"
            description="لا توجد طلبات ضمن هذا التصنيف حالياً."
            actionLabel="عرض كل الطلبات"
            onAction={() => {
              setFilter('all');
              setSearchQuery('');
            }}
          />
        ) : (
          filtered.map((order) => {
            // Orders can arrive with lifecycle states this build does not badge
            // yet (shipped, delivered, cancelled); never crash the list over it.
            const status =
              STATUS_BADGE[order.status] ?? {
                label: order.status,
                className: 'bg-[#F1F0F6] text-[#524C63]',
                icon: Clock,
              };
            const StatusIcon = status.icon;
            const market = MARKET_META[order.market];
            const { total } = calculateOrderTotal(
              order.items,
              priceMatrices,
              order.market,
              order.pricingTier
            );

            return (
              <button
                key={order.id}
                type="button"
                onClick={() =>
                  navigate({ screen: 'order_detail', orderId: order.id })
                }
                className="w-full bg-white rounded-[18px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] text-start hover:border-[#DDD6FE] active:scale-[0.99] transition-all"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      dir="ltr"
                      className="text-base font-extrabold text-[#1A1625] tabular-nums shrink-0"
                    >
                      #{order.id}
                    </span>
                    <span className="text-sm font-semibold text-[#5B556B] truncate">
                      {order.customerName}
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold shrink-0 whitespace-nowrap ${status.className}`}
                  >
                    <StatusIcon className="w-3.5 h-3.5" />
                    {status.label}
                  </span>
                </div>

                <div className="flex items-center justify-between text-sm text-[#5B556B] py-1">
                  <span className="truncate">
                    {order.items[0]?.productName}
                    {order.items.length > 1
                      ? ` (+${order.items.length - 1})`
                      : ''}{' '}
                    · {market.label} ({PRICING_TIER_META[order.pricingTier].label})
                  </span>
                  <span className="text-base font-extrabold text-[#1A1625] tabular-nums shrink-0 ms-2">
                    {formatCurrency(total, order.market)}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-[var(--luster-border)] text-xs text-[#7C7591]">
                  <span>تأكيد العميل: {order.customerConfirmedAt}</span>
                  <ChevronLeft className="w-4 h-4 text-[#8E88A1]" />
                </div>
              </button>
            );
          })
        )}
      </main>
    </div>
  );
}
