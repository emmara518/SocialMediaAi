import React, { useState } from 'react';
import {
  ArrowRight,
  Clock,
  User,
  Phone,
  Package,
  CheckCircle2,
  Edit3,
  XCircle,
  MessageCircle,
  ChevronLeft,
  X,
  ShieldAlert,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLuster } from '../services/lusterStore';
import { FulfilmentCard } from '../components/capture/FulfilmentCard';
import {
  MARKET_META,
  PRICING_TIER_META,
  calculateOrderTotal,
  formatCurrency,
  resolveUnitPrice,
} from '../services/pricingService';
import { ConfirmDialog } from '../components/ui/FeedbackStates';

const noteSchema = z.object({
  note: z
    .string()
    .trim()
    .min(5, 'يرجى كتابة سبب أو تفاصيل واضحة لا تقل عن 5 أحرف'),
});

type NoteFormValues = z.infer<typeof noteSchema>;

export function OrderDetailScreen({ orderId }: { orderId: string }) {
  const {
    orders,
    priceMatrices,
    goBack,
    navigate,
    approveOrder,
    requestOrderChanges,
    rejectOrder,
  } = useLuster();

  const order = orders.find((o) => o.id === orderId);

  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'changes' | 'reject' | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<NoteFormValues>({
    resolver: zodResolver(noteSchema),
    defaultValues: { note: '' },
  });

  if (!order) {
    return (
      <div className="p-6 text-center">
        <p className="text-sm font-bold text-[#1A1625] mb-3">
          لم يتم العثور على الطلب
        </p>
        <button
          type="button"
          onClick={goBack}
          className="px-4 py-2 rounded-xl bg-[#6D28D9] text-white text-sm font-bold"
        >
          العودة للطلبات
        </button>
      </div>
    );
  }

  const market = MARKET_META[order.market];
  const tierMeta = PRICING_TIER_META[order.pricingTier];
  const { total } = calculateOrderTotal(
    order.items,
    priceMatrices,
    order.market,
    order.pricingTier
  );

  const isActionable =
    order.status === 'pending_approval' || order.status === 'changes_requested';

  const onNoteSubmit = (values: NoteFormValues) => {
    if (modalMode === 'changes') {
      requestOrderChanges(order.id, values.note);
    } else if (modalMode === 'reject') {
      rejectOrder(order.id, values.note);
    }
    setModalMode(null);
    reset();
  };

  return (
    <div className="min-h-dvh bg-[#F7F6FC] flex flex-col">
      {/* Top App Bar */}
      <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-[var(--luster-border)]/70">
        <button
          type="button"
          onClick={goBack}
          aria-label="رجوع"
          className="w-11 h-11 rounded-full bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#1A1625]"
        >
          <ArrowRight className="w-5 h-5" />
        </button>

        <h1 className="text-xl font-extrabold text-[#1A1625]">
          تفاصيل الطلب
        </h1>

        {order.conversationId ? (
          <button
            type="button"
            onClick={() =>
              navigate({
                screen: 'conversation_detail',
                conversationId: order.conversationId!,
              })
            }
            aria-label="فتح محادثة العميل"
            className="w-11 h-11 rounded-full bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#6D28D9]"
          >
            <MessageCircle className="w-5 h-5" />
          </button>
        ) : (
          <div className="w-11" />
        )}
      </header>

      <main className="flex-1 px-4 pt-3 pb-40 space-y-4">
        {/* Approval Status Banner (Matching Reference Screen 4) */}
        {order.status === 'pending_approval' && (
          <div className="rounded-full bg-[#FEF3C7] border border-[#FDE68A] px-4 py-3 flex items-center justify-center gap-2 text-[#B45309]">
            <Clock className="w-4 h-4 shrink-0" />
            <span className="text-base font-extrabold">
              بانتظار موافقتك مي
            </span>
          </div>
        )}

        {order.status === 'approved' && (
          <div className="rounded-full bg-[#DCFCE7] border border-[#BBF7D0] px-4 py-3 flex items-center justify-center gap-2 text-[#15803D]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="text-base font-extrabold">
              تم اعتماد الطلب نهائياً ({order.ownerDecisionAt})
            </span>
          </div>
        )}

        {order.status === 'changes_requested' && (
          <div className="rounded-[16px] bg-[#EDE9FE] border border-[#DDD6FE] px-4 py-3 text-[#5B21B6] space-y-1">
            <div className="flex items-center gap-2 text-base font-extrabold">
              <Edit3 className="w-4 h-4 shrink-0" />
              <span>تم طلب تعديل على الطلب</span>
            </div>
            {order.changeRequestNote && (
              <p className="text-sm leading-relaxed">{order.changeRequestNote}</p>
            )}
          </div>
        )}

        {order.status === 'rejected' && (
          <div className="rounded-[16px] bg-[#FEE2E2] border border-[#FECACA] px-4 py-3 text-[#B91C1C] space-y-1">
            <div className="flex items-center gap-2 text-base font-extrabold">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>تم رفض الطلب ({order.ownerDecisionAt})</span>
            </div>
            {order.rejectionReason && (
              <p className="text-sm leading-relaxed">{order.rejectionReason}</p>
            )}
          </div>
        )}

        {/* Order Number & Customer Confirmation Timestamp */}
        <section className="text-center space-y-1.5 pt-1">
          <h2
            dir="ltr"
            className="text-2xl font-extrabold text-[#1A1625] tabular-nums"
          >
            طلب {order.id}#
          </h2>
          <p className="text-sm font-medium text-[#6B6580]">
            تأكيد العميل: {order.customerConfirmedAt}
          </p>
          {isActionable && (
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-1.5 rounded-full mt-1">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>تأكيد العميل لا يغني عن اعتماد الإدارة للطلب</span>
            </div>
          )}
        </section>

        {/* Customer Info Card */}
        <section className="bg-white rounded-[20px] border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] overflow-hidden">
          <div className="px-4 py-3 bg-[#FAF9FE] border-b border-[var(--luster-border)] flex items-center gap-2">
            <User className="w-4 h-4 text-[#6D28D9]" />
            <h3 className="text-base font-extrabold text-[#1A1625]">
              بيانات العميل
            </h3>
          </div>
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#6B6580]">الاسم</span>
              <span className="text-base font-bold text-[#1A1625]">
                {order.customerName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#6B6580] flex items-center gap-1">
                <Phone className="w-4 h-4" />
                رقم الهاتف
              </span>
              <span
                dir="ltr"
                className="text-base font-bold text-[#1A1625] tabular-nums"
              >
                {order.customerPhone}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#6B6580]">
                السوق والعملة
              </span>
              <span className="text-base font-bold text-[#1A1625]">
                {market.flag} {market.label} ({market.currencySymbol} ·{' '}
                {tierMeta.label})
              </span>
            </div>
          </div>
        </section>

        {/* Order Line Items Card */}
        <section className="bg-white rounded-[20px] border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] overflow-hidden">
          <div className="px-4 py-3 bg-[#FAF9FE] border-b border-[var(--luster-border)] flex items-center gap-2">
            <Package className="w-4 h-4 text-[#6D28D9]" />
            <h3 className="text-base font-extrabold text-[#1A1625]">
              تفاصيل الطلب
            </h3>
          </div>

          <div className="divide-y divide-[var(--luster-border)]">
            {order.items.map((item, idx) => {
              const unitPrice = resolveUnitPrice(
                priceMatrices,
                item.productId,
                item.size,
                order.market,
                order.pricingTier
              );
              const lineTotal =
                unitPrice !== null ? unitPrice * item.quantity : null;

              return (
                <button
                  key={`${item.productId}-${idx}`}
                  type="button"
                  onClick={() =>
                    navigate({
                      screen: 'product_detail',
                      productId: item.productId,
                    })
                  }
                  className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-[#FAF9FE] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={item.productImage}
                      alt={item.productName}
                      className="w-16 h-16 rounded-2xl object-contain bg-[#FAF9FE] border border-[var(--luster-border)] p-1 shrink-0"
                    />
                    <div className="min-w-0 space-y-1">
                      <p className="text-base font-extrabold text-[#1A1625] truncate">
                        {item.productName}
                      </p>
                      <p className="text-sm text-[#6B6580]">
                        الحجم: {item.size} · الكمية:{' '}
                        <span className="font-bold text-[#1A1625] tabular-nums">
                          {item.quantity}
                        </span>
                      </p>
                      <p className="text-sm text-[#5B556B] tabular-nums">
                        سعر الوحدة:{' '}
                        <span className="font-bold">
                          {formatCurrency(unitPrice, order.market)}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-base font-extrabold text-[#6D28D9] tabular-nums">
                      {formatCurrency(lineTotal, order.market)}
                    </span>
                    <ChevronLeft className="w-4 h-4 text-[#8E88A1]" />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Total Row */}
          <div className="px-4 py-4 bg-[#FAF9FE] border-t border-[var(--luster-border)] flex items-center justify-between">
            <div>
              <p className="text-base font-extrabold text-[#1A1625]">الإجمالي</p>
              <p className="text-xs text-[#6B6580]">
                حسب السعر المعتمد ({tierMeta.label})
              </p>
            </div>
            <p className="text-xl font-extrabold text-[#6D28D9] tabular-nums">
              {formatCurrency(total, order.market)}
            </p>
          </div>
        </section>

        {/* Three Clear Owner Approval Actions */}
        {isActionable && (
          <section className="space-y-2.5 pt-2 pb-safe">
            <button
              type="button"
              onClick={() => setApproveConfirmOpen(true)}
              className="w-full min-h-[52px] rounded-[16px] bg-[#6D28D9] text-white text-base font-extrabold flex items-center justify-center gap-2 shadow-[var(--luster-shadow-hero)] hover:bg-[#5B21B6] active:scale-[0.98] transition-all"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>اعتماد الطلب</span>
            </button>

            <button
              type="button"
              onClick={() => {
                reset({ note: '' });
                setModalMode('changes');
              }}
              className="w-full min-h-[50px] rounded-[16px] bg-white border border-[#6D28D9] text-[#5B21B6] text-base font-extrabold flex items-center justify-center gap-2 hover:bg-[#F5F3FF] active:scale-[0.98] transition-all"
            >
              <Edit3 className="w-4 h-4" />
              <span>طلب تعديل</span>
            </button>

            <button
              type="button"
              onClick={() => {
                reset({ note: '' });
                setModalMode('reject');
              }}
              className="w-full min-h-[50px] rounded-[16px] bg-white border border-[#FCA5A5] text-[#DC2626] text-base font-extrabold flex items-center justify-center gap-2 hover:bg-[#FEF2F2] active:scale-[0.98] transition-all"
            >
              <XCircle className="w-4 h-4" />
              <span>رفض الطلب</span>
            </button>
          </section>
        )}

        <FulfilmentCard orderId={order.id} market={order.market} />
      </main>

      {/* Approve Confirmation Dialog */}
      <ConfirmDialog
        open={approveConfirmOpen}
        title="تأكيد اعتماد الطلب"
        description={`هل أنتِ متأكدة من اعتماد الطلب #${order.id} بقيمة ${formatCurrency(
          total,
          order.market
        )}؟ سيتم تحويل الطلب للتنفيذ والشحن.`}
        confirmLabel="نعم، اعتماد الطلب"
        onConfirm={() => {
          approveOrder(order.id);
          setApproveConfirmOpen(false);
        }}
        onCancel={() => setApproveConfirmOpen(false)}
      />

      {/* Request Changes / Reject Reason Modal with Zod Validation */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-[390px] bg-white rounded-[24px] p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xl font-extrabold text-[#1A1625]">
                {modalMode === 'changes'
                  ? 'طلب تعديل على الطلب'
                  : 'رفض الطلب'}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                aria-label="إغلاق"
                className="w-10 h-10 rounded-full bg-[#F5F3FF] flex items-center justify-center text-[#5B556B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit(onNoteSubmit)} className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-[#5B556B] mb-1.5">
                  {modalMode === 'changes'
                    ? 'تفاصيل التعديل المطلوب'
                    : 'سبب رفض الطلب'}
                </label>
                <textarea
                  rows={3}
                  {...register('note')}
                  placeholder={
                    modalMode === 'changes'
                      ? 'مثال: يرجى مراجعة الكمية أو تأكيد عنوان التسليم...'
                      : 'مثال: عدم توفر الكمية المطلوبة حالياً أو إلغاء من العميل...'
                  }
                  className="w-full rounded-2xl border border-[var(--luster-border-strong)] p-3.5 text-base focus:outline-none focus:border-[#6D28D9]"
                />
                {errors.note && (
                  <p className="text-sm text-[#DC2626] mt-1">
                    {errors.note.message}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="submit"
                  className={`flex-1 min-h-[48px] rounded-[14px] text-base font-bold text-white ${
                    modalMode === 'reject'
                      ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                      : 'bg-[#6D28D9] hover:bg-[#5B21B6]'
                  }`}
                >
                  {modalMode === 'changes' ? 'إرسال طلب التعديل' : 'تأكيد الرفض'}
                </button>
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="flex-1 min-h-[48px] rounded-[14px] bg-[#F5F3FF] text-[#5B556B] text-base font-bold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
