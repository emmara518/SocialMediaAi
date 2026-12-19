import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Menu,
  Sparkles,
  TrendingUp,
  Target,
  Megaphone,
  Send,
  Copy,
  Check,
  Wand2,
  ArrowUpRight,
  MessageSquare,
  Bookmark,
  BookmarkCheck,
  Trash2,
} from 'lucide-react';
import { useLuster } from '../services/lusterStore';
import { MarketCode } from '../types/luster';
import {
  StrategistBrief,
  StrategistMode,
  StrategistStoreSnapshot,
  requestStrategistBrief,
  sendStrategistChat,
} from '../services/aiStrategistService';
import { fetchStrategistChat, saveStrategistChatTurn } from '../services/aiStrategistService';
import {
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
} from '../components/ui/FeedbackStates';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  saved?: boolean;
}

const MODE_META: Record<
  StrategistMode,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    presets: string[];
    placeholder: string;
  }
> = {
  market_analysis: {
    label: 'تحليل السوق',
    icon: TrendingUp,
    presets: [
      'حلل فرص النمو بين سوق مصر والسعودية لمنتجات التنظيف',
      'قيّم أداء فئات المنظفات والمعطرات واقترح أولويات التوسع',
      'حلل أسباب طلب التدخل البشري وكيفية تحويلها لمبيعات',
    ],
    placeholder: 'اكتب سؤالاً لتحليل السوق أو المنافسة...',
  },
  strategy: {
    label: 'الاستراتيجيات',
    icon: Target,
    presets: [
      'ضع استراتيجية لرفع طلبات الجملة وجملة الجملة بنسبة 25%',
      'كيف نسرّع اعتماد الطلبات المعلقة ونزيد معدل الإغلاق؟',
      'اقترح باقات بيع مترابطة لزيادة متوسط قيمة الفاتورة',
    ],
    placeholder: 'اطلب خطة استراتيجية للمبيعات أو التسعير...',
  },
  marketing: {
    label: 'التسويق',
    icon: Megaphone,
    presets: [
      'اكتب حملة واتساب احترافية لعملاء الجملة والفنادق',
      'صمم فكرة إعلان سناب شات وإنستغرام لمزيل الدهون LUSTER',
      'اكتب رسالة متابعة لإقناع العملاء أصحاب الطلبات المعلقة',
    ],
    placeholder: 'اكتب هدف الحملة التسويقية أو المنصة المستهدفة...',
  },
};

export function AiStrategistScreen() {
  const {
    products,
    orders,
    conversations,
    setDrawerOpen,
    navigate,
    savedAiInsights,
    saveAiInsight,
    deleteSavedAiInsight,
  } = useLuster();

  const [mode, setMode] = useState<StrategistMode>('market_analysis');
  const [market, setMarket] = useState<MarketCode | 'ALL'>('ALL');
  const [viewTab, setViewTab] = useState<'brief' | 'chat' | 'saved'>('brief');

  const [promptInput, setPromptInput] = useState('');
  const [brief, setBrief] = useState<StrategistBrief | null>(null);
  const [briefSaved, setBriefSaved] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome-ai',
      role: 'assistant',
      text: 'مرحباً مي، أنا مستشارك الذكي في LUSTER. أستطيع تحليل بيانات المبيعات والطلبات في مصر والسعودية، واقتراح استراتيجيات نمو، وكتابة حملات تسويقية جاهزة. بماذا نبدأ اليوم؟',
    },
  ]);
  // Load the saved conversation for this account. The welcome line stays as a
  // fallback only while nothing is stored yet.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await fetchStrategistChat(market);
      if (cancelled || stored.length === 0) return;
      setChatTurns(
        stored.map((turn) => ({ id: turn.id, role: turn.role, text: turn.text }))
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [market]);

  const [chatInput, setChatInput] = useState('');
  const [isChatSending, setIsChatSending] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  const storeContext: StrategistStoreSnapshot = useMemo(
    () => ({
      productsCount: products.length,
      products: products.map((p) => ({
        name: p.name,
        category: p.category,
        availability: p.availability,
        sizes: p.sizes,
      })),
      ordersSummary: {
        total: orders.length,
        pendingApproval: orders.filter((o) => o.status === 'pending_approval')
          .length,
        approved: orders.filter((o) => o.status === 'approved').length,
        changesRequested: orders.filter((o) => o.status === 'changes_requested')
          .length,
        rejected: orders.filter((o) => o.status === 'rejected').length,
        egOrders: orders.filter((o) => o.market === 'EG').length,
        saOrders: orders.filter((o) => o.market === 'SA').length,
      },
      conversationsSummary: {
        total: conversations.length,
        unread: conversations.reduce((s, c) => s + c.unreadCount, 0),
        needsHuman: conversations.filter((c) => c.controlMode === 'needs_human')
          .length,
        humanActive: conversations.filter(
          (c) => c.controlMode === 'human_active'
        ).length,
      },
    }),
    [products, orders, conversations]
  );

  const runAnalysis = async (customPrompt?: string) => {
    const finalPrompt = (customPrompt ?? promptInput).trim();
    if (!finalPrompt) return;

    setViewTab('brief');
    setIsGenerating(true);
    setApiError(null);
    setBriefSaved(false);

    try {
      const result = await requestStrategistBrief({
        mode,
        market,
        prompt: finalPrompt,
        storeContext,
      });
      setBrief(result);
    } catch (err: unknown) {
      setApiError(
        err instanceof Error
          ? err.message
          : 'حدث خطأ غير متوقع أثناء التحليل.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveCurrentBrief = () => {
    if (!brief || briefSaved) return;
    saveAiInsight({
      kind: 'brief',
      mode,
      market,
      title: brief.headline,
      summary: brief.executiveSummary,
      cards: brief.cards,
      marketingCopy: brief.marketingCopy,
    });
    setBriefSaved(true);
  };

  const handleSaveChatTurn = (turn: ChatTurn) => {
    if (turn.saved) return;
    saveAiInsight({
      kind: 'chat_reply',
      mode: 'chat',
      market,
      title:
        turn.text.split('\n')[0]?.slice(0, 60) || 'توصية من حوار المستشار الذكي',
      summary: turn.text,
    });
    setChatTurns((prev) =>
      prev.map((t) => (t.id === turn.id ? { ...t, saved: true } : t))
    );
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || isChatSending) return;

    const userTurn: ChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const nextHistory = [...chatTurns, userTurn];
    setChatTurns(nextHistory);
    void saveStrategistChatTurn({ role: 'user', text: trimmed, market });
    setChatInput('');
    setIsChatSending(true);
    setApiError(null);

    try {
      const reply = await sendStrategistChat({
        market,
        prompt: trimmed,
        storeContext,
        history: nextHistory.map((t) => ({ role: t.role, text: t.text })),
      });
      setChatTurns((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', text: reply },
      ]);
      void saveStrategistChatTurn({ role: 'assistant', text: reply, market });
      window.setTimeout(() => {
        chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } catch (err: unknown) {
      setApiError(
        err instanceof Error ? err.message : 'تعذر إرسال الرسالة للمستشار.'
      );
    } finally {
      setIsChatSending(false);
    }
  };

  const currentModeMeta = MODE_META[mode];

  return (
    <div className="pb-28 min-h-dvh bg-[#F7F6FC]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 pt-3 pb-3 border-b border-[var(--luster-border)]/80 space-y-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="القائمة"
            className="w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] flex items-center justify-center text-[#1A1625]"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-1.5">
            <Sparkles className="w-5 h-5 text-[#6D28D9]" />
            <h1 className="text-lg font-extrabold text-[#1A1625]">
              المستشار الذكي
            </h1>
          </div>

          <button
            type="button"
            onClick={() =>
              setViewTab((v) => (v === 'saved' ? 'brief' : 'saved'))
            }
            className={`min-h-[42px] px-3 rounded-2xl border text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
              viewTab === 'saved'
                ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                : 'bg-white text-[#5B21B6] border-[var(--luster-border)]'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            <span className="tabular-nums">{savedAiInsights.length}</span>
          </button>
        </div>

        {/* Market Scope Filter */}
        <div className="grid grid-cols-3 gap-1.5 p-1 bg-white rounded-2xl border border-[var(--luster-border)]">
          {(
            [
              { key: 'ALL', label: 'كل الأسواق' },
              { key: 'EG', label: '🇪🇬 مصر' },
              { key: 'SA', label: '🇸🇦 السعودية' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setMarket(item.key)}
              className={`min-h-[38px] rounded-xl text-xs font-bold transition-all ${
                market === item.key
                  ? 'bg-[#6D28D9] text-white shadow-xs'
                  : 'text-[#524C63] hover:bg-[#FAF9FE]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* 3 Pillar Mode Tabs */}
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(MODE_META) as StrategistMode[]).map((key) => {
            const meta = MODE_META[key];
            const Icon = meta.icon;
            const active = mode === key && viewTab === 'brief';
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setMode(key);
                  setViewTab('brief');
                }}
                className={`min-h-[44px] px-2 rounded-2xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all ${
                  active
                    ? 'bg-[#EDE9FE] text-[#5B21B6] border-[#C4B5FD]'
                    : 'bg-white text-[#524C63] border-[var(--luster-border)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{meta.label}</span>
              </button>
            );
          })}
        </div>

        {/* View Toggle: Brief vs Chat vs Saved */}
        <div className="grid grid-cols-3 gap-1.5 bg-[#EFEBF9] p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => setViewTab('brief')}
            className={`min-h-[36px] rounded-xl text-xs font-bold transition-all ${
              viewTab === 'brief'
                ? 'bg-white text-[#6D28D9] shadow-xs'
                : 'text-[#524C63]'
            }`}
          >
            التحليل والخطط
          </button>
          <button
            type="button"
            onClick={() => setViewTab('chat')}
            className={`min-h-[36px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 transition-all ${
              viewTab === 'chat'
                ? 'bg-white text-[#6D28D9] shadow-xs'
                : 'text-[#524C63]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>حوار مباشر</span>
          </button>
          <button
            type="button"
            onClick={() => setViewTab('saved')}
            className={`min-h-[36px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 transition-all ${
              viewTab === 'saved'
                ? 'bg-white text-[#6D28D9] shadow-xs'
                : 'text-[#524C63]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>المحفوظات ({savedAiInsights.length})</span>
          </button>
        </div>
      </header>

      <main className="px-4 pt-3 space-y-4">
        {apiError && (
          <ErrorBanner
            message={apiError}
            onDismiss={() => setApiError(null)}
            onRetry={() => {
              if (viewTab === 'brief' && promptInput.trim()) {
                runAnalysis();
              }
            }}
          />
        )}

        {viewTab === 'brief' && (
          <>
            {/* Custom Request + One-Tap Presets */}
            <section className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-3.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAnalysis();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder={currentModeMeta.placeholder}
                  className="flex-1 h-12 rounded-xl bg-[#FAF9FE] border border-[var(--luster-border-strong)] px-3.5 text-sm text-[#1A1625] placeholder:text-[#7C7591] focus:outline-none focus:border-[#6D28D9]"
                />
                <button
                  type="submit"
                  disabled={isGenerating || !promptInput.trim()}
                  aria-label="تحليل"
                  className="min-h-[48px] px-4 rounded-xl bg-[#6D28D9] disabled:bg-[#DDD6FE] text-white text-sm font-extrabold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Wand2 className="w-4 h-4" />
                  <span>تحليل</span>
                </button>
              </form>

              <div className="space-y-2">
                <p className="text-xs font-bold text-[#7C7591]">
                  أوامر سريعة مقترحة:
                </p>
                <div className="flex flex-col gap-2">
                  {currentModeMeta.presets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => {
                        setPromptInput(preset);
                        runAnalysis(preset);
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#FAF9FE] hover:bg-[#F3EFFE] border border-[var(--luster-border)] text-start text-sm font-bold text-[#2D2640] flex items-center justify-between gap-2 transition-colors"
                    >
                      <span>{preset}</span>
                      <ArrowUpRight className="w-4 h-4 text-[#6D28D9] shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Generated Analysis Output */}
            {isGenerating ? (
              <LoadingSkeleton rows={3} />
            ) : brief ? (
              <section className="space-y-3.5">
                {/* Executive Summary Card + Save Action */}
                <div className="rounded-[22px] bg-gradient-to-l from-[#5B21B6] via-[#6D28D9] to-[#8B5CF6] p-5 text-white shadow-[var(--luster-shadow-hero)] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white/90">
                      <Sparkles className="w-4 h-4 text-[#FCD34D]" />
                      <span>{currentModeMeta.label}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveCurrentBrief}
                      disabled={briefSaved}
                      className={`min-h-[36px] px-3 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 transition-all ${
                        briefSaved
                          ? 'bg-[#DCFCE7] text-[#15803D]'
                          : 'bg-white/20 hover:bg-white/30 text-white border border-white/25'
                      }`}
                    >
                      {briefSaved ? (
                        <>
                          <BookmarkCheck className="w-4 h-4" />
                          <span>تم الحفظ</span>
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-4 h-4" />
                          <span>حفظ التقرير</span>
                        </>
                      )}
                    </button>
                  </div>

                  <h2 className="text-lg font-extrabold leading-snug">
                    {brief.headline}
                  </h2>
                  <p className="text-sm text-white/95 leading-relaxed">
                    {brief.executiveSummary}
                  </p>
                </div>

                {/* Actionable Strategy / Insight Cards */}
                <div className="space-y-3">
                  {brief.cards.map((card, idx) => (
                    <div
                      key={`${card.title}-${idx}`}
                      className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-extrabold text-[#1A1625]">
                          {card.title}
                        </h3>
                        <span className="px-2.5 py-1 rounded-lg bg-[#EDE9FE] text-[#6D28D9] text-xs font-bold shrink-0">
                          {card.tag}
                        </span>
                      </div>

                      <p className="text-sm text-[#524C63] leading-relaxed">
                        {card.insight}
                      </p>

                      <div className="p-3 rounded-xl bg-[#FAF9FE] border border-[var(--luster-border)] space-y-1.5 text-sm">
                        <p className="font-bold text-[#1A1625]">
                          الخطوة التنفيذية: {card.actionStep}
                        </p>
                        <p className="text-[#15803D] font-bold">
                          الأثر المتوقع: {card.expectedImpact}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Ready-to-Use Marketing Copy Card */}
                {brief.marketingCopy && (
                  <div className="bg-white rounded-[20px] p-4 border border-[#DDD6FE] shadow-[var(--luster-shadow-card)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-extrabold text-[#1A1625] flex items-center gap-1.5">
                        <Megaphone className="w-4 h-4 text-[#6D28D9]" />
                        <span>نص تسويقي جاهز للنشر</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyText('current-copy', brief.marketingCopy)
                        }
                        className="min-h-[38px] px-3 rounded-xl bg-[#F5F3FF] text-[#6D28D9] text-xs font-bold inline-flex items-center gap-1"
                      >
                        {copiedKey === 'current-copy' ? (
                          <>
                            <Check className="w-4 h-4" />
                            <span>تم النسخ</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" />
                            <span>نسخ النص</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-sm text-[#2D2640] leading-relaxed whitespace-pre-line bg-[#FAF9FE] p-3.5 rounded-xl border border-[var(--luster-border)]">
                      {brief.marketingCopy}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        navigate({
                          screen: 'social_hub',
                          initialTab: 'publish',
                          prefillPostText: brief.marketingCopy,
                        })
                      }
                      className="w-full min-h-[44px] rounded-xl bg-[#6D28D9] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 hover:bg-[#5B21B6]"
                    >
                      <Megaphone className="w-4 h-4" />
                      <span>نشر في الصفحة والجروبات الآن</span>
                    </button>
                  </div>
                )}
              </section>
            ) : (
              <div className="bg-white rounded-[20px] p-6 border border-[var(--luster-border)] text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h2 className="text-base font-extrabold text-[#1A1625]">
                  تحليل ذكي مخصص لبيانات LUSTER
                </h2>
                <p className="text-sm text-[#524C63] leading-relaxed">
                  اختر أحد الأوامر السريعة أعلاه أو اكتب سؤالك لتحصل على تحليل
                  سوقي وخطة تنفيذية ونص تسويقي يمكنك حفظه والرجوع إليه لاحقاً.
                </p>
              </div>
            )}
          </>
        )}

        {viewTab === 'chat' && (
          <section className="flex flex-col h-[calc(100dvh-315px)] min-h-[380px] bg-white rounded-[22px] border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] overflow-hidden">
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5 bg-[#FAF9FE]">
              {chatTurns.map((turn) => (
                <div
                  key={turn.id}
                  className={`flex flex-col ${
                    turn.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-[18px] px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                      turn.role === 'user'
                        ? 'bg-[#6D28D9] text-white rounded-ee-sm'
                        : 'bg-white text-[#1A1625] border border-[var(--luster-border)] rounded-es-sm'
                    }`}
                  >
                    {turn.text}
                  </div>
                  {turn.role === 'assistant' && turn.id !== 'welcome-ai' && (
                    <button
                      type="button"
                      onClick={() => handleSaveChatTurn(turn)}
                      className="mt-1 px-2.5 py-1 text-xs font-bold text-[#6D28D9] inline-flex items-center gap-1 hover:underline"
                    >
                      {turn.saved ? (
                        <>
                          <BookmarkCheck className="w-3.5 h-3.5 text-[#16A34A]" />
                          <span className="text-[#16A34A]">تم الحفظ في المحفوظات</span>
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-3.5 h-3.5" />
                          <span>حفظ الرد</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              ))}
              {isChatSending && (
                <div className="flex justify-start">
                  <div className="bg-white border border-[var(--luster-border)] rounded-[18px] px-4 py-2.5 text-sm text-[#6D28D9] font-bold">
                    جاري تحليل البيانات وصياغة الرد...
                  </div>
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            <form
              onSubmit={handleSendChat}
              className="p-3 bg-white border-t border-[var(--luster-border)] flex items-center gap-2"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="اسأل المستشار عن خطة تسويق أو تسعير..."
                className="flex-1 h-12 bg-[#F5F3FF] rounded-full px-4 text-sm text-[#1A1625] placeholder:text-[#7C7591] focus:outline-none"
              />
              <button
                type="submit"
                disabled={isChatSending || !chatInput.trim()}
                aria-label="إرسال"
                className="w-12 h-12 rounded-full bg-[#6D28D9] disabled:bg-[#DDD6FE] text-white flex items-center justify-center shrink-0"
              >
                <Send className="w-4 h-4 -scale-x-100" />
              </button>
            </form>
          </section>
        )}

        {viewTab === 'saved' && (
          <section className="space-y-3">
            {savedAiInsights.length === 0 ? (
              <EmptyState
                title="لا توجد تقارير محفوظة بعد"
                description="عند إنشاء تحليل سوق أو خطة تسويق أو رد من المستشار الذكي، اضغط «حفظ التقرير» أو «حفظ الرد» للرجوع إليه في أي وقت."
                actionLabel="إنشاء تحليل جديد"
                onAction={() => setViewTab('brief')}
              />
            ) : (
              savedAiInsights.map((item) => (
                <div
                  key={item.id}
                  className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <span className="inline-block px-2.5 py-0.5 rounded-lg bg-[#EDE9FE] text-[#6D28D9] text-xs font-bold">
                        {item.mode === 'market_analysis'
                          ? 'تحليل السوق'
                          : item.mode === 'strategy'
                          ? 'الاستراتيجيات'
                          : item.mode === 'marketing'
                          ? 'التسويق'
                          : 'حوار المستشار'}
                      </span>
                      <h3 className="text-base font-extrabold text-[#1A1625] pt-1">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[#7C7591]">{item.savedAt}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteSavedAiInsight(item.id)}
                      aria-label="حذف التقرير"
                      className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-sm text-[#524C63] leading-relaxed whitespace-pre-line">
                    {item.summary}
                  </p>

                  {item.cards && item.cards.length > 0 && (
                    <div className="space-y-2 pt-1">
                      {item.cards.map((c, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl bg-[#FAF9FE] border border-[var(--luster-border)] text-sm space-y-1"
                        >
                          <p className="font-extrabold text-[#1A1625]">
                            • {c.title}
                          </p>
                          <p className="text-[#524C63]">{c.actionStep}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {item.marketingCopy && (
                    <div className="p-3 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-[#5B21B6]">
                          النص التسويقي المحفوظ
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyText(item.id, item.marketingCopy!)
                          }
                          className="text-xs font-bold text-[#6D28D9] inline-flex items-center gap-1"
                        >
                          {copiedKey === item.id ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>تم النسخ</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>نسخ</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-sm text-[#2D2640] whitespace-pre-line">
                        {item.marketingCopy}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          navigate({
                            screen: 'social_hub',
                            initialTab: 'publish',
                            prefillPostText: item.marketingCopy,
                          })
                        }
                        className="w-full min-h-[40px] rounded-xl bg-[#6D28D9] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                      >
                        <Megaphone className="w-3.5 h-3.5" />
                        <span>نشر في الصفحة والجروبات</span>
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        )}
      </main>
    </div>
  );
}
