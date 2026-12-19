import React, { useEffect, useState } from 'react';
import {
  Search,
  SlidersHorizontal,
  Menu,
  Sparkles,
  UserCheck,
  AlertCircle,
  X,
} from 'lucide-react';
import { useLuster } from '../services/lusterStore';
import { ConversationFilter, MarketCode } from '../types/luster';
import { MARKET_META } from '../services/pricingService';
import { EmptyState, LoadingSkeleton } from '../components/ui/FeedbackStates';

export function ConversationsInboxScreen({
  initialFilter = 'all',
}: {
  initialFilter?: ConversationFilter;
}) {
  const {
    conversations,
    navigate,
    markConversationRead,
    setDrawerOpen,
    isLoading,
  } = useLuster();

  const [filter, setFilter] = useState<ConversationFilter>(initialFilter);
  const [marketFilter, setMarketFilter] = useState<'ALL' | MarketCode>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showMarketFilter, setShowMarketFilter] = useState(false);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  const counts = {
    all: conversations.length,
    unread: conversations.filter((c) => c.unreadCount > 0).length,
    needs_human: conversations.filter((c) => c.controlMode === 'needs_human')
      .length,
    human_active: conversations.filter((c) => c.controlMode === 'human_active')
      .length,
  };

  const filtered = conversations.filter((conv) => {
    if (filter === 'unread' && conv.unreadCount === 0) return false;
    if (filter === 'needs_human' && conv.controlMode !== 'needs_human')
      return false;
    if (filter === 'human_active' && conv.controlMode !== 'human_active')
      return false;
    if (marketFilter !== 'ALL' && conv.market !== marketFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        conv.customerName.toLowerCase().includes(q) ||
        conv.lastMessagePreview.toLowerCase().includes(q) ||
        conv.customerPhone.includes(q)
      );
    }
    return true;
  });

  const filterChips: Array<{
    key: ConversationFilter;
    label: string;
    count: number;
    countTone: string;
  }> = [
    { key: 'all', label: 'الكل', count: counts.all, countTone: 'text-white/90' },
    {
      key: 'unread',
      label: 'غير مقروء',
      count: counts.unread,
      countTone: 'text-[#DC2626]',
    },
    {
      key: 'needs_human',
      label: 'تحتاج تدخل',
      count: counts.needs_human,
      countTone: 'text-[#D97706]',
    },
    {
      key: 'human_active',
      label: 'بشري نشط',
      count: counts.human_active,
      countTone: 'text-[#2563EB]',
    },
  ];

  const handleOpenConversation = (conversationId: string) => {
    markConversationRead(conversationId);
    navigate({ screen: 'conversation_detail', conversationId });
  };

  return (
    <div className="pb-32 min-h-dvh bg-[#F7F6FC]">
      {/* Top Bar */}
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
          <h1 className="text-xl font-extrabold text-[#1A1625]">
            المحادثات
          </h1>
          <button
            type="button"
            onClick={() => setShowMarketFilter((v) => !v)}
            aria-label="تصفية حسب السوق"
            className={`w-11 h-11 rounded-xl border flex items-center justify-center transition-colors ${
              marketFilter !== 'ALL'
                ? 'bg-[#6D28D9] border-[#6D28D9] text-white'
                : 'bg-white border-[var(--luster-border)] text-[#5B556B]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Horizontal Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2">
          {filterChips.map((chip) => {
            const isActive = filter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setFilter(chip.key)}
                className={`min-h-[40px] px-4 py-1.5 rounded-full text-sm font-bold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-[#6D28D9] text-white shadow-sm'
                    : 'bg-white text-[#4A4458] border border-[var(--luster-border)] hover:border-[#DDD6FE]'
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`tabular-nums ${
                    isActive ? 'text-white/95' : chip.countTone
                  }`}
                >
                  {chip.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search Bar */}
        <div className="relative mt-1.5 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#8E88A1] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن عميل أو رسالة..."
              className="w-full h-[46px] bg-white rounded-full border border-[var(--luster-border)] ps-10 pe-9 text-base text-[#1A1625] placeholder:text-[#8E88A1] focus:outline-none focus:border-[#6D28D9]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="مسح البحث"
                className="absolute end-3 top-1/2 -translate-y-1/2 text-[#8E88A1] hover:text-[#1A1625]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Optional Market Quick Selector */}
        {showMarketFilter && (
          <div className="flex items-center gap-2 pt-2.5">
            <span className="text-sm font-medium text-[#6B6580]">السوق:</span>
            {(['ALL', 'EG', 'SA'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMarketFilter(m)}
                className={`px-3.5 py-1.5 rounded-lg text-sm font-bold transition-colors whitespace-nowrap ${
                  marketFilter === m
                    ? 'bg-[#EDE9FE] text-[#6D28D9]'
                    : 'bg-white text-[#5B556B] border border-[var(--luster-border)]'
                }`}
              >
                {m === 'ALL' ? 'الكل' : MARKET_META[m].label}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Conversations List */}
      <main className="px-4 pt-3">
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="لا توجد محادثات مطابقة"
            description="لم نجد محادثات تطابق خيارات البحث أو التصفية المحددة حالياً."
            actionLabel="عرض كل المحادثات"
            onAction={() => {
              setFilter('all');
              setMarketFilter('ALL');
              setSearchQuery('');
            }}
          />
        ) : (
          <div className="bg-white rounded-[20px] border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] divide-y divide-[var(--luster-border)] overflow-hidden">
            {filtered.map((conv) => {
              const market = MARKET_META[conv.market];
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => handleOpenConversation(conv.id)}
                  className="w-full p-4 text-start flex items-start gap-3 hover:bg-[#FAF9FE] active:bg-[#F5F3FF] transition-colors"
                >
                  {/* Avatar + Unread Dot */}
                  <div className="relative shrink-0 mt-0.5">
                    <div
                      className={`w-12 h-12 rounded-full flex items-center justify-center font-extrabold text-lg ${conv.avatarColorClass}`}
                    >
                      {conv.avatarInitial}
                    </div>
                    {conv.unreadCount > 0 && (
                      <span
                        aria-label={`${conv.unreadCount} رسائل غير مقروءة`}
                        className="absolute -bottom-0.5 -end-0.5 w-3.5 h-3.5 rounded-full bg-[#6D28D9] ring-2 ring-white"
                      />
                    )}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-[#1A1625] truncate">
                        {conv.customerName}
                      </h2>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs text-[#7C7591] tabular-nums">
                          {conv.lastMessageTime}
                        </span>
                        {conv.unreadCount > 0 && (
                          <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#6D28D9] text-white text-xs font-bold flex items-center justify-center tabular-nums">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>

                    <p
                      className={`text-sm mt-1 truncate ${
                        conv.unreadCount > 0
                          ? 'text-[#1A1625] font-semibold'
                          : 'text-[#6B6580]'
                      }`}
                    >
                      {conv.lastMessagePreview}
                    </p>

                    {/* Market & Control Badges */}
                    <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold whitespace-nowrap ${
                          conv.market === 'EG'
                            ? 'bg-[#DCFCE7] text-[#15803D]'
                            : 'bg-[#FEF3C7] text-[#B45309]'
                        }`}
                      >
                        {market.label}
                      </span>

                      {conv.controlMode === 'ai' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#EDE9FE] text-[#6D28D9] whitespace-nowrap">
                          <Sparkles className="w-3.5 h-3.5" />
                          AI
                        </span>
                      )}

                      {conv.controlMode === 'needs_human' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#FFFBEB] text-[#D97706] border border-[#FCD34D] whitespace-nowrap">
                          <AlertCircle className="w-3.5 h-3.5" />
                          تدخل مطلوب
                        </span>
                      )}

                      {conv.controlMode === 'human_active' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#DBEAFE] text-[#1D4ED8] whitespace-nowrap">
                          <UserCheck className="w-3.5 h-3.5" />
                          بشري{conv.assignedEmployee ? ` (${conv.assignedEmployee})` : ''}
                        </span>
                      )}

                      {conv.channel && (
                        <span className="text-xs font-semibold text-[#7C7591] ms-auto">
                          {conv.channel === 'whatsapp'
                            ? 'واتساب'
                            : conv.channel === 'facebook'
                            ? 'فيسبوك'
                            : 'إنستجرام'}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
