import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  MoreVertical,
  Sparkles,
  UserCheck,
  Send,
  Plus,
  Package,
  ShoppingCart,
  BotOff,
  X,
  CheckCircle2,
  MessageSquarePlus,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLuster } from '../services/lusterStore';
import { OutcomeCard } from '../components/capture/OutcomeCard';
import {
  MARKET_META,
  PRICING_TIER_META,
  formatCurrency,
  resolveUnitPrice,
} from '../services/pricingService';
import { PricingTier } from '../types/luster';
import { ConfirmDialog, ErrorBanner } from '../components/ui/FeedbackStates';

const createOrderSchema = z.object({
  productId: z.string().min(1, 'يرجى اختيار المنتج'),
  size: z.string().min(1, 'يرجى اختيار الحجم'),
  quantity: z.coerce
    .number()
    .int('يجب أن تكون الكمية رقماً صحيحاً')
    .min(1, 'الحد الأدنى للكمية 1'),
  pricingTier: z.enum(['retail', 'wholesale', 'bulk_wholesale']),
});

type CreateOrderFormValues = z.infer<typeof createOrderSchema>;

export function ConversationDetailScreen({
  conversationId,
}: {
  conversationId: string;
}) {
  const {
    conversations,
    products,
    priceMatrices,
    goBack,
    navigate,
    takeOverConversation,
    releaseConversationToAI,
    sendHumanMessage,
    simulateCustomerReply,
    generateAiDraft,
    aiTypingConversationId,
    aiChatError,
    clearAiChatError,
    createOrderFromChat,
  } = useLuster();

  const conversation = conversations.find((c) => c.id === conversationId);

  const [draft, setDraft] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [takeOverConfirmOpen, setTakeOverConfirmOpen] = useState(false);
  const [releaseConfirmOpen, setReleaseConfirmOpen] = useState(false);
  const [productsPickerOpen, setProductsPickerOpen] = useState(false);
  const [createOrderOpen, setCreateOrderOpen] = useState(false);
  const [attachmentSheetOpen, setAttachmentSheetOpen] = useState(false);
  const [customerTestOpen, setCustomerTestOpen] = useState(false);
  const [customerTestText, setCustomerTestText] = useState('بكام مزيل الدهون 4 لتر و20 لتر؟');
  const [createdOrderBanner, setCreatedOrderBanner] = useState<string | null>(
    null
  );

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const defaultProduct = products[0];
  const {
    register,
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<CreateOrderFormValues>({
    resolver: zodResolver(createOrderSchema) as never,
    defaultValues: {
      productId: defaultProduct?.id ?? '',
      size: defaultProduct?.sizes[0] ?? '',
      quantity: 1,
      pricingTier: 'retail',
    },
  });

  const watchedProductId = watch('productId');
  const watchedSize = watch('size');
  const watchedQuantity = watch('quantity');
  const watchedTier = watch('pricingTier');

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === watchedProductId) ?? products[0],
    [products, watchedProductId]
  );

  if (!conversation) {
    return (
      <div className="p-6 text-center">
        <p className="text-sm font-bold text-[#1A1625] mb-3">
          المحادثة غير موجودة
        </p>
        <button
          type="button"
          onClick={goBack}
          className="px-4 py-2 rounded-xl bg-[#6D28D9] text-white text-sm font-bold"
        >
          العودة للمحادثات
        </button>
      </div>
    );
  }

  const marketMeta = MARKET_META[conversation.market];
  const isHumanActive = conversation.controlMode === 'human_active';
  const unitPrice = selectedProduct
    ? resolveUnitPrice(
        priceMatrices,
        selectedProduct.id,
        watchedSize,
        conversation.market,
        watchedTier
      )
    : null;
  const computedTotal =
    unitPrice !== null && watchedQuantity > 0
      ? unitPrice * Number(watchedQuantity)
      : null;

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    sendHumanMessage(conversation.id, draft);
    setDraft('');
    window.setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  const handleShareProductInChat = (productId: string) => {
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    const priceLines = product.sizes
      .map((s) => {
        const retail = resolveUnitPrice(
          priceMatrices,
          product.id,
          s,
          conversation.market,
          'retail'
        );
        return `• ${s}: ${formatCurrency(retail, conversation.market)}`;
      })
      .join('\n');

    sendHumanMessage(
      conversation.id,
      `إليك تفاصيل ${product.name} (${marketMeta.label} - سعر التجزئة):\n${priceLines}`,
      {
        type: 'product',
        title: product.name,
        subtitle: product.sizes.join(' · '),
        productId: product.id,
      }
    );
    setProductsPickerOpen(false);
    setAttachmentSheetOpen(false);
  };

  const onCreateOrderSubmit = (data: CreateOrderFormValues) => {
    const created = createOrderFromChat({
      conversationId: conversation.id,
      productId: data.productId,
      size: data.size,
      quantity: Number(data.quantity),
      pricingTier: data.pricingTier as PricingTier,
    });
    if (created) {
      sendHumanMessage(
        conversation.id,
        `تم تجهيز مسودة الطلب #${created.id} وإرسالها لاعتماد الإدارة النهائي.`
      );
      setCreateOrderOpen(false);
      setCreatedOrderBanner(created.id);
      reset();
    }
  };

  return (
    <div className="flex flex-col h-dvh bg-white">
      {/* Top Chat Header */}
      <header className="shrink-0 px-3 py-2.5 bg-white border-b border-[var(--luster-border)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={goBack}
            aria-label="رجوع"
            className="w-10 h-10 rounded-full hover:bg-[#F5F3FF] flex items-center justify-center text-[#1A1625] shrink-0"
          >
            <ArrowRight className="w-5 h-5" />
          </button>

          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center font-extrabold text-sm shrink-0 ${conversation.avatarColorClass}`}
          >
            {conversation.avatarInitial}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-base font-extrabold text-[#1A1625] truncate">
                {conversation.customerName}
              </h1>
              <span
                className={`px-2 py-0.5 rounded text-xs font-bold shrink-0 ${
                  conversation.market === 'EG'
                    ? 'bg-[#DCFCE7] text-[#15803D]'
                    : 'bg-[#FEF3C7] text-[#B45309]'
                }`}
              >
                {marketMeta.label}
              </span>
            </div>
            <p className="text-xs font-medium text-[#6B6580] flex items-center gap-1.5 mt-0.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  conversation.isOnline ? 'bg-[#16A34A]' : 'bg-[#CBD5E1]'
                }`}
              />
              <span>{conversation.isOnline ? 'نشط الآن' : 'غير متصل'}</span>
              <span>·</span>
              <span dir="ltr" className="tabular-nums">
                {conversation.customerPhone}
              </span>
            </p>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="خيارات المحادثة"
            className="w-10 h-10 rounded-full hover:bg-[#F5F3FF] flex items-center justify-center text-[#5B556B]"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {menuOpen && (
            <div className="absolute end-0 top-11 w-64 bg-white rounded-2xl shadow-xl border border-[var(--luster-border)] p-2 z-40">
              {isHumanActive ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setReleaseConfirmOpen(true);
                  }}
                  className="w-full text-start px-3 py-2.5 rounded-xl text-sm font-bold text-[#6D28D9] hover:bg-[#F5F3FF] flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  إعادة التحكم للمساعد الذكي
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setTakeOverConfirmOpen(true);
                  }}
                  className="w-full text-start px-3 py-2.5 rounded-xl text-sm font-bold text-[#1D4ED8] hover:bg-[#EFF6FF] flex items-center gap-2"
                >
                  <UserCheck className="w-4 h-4 shrink-0" />
                  استلام المحادثة الآن
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setCustomerTestOpen(true);
                }}
                className="w-full text-start px-3 py-2.5 rounded-xl text-sm font-medium text-[#5B556B] hover:bg-[#F9F8FD] flex items-center gap-2"
              >
                <MessageSquarePlus className="w-4 h-4 shrink-0" />
                اختبار رسالة عميل (رد AI الحقيقي)
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Control Status Banner (AI vs Human Takeover) */}
      {!isHumanActive ? (
        <div className="shrink-0 bg-[#EFE9FE] px-4 py-3 border-b border-[#DDD6FE]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#6D28D9] shrink-0" />
              <p className="text-sm font-bold text-[#4C1D95] truncate">
                {conversation.controlMode === 'needs_human'
                  ? 'تحتاج تدخل بشري · المساعد بانتظارك'
                  : 'المساعد الذكي يتولى الرد حالياً'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTakeOverConfirmOpen(true)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-full bg-white border border-[#6D28D9] text-[#5B21B6] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs hover:bg-[#F5F3FF] active:scale-[0.98] transition-all shrink-0 whitespace-nowrap"
            >
              <UserCheck className="w-4 h-4" />
              <span>استلام المحادثة</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="shrink-0 bg-[#DBEAFE] px-4 py-3 border-b border-[#BFDBFE]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <BotOff className="w-4 h-4 text-[#1E40AF] shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-[#1E3A8A] truncate">
                  أنت تتحكم بالمحادثة ({conversation.assignedEmployee ?? 'مي'})
                </p>
                <p className="text-xs text-[#1D4ED8]">
                  تم إيقاف المساعد الذكي تلقائياً لهذه المحادثة
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReleaseConfirmOpen(true)}
              className="min-h-[38px] px-3.5 py-1 rounded-full bg-white/90 text-[#1E40AF] text-xs font-bold border border-[#93C5FD] shrink-0 whitespace-nowrap"
            >
              تفعيل AI
            </button>
          </div>
        </div>
      )}

      {/* Newly Created Order Confirmation Notice */}
      {createdOrderBanner && (
        <div className="shrink-0 bg-[#DCFCE7] px-4 py-2.5 border-b border-[#BBF7D0] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#166534]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>تم إنشاء الطلب #{createdOrderBanner} (بانتظار موافقتك)</span>
          </div>
          <button
            type="button"
            onClick={() =>
              navigate({ screen: 'order_detail', orderId: createdOrderBanner })
            }
            className="text-sm font-extrabold text-[#15803D] underline shrink-0"
          >
            عرض الطلب
          </button>
        </div>
      )}

      {/* AI Error Notice */}
      {aiChatError && (
        <div className="px-3 pt-2 bg-[#FAF9FE]">
          <ErrorBanner message={aiChatError} onDismiss={clearAiChatError} />
        </div>
      )}

      {/* Outcome capture — one tap to say how this conversation ended */}
      <div className="px-3 pt-2 bg-[#FAF9FE]">
        <OutcomeCard conversationId={conversation.id} />
      </div>

      {/* Messages Thread */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-[#FAF9FE]">
        {conversation.messages.map((msg) => {
          const isCustomer = msg.sender === 'customer';
          const isAI = msg.sender === 'ai';
          const isHuman = msg.sender === 'human';

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${
                isCustomer ? 'items-end' : 'items-start'
              }`}
            >
              {/* Sender label for clear distinction between Customer, AI, Human */}
              <div className="flex items-center gap-1.5 px-1 mb-1 text-xs font-bold">
                {isAI && (
                  <span className="text-[#6D28D9] inline-flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    LUSTER AI
                  </span>
                )}
                {isHuman && (
                  <span className="text-[#1D4ED8] inline-flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5" />
                    {msg.senderName}
                  </span>
                )}
                {isCustomer && (
                  <span className="text-[#6B6580]">{msg.senderName}</span>
                )}
              </div>

              <div
                className={`max-w-[85%] rounded-[18px] px-4 py-3 shadow-xs ${
                  isCustomer
                    ? 'bg-[#EFEFF4] text-[#1A1625] rounded-ee-sm'
                    : isAI
                    ? 'bg-[#EDE9FE] text-[#1E1633] border border-[#DDD6FE] rounded-es-sm'
                    : 'bg-[#6D28D9] text-white rounded-es-sm'
                }`}
              >
                {msg.attachment && (
                  <div
                    className={`mb-2 p-2.5 rounded-xl border text-sm ${
                      isHuman
                        ? 'bg-white/15 border-white/25 text-white'
                        : 'bg-white border-[#DDD6FE] text-[#1A1625]'
                    }`}
                  >
                    <p className="font-bold">{msg.attachment.title}</p>
                    {msg.attachment.subtitle && (
                      <p className="text-xs opacity-85 mt-0.5">
                        {msg.attachment.subtitle}
                      </p>
                    )}
                  </div>
                )}

                <p className="text-[15px] leading-relaxed whitespace-pre-line">
                  {msg.text}
                </p>

                <div
                  className={`text-xs mt-1.5 tabular-nums text-end ${
                    isHuman ? 'text-white/80' : 'text-[#7C7591]'
                  }`}
                >
                  {msg.timestamp}
                </div>
              </div>
            </div>
          );
        })}
        {aiTypingConversationId === conversation.id && (
          <div className="flex justify-start">
            <div className="bg-[#EDE9FE] border border-[#DDD6FE] text-[#5B21B6] rounded-[18px] rounded-es-sm px-4 py-2.5 text-sm font-bold inline-flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 animate-pulse" />
              <span>مساعد LUSTER الذكي يكتب الرد...</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Quick Actions & Composer */}
      <div className="shrink-0 bg-white border-t border-[var(--luster-border)] px-3 pt-2.5 pb-[calc(14px+env(safe-area-inset-bottom,0px))] space-y-2.5">
        {/* Quick Actions Chips matching Reference Screen 3 */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setProductsPickerOpen(true)}
            className="min-h-[40px] px-4 py-1.5 rounded-full bg-white border border-[var(--luster-border-strong)] text-[#1A1625] text-sm font-bold inline-flex items-center gap-1.5 hover:bg-[#F5F3FF] active:scale-[0.98] transition-all shrink-0 whitespace-nowrap"
          >
            <Package className="w-4 h-4 text-[#5B556B]" />
            <span>عرض المنتجات</span>
          </button>

          <button
            type="button"
            onClick={() => setCreateOrderOpen(true)}
            className="min-h-[40px] px-4 py-1.5 rounded-full bg-white border border-[var(--luster-border-strong)] text-[#1A1625] text-sm font-bold inline-flex items-center gap-1.5 hover:bg-[#F5F3FF] active:scale-[0.98] transition-all shrink-0 whitespace-nowrap"
          >
            <ShoppingCart className="w-4 h-4 text-[#5B556B]" />
            <span>إنشاء طلب</span>
          </button>

          <button
            type="button"
            disabled={aiTypingConversationId === conversation.id}
            onClick={async () => {
              const suggested = await generateAiDraft(conversation.id);
              if (suggested) setDraft(suggested);
            }}
            className="min-h-[40px] px-4 py-1.5 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] text-sm font-bold inline-flex items-center gap-1.5 hover:bg-[#EDE9FE] active:scale-[0.98] transition-all shrink-0 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            <span>اقتراح رد بالذكاء</span>
          </button>
        </div>

        {/* Message Input Bar */}
        <form onSubmit={handleSend} className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAttachmentSheetOpen(true)}
            aria-label="إرفاق"
            className="w-12 h-12 rounded-full bg-[#F5F3FF] text-[#5B556B] hover:text-[#6D28D9] flex items-center justify-center shrink-0 transition-colors"
          >
            <Plus className="w-5 h-5" />
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="اكتب رسالة..."
            className="flex-1 h-12 bg-[#F5F3FF] rounded-full px-4 text-base text-[#1A1625] placeholder:text-[#8E88A1] focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/25"
          />

          <button
            type="submit"
            aria-label="إرسال"
            disabled={!draft.trim()}
            className="w-12 h-12 rounded-full bg-[#6D28D9] disabled:bg-[#DDD6FE] text-white flex items-center justify-center shrink-0 hover:bg-[#5B21B6] active:scale-95 transition-all"
          >
            <Send className="w-5 h-5 -scale-x-100" />
          </button>
        </form>
      </div>

      {/* Confirm Take Over Dialog */}
      <ConfirmDialog
        open={takeOverConfirmOpen}
        title="استلام المحادثة"
        description="عند استلام المحادثة، سيتوقف المساعد الذكي فوراً عن إرسال أي ردود آلية لهذا العميل وسيتحول التحكم الكامل لك."
        confirmLabel="نعم، استلام المحادثة"
        onConfirm={() => {
          takeOverConversation(conversation.id);
          setTakeOverConfirmOpen(false);
        }}
        onCancel={() => setTakeOverConfirmOpen(false)}
      />

      {/* Confirm Release back to AI Dialog */}
      <ConfirmDialog
        open={releaseConfirmOpen}
        title="إعادة تفعيل المساعد الذكي"
        description="سيعود المساعد الذكي للرد التلقائي على رسائل هذا العميل بناءً على قاعدة المعرفة."
        confirmLabel="تفعيل المساعد الذكي"
        onConfirm={() => {
          releaseConversationToAI(conversation.id);
          setReleaseConfirmOpen(false);
        }}
        onCancel={() => setReleaseConfirmOpen(false)}
      />

      {/* Quick Products Picker Sheet */}
      {(productsPickerOpen || attachmentSheetOpen) && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-[430px] bg-white rounded-t-[26px] p-5 max-h-[75dvh] flex flex-col shadow-2xl">
            <div className="w-10 h-1 bg-[#E5E1F2] rounded-full mx-auto mb-3" />
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-extrabold text-[#1A1625]">
                إرسال منتج في المحادثة ({marketMeta.label})
              </h2>
              <button
                type="button"
                onClick={() => {
                  setProductsPickerOpen(false);
                  setAttachmentSheetOpen(false);
                }}
                aria-label="إغلاق"
                className="w-9 h-9 rounded-full bg-[#F5F3FF] flex items-center justify-center text-[#5B556B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2.5 pb-3">
              {products.map((prod) => (
                <div
                  key={prod.id}
                  className="p-3.5 rounded-[16px] border border-[var(--luster-border)] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={prod.image}
                      alt={prod.name}
                      className="w-14 h-14 rounded-xl object-contain bg-[#FAF9FE] p-1 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-base font-bold text-[#1A1625] truncate">
                        {prod.name}
                      </p>
                      <p className="text-sm text-[#6B6580]">
                        {prod.sizes.join(' · ')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleShareProductInChat(prod.id)}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#6D28D9] text-white text-sm font-bold shrink-0 whitespace-nowrap"
                  >
                    إرسال السعر
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => {
                  setProductsPickerOpen(false);
                  setAttachmentSheetOpen(false);
                  navigate({ screen: 'products' });
                }}
                className="w-full min-h-[46px] rounded-xl bg-[#F5F3FF] text-[#6D28D9] text-base font-bold"
              >
                فتح كتالوج المنتجات الكامل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Create Order Modal (React Hook Form + Zod) */}
      {createOrderOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-[430px] bg-white rounded-t-[26px] p-5 max-h-[88dvh] overflow-y-auto shadow-2xl">
            <div className="w-10 h-1 bg-[#E5E1F2] rounded-full mx-auto mb-3" />
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-xl font-extrabold text-[#1A1625]">
                  إنشاء طلب جديد
                </h2>
                <p className="text-sm text-[#6B6580]">
                  للعميل: {conversation.customerName} · {marketMeta.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOrderOpen(false)}
                aria-label="إغلاق"
                className="w-10 h-10 rounded-full bg-[#F5F3FF] flex items-center justify-center text-[#5B556B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit(onCreateOrderSubmit)}
              className="space-y-4"
            >
              <div>
                <label className="block text-sm font-bold text-[#1A1625] mb-1.5">
                  المنتج
                </label>
                <select
                  {...register('productId')}
                  onChange={(e) => {
                    const nextProd = products.find(
                      (p) => p.id === e.target.value
                    );
                    setValue('productId', e.target.value);
                    if (nextProd && nextProd.sizes[0]) {
                      setValue('size', nextProd.sizes[0]);
                    }
                  }}
                  className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {errors.productId && (
                  <p className="text-sm text-[#DC2626] mt-1">
                    {errors.productId.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-bold text-[#1A1625] mb-1.5">
                    الحجم
                  </label>
                  <select
                    {...register('size')}
                    className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base bg-white"
                  >
                    {(selectedProduct?.sizes ?? []).map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-bold text-[#1A1625] mb-1.5">
                    الكمية
                  </label>
                  <input
                    type="number"
                    min={1}
                    {...register('quantity')}
                    className="w-full h-12 rounded-xl border border-[var(--luster-border-strong)] px-3 text-base tabular-nums bg-white"
                  />
                  {errors.quantity && (
                    <p className="text-sm text-[#DC2626] mt-1">
                      {errors.quantity.message}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-[#1A1625] mb-1.5">
                  فئة التسعير ({marketMeta.label})
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['retail', 'wholesale', 'bulk_wholesale'] as const).map(
                    (tierKey) => (
                      <button
                        key={tierKey}
                        type="button"
                        onClick={() => setValue('pricingTier', tierKey)}
                        className={`min-h-[44px] px-2 py-1.5 rounded-xl text-sm font-bold border transition-colors ${
                          watchedTier === tierKey
                            ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                            : 'bg-white text-[#5B556B] border-[var(--luster-border)]'
                        }`}
                      >
                        {PRICING_TIER_META[tierKey].label}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#F5F3FF] border border-[#DDD6FE] space-y-1.5">
                <div className="flex items-center justify-between text-sm text-[#5B556B]">
                  <span>سعر الوحدة المحسوب</span>
                  <span className="font-bold text-[#1A1625] tabular-nums">
                    {formatCurrency(unitPrice, conversation.market)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-base font-extrabold text-[#1A1625]">
                  <span>الإجمالي التقديري</span>
                  <span className="text-[#6D28D9] tabular-nums">
                    {formatCurrency(computedTotal, conversation.market)}
                  </span>
                </div>
                <p className="text-xs text-[#6B6580] pt-1">
                  ملاحظة: يظل الطلب معلقاً حتى يتم اعتماده من الإدارة.
                </p>
              </div>

              <button
                type="submit"
                className="w-full min-h-[50px] rounded-[14px] bg-[#6D28D9] text-white text-base font-bold hover:bg-[#5B21B6] active:scale-[0.98] transition-all"
              >
                حفظ وإرسال للاعتماد
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Test Customer Message Modal (Triggers real AI if human hasn't taken over) */}
      {customerTestOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-[390px] bg-white rounded-[24px] p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#1A1625]">
                اختبار رسالة واردة من العميل
              </h3>
              <button
                type="button"
                onClick={() => setCustomerTestOpen(false)}
                aria-label="إغلاق"
                className="w-10 h-10 rounded-full bg-[#F5F3FF] flex items-center justify-center text-[#5B556B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-[#6B6580] leading-relaxed">
              {isHumanActive
                ? 'الموظف مستلم للمحادثة حالياً — لن يرسل المساعد الذكي أي رد تلقائي.'
                : 'المساعد الذكي نشط — سيرد تلقائياً بأسعار السوق وقاعدة المعرفة.'}
            </p>
            <textarea
              rows={3}
              value={customerTestText}
              onChange={(e) => setCustomerTestText(e.target.value)}
              placeholder="اكتب رسالة العميل..."
              className="w-full rounded-2xl border border-[var(--luster-border-strong)] p-3.5 text-base"
            />
            <button
              type="button"
              onClick={() => {
                const msg = customerTestText.trim();
                if (!msg) return;
                setCustomerTestOpen(false);
                simulateCustomerReply(conversation.id, msg);
              }}
              className="w-full min-h-[48px] rounded-[14px] bg-[#6D28D9] text-white text-base font-bold"
            >
              إرسال كرسالة عميل
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
