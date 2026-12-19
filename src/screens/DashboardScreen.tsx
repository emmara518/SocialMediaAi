import React, { useState } from 'react';
import { AdvisorHeaderButton } from '../components/layout/AdvisorHeaderButton';
import {
  Menu,
  Bell,
  MessageCircle,
  ClipboardList,
  CheckCircle2,
  UserCheck,
  Target,
  TrendingUp,
  Zap,
  ChevronLeft,
  Clock,
  CheckCheck,
  X,
  Sparkles,
  Megaphone,
} from 'lucide-react';
import { useLuster } from '../services/lusterStore';
import { BrandMark } from '../components/ui/BrandMark';
import { LoadingSkeleton, ErrorBanner } from '../components/ui/FeedbackStates';

export function DashboardScreen() {
  const {
    setDrawerOpen,
    navigate,
    conversations,
    orders,
    notifications,
    activities,
    markAllNotificationsRead,
    isLoading,
    errorMessage,
    clearError,
    triggerSync,
  } = useLuster();

  const [notificationsSheetOpen, setNotificationsSheetOpen] = useState(false);

  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const newConversationsCount = conversations.length;
  const unreadConversationsCount = conversations.reduce(
    (sum, c) => sum + c.unreadCount,
    0
  );
  const pendingApprovalOrdersCount = orders.filter(
    (o) => o.status === 'pending_approval' || o.status === 'changes_requested'
  ).length;
  const approvedOrdersCount = orders.filter(
    (o) => o.status === 'approved'
  ).length;
  const needsHumanCount = conversations.filter(
    (c) => c.controlMode === 'needs_human'
  ).length;

  const firstPendingOrder = orders.find(
    (o) => o.status === 'pending_approval' || o.status === 'changes_requested'
  );

  return (
    <div className="pb-32">
      {/* Sticky Compact Mobile Top Bar */}
      <header className="sticky top-0 z-20 bg-[#F7F6FC]/95 backdrop-blur-md px-4 pt-3 pb-2.5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="فتح القائمة"
          className="w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] shadow-xs flex items-center justify-center text-[#1A1625] hover:bg-[#F5F3FF] transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>

        <BrandMark variant="dark" size="md" showSubtitle />

        <AdvisorHeaderButton />

        <button
          type="button"
          onClick={() => setNotificationsSheetOpen(true)}
          aria-label="الإشعارات"
          className="relative w-11 h-11 rounded-2xl bg-white border border-[var(--luster-border)] shadow-xs flex items-center justify-center text-[#1A1625] hover:bg-[#F5F3FF] transition-colors"
        >
          <Bell className="w-5 h-5" />
          {unreadNotifications > 0 && (
            <span className="absolute top-1.5 end-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
              {unreadNotifications}
            </span>
          )}
        </button>
      </header>

      <main className="px-4 pt-2 space-y-4">
        {errorMessage && (
          <ErrorBanner
            message={errorMessage}
            onRetry={triggerSync}
            onDismiss={clearError}
          />
        )}

        {/* Greeting */}
        <section className="pt-1">
          <h1 className="text-[26px] font-extrabold text-[#1A1625] leading-snug">
            مرحباً مي 👋
          </h1>
          <p className="text-base font-medium text-[#6B6580]">
            إليك ملخص أداء اليوم
          </p>
        </section>

        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <>
            {/* Hero Daily Sales Summary Card */}
            <section
              aria-label="ملخص المبيعات اليومية"
              className="rounded-[22px] bg-gradient-to-l from-[#5B21B6] via-[#6D28D9] to-[#8B5CF6] p-5 text-white shadow-[var(--luster-shadow-hero)] flex items-center justify-between gap-4"
            >
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-white/90">مبيعات اليوم</p>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[30px] font-extrabold tracking-tight tabular-nums leading-none">
                    12,450
                  </span>
                  <span className="text-base font-bold text-white/90">ر.س</span>
                </div>
                <p className="text-xs text-white/80 pt-0.5">
                  مصر والسعودية · الطلبات المعتمدة
                </p>
              </div>

              <div className="flex flex-col items-center gap-2 shrink-0">
                <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-sm flex items-center justify-center border border-white/15">
                  <Target className="w-6 h-6 text-white" />
                </div>
                <div className="inline-flex items-center gap-1 bg-[#DCFCE7] text-[#15803D] px-3 py-0.5 rounded-full text-sm font-extrabold tabular-nums">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>18%</span>
                </div>
              </div>
            </section>

            {/* 2x2 Operational KPI Grid */}
            <section
              aria-label="مؤشرات العمليات"
              className="grid grid-cols-2 gap-3"
            >
              {/* New Conversations */}
              <button
                type="button"
                onClick={() =>
                  navigate({ screen: 'conversations', initialFilter: 'unread' })
                }
                className="relative bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] text-center flex flex-col items-center justify-center min-h-[132px] hover:border-[#DDD6FE] active:scale-[0.98] transition-all"
              >
                {unreadConversationsCount > 0 && (
                  <span className="absolute top-3 start-3 w-3 h-3 rounded-full bg-[#EF4444]" />
                )}
                <div className="w-11 h-11 rounded-full bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center mb-2">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <span className="text-[26px] font-extrabold text-[#1A1625] tabular-nums leading-none">
                  {newConversationsCount}
                </span>
                <span className="text-sm font-semibold text-[#5B556B] mt-2 leading-snug">
                  محادثة نشطة ({unreadConversationsCount} غير مقروء)
                </span>
              </button>

              {/* Orders Awaiting Owner Approval */}
              <button
                type="button"
                onClick={() =>
                  navigate({
                    screen: 'orders',
                    initialFilter: 'pending_approval',
                  })
                }
                className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] text-center flex flex-col items-center justify-center min-h-[132px] hover:border-[#FDE68A] active:scale-[0.98] transition-all"
              >
                <div className="w-11 h-11 rounded-full bg-[#FEF3C7] text-[#D97706] flex items-center justify-center mb-2">
                  <ClipboardList className="w-5 h-5" />
                </div>
                <span className="text-[26px] font-extrabold text-[#1A1625] tabular-nums leading-none">
                  {pendingApprovalOrdersCount}
                </span>
                <span className="text-sm font-semibold text-[#5B556B] mt-2 leading-snug">
                  طلبات للمراجعة
                </span>
              </button>

              {/* Approved Orders */}
              <button
                type="button"
                onClick={() =>
                  navigate({ screen: 'orders', initialFilter: 'approved' })
                }
                className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] text-center flex flex-col items-center justify-center min-h-[132px] hover:border-[#BBF7D0] active:scale-[0.98] transition-all"
              >
                <div className="w-11 h-11 rounded-full bg-[#DCFCE7] text-[#16A34A] flex items-center justify-center mb-2">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <span className="text-[26px] font-extrabold text-[#1A1625] tabular-nums leading-none">
                  {approvedOrdersCount}
                </span>
                <span className="text-sm font-semibold text-[#5B556B] mt-2 leading-snug">
                  طلبات معتمدة
                </span>
              </button>

              {/* Needs Human Intervention */}
              <button
                type="button"
                onClick={() =>
                  navigate({
                    screen: 'conversations',
                    initialFilter: 'needs_human',
                  })
                }
                className="bg-white rounded-[20px] p-4 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] text-center flex flex-col items-center justify-center min-h-[132px] hover:border-[#FECACA] active:scale-[0.98] transition-all"
              >
                <div className="w-11 h-11 rounded-full bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center mb-2">
                  <UserCheck className="w-5 h-5" />
                </div>
                <span className="text-[26px] font-extrabold text-[#1A1625] tabular-nums leading-none">
                  {needsHumanCount}
                </span>
                <span className="text-sm font-semibold text-[#5B556B] mt-2 leading-snug">
                  تحتاج تدخل بشري
                </span>
              </button>
            </section>

            {/* Needs Attention Section */}
            <section className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-extrabold text-[#1A1625] flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-[#F59E0B] fill-[#F59E0B]" />
                  <span>يحتاج انتباهك</span>
                </h2>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() =>
                    firstPendingOrder
                      ? navigate({
                          screen: 'order_detail',
                          orderId: firstPendingOrder.id,
                        })
                      : navigate({
                          screen: 'orders',
                          initialFilter: 'pending_approval',
                        })
                  }
                  className="w-full min-h-[64px] bg-white rounded-[18px] px-4 py-3.5 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] flex items-center justify-between gap-3 hover:border-[#DDD6FE] active:scale-[0.99] transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#FEF3C7] text-[#D97706] flex items-center justify-center shrink-0">
                      <ClipboardList className="w-5 h-5" />
                    </div>
                    <div className="text-start">
                      <p className="text-[15px] font-bold text-[#1A1625]">
                        طلبات بانتظار موافقتك ({pendingApprovalOrdersCount})
                      </p>
                      <p className="text-xs text-[#6B6580] mt-0.5 leading-relaxed">
                        تأكيد العميل يتطلب اعتماد الإدارة النهائي
                      </p>
                    </div>
                  </div>
                  <ChevronLeft className="w-4 h-4 text-[#8E88A1] shrink-0" />
                </button>

                {needsHumanCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate({
                        screen: 'conversations',
                        initialFilter: 'needs_human',
                      })
                    }
                    className="w-full min-h-[64px] bg-white rounded-[18px] px-4 py-3.5 border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] flex items-center justify-between gap-3 hover:border-[#FECACA] active:scale-[0.99] transition-all"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center shrink-0">
                        <UserCheck className="w-5 h-5" />
                      </div>
                      <div className="text-start">
                        <p className="text-[15px] font-bold text-[#1A1625]">
                          محادثات تحتاج تدخل بشري ({needsHumanCount})
                        </p>
                        <p className="text-xs text-[#6B6580] mt-0.5 leading-relaxed">
                          استفسارات تسعير ومواصفات تتطلب رد الفريق
                        </p>
                      </div>
                    </div>
                    <ChevronLeft className="w-4 h-4 text-[#8E88A1] shrink-0" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigate({ screen: 'ai_strategist' })}
                  className="w-full min-h-[64px] bg-white rounded-[18px] px-4 py-3.5 border border-[#DDD6FE] shadow-[var(--luster-shadow-card)] flex items-center justify-between gap-3 hover:bg-[#FAF8FF] active:scale-[0.99] transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <div className="text-start">
                      <p className="text-[15px] font-bold text-[#1A1625]">
                        المستشار الذكي للسوق والتسويق
                      </p>
                      <p className="text-xs text-[#6B6580] mt-0.5 leading-relaxed">
                        تحليل السوق، استراتيجيات البيع، وحملات تسويقية جاهزة
                      </p>
                    </div>
                  </div>
                  <ChevronLeft className="w-4 h-4 text-[#6D28D9] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => navigate({ screen: 'social_hub' })}
                  className="w-full min-h-[64px] bg-white rounded-[18px] px-4 py-3.5 border border-[#DDD6FE] shadow-[var(--luster-shadow-card)] flex items-center justify-between gap-3 hover:bg-[#FAF8FF] active:scale-[0.99] transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#1877F2] flex items-center justify-center shrink-0">
                      <Megaphone className="w-5 h-5" />
                    </div>
                    <div className="text-start">
                      <p className="text-[15px] font-bold text-[#1A1625]">
                        التعليقات ونشر الصفحة والجروبات
                      </p>
                      <p className="text-xs text-[#6B6580] mt-0.5 leading-relaxed">
                        الرد على تعليقات فيسبوك وإنستجرام ونشر البوستات
                      </p>
                    </div>
                  </div>
                  <ChevronLeft className="w-4 h-4 text-[#6D28D9] shrink-0" />
                </button>
              </div>
            </section>

            {/* Important Notifications */}
            <section className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-extrabold text-[#1A1625]">
                  أهم الإشعارات
                </h2>
                {unreadNotifications > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="text-sm font-bold text-[#6D28D9] hover:underline py-1"
                  >
                    تحديد الكل كمقروء
                  </button>
                )}
              </div>

              <div className="bg-white rounded-[18px] border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] divide-y divide-[var(--luster-border)]">
                {notifications.map((notif) => (
                  <button
                    key={notif.id}
                    type="button"
                    onClick={() =>
                      notif.targetRoute && navigate(notif.targetRoute)
                    }
                    className="w-full p-4 text-start flex items-start gap-3 hover:bg-[#FAF9FE] transition-colors first:rounded-t-[18px] last:rounded-b-[18px]"
                  >
                    <div
                      className={`w-2.5 h-2.5 rounded-full mt-2 shrink-0 ${
                        notif.read ? 'bg-[#D4CFE6]' : 'bg-[#6D28D9]'
                      }`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[15px] font-bold text-[#1A1625] truncate">
                          {notif.title}
                        </p>
                        <span className="text-xs text-[#7C7591] shrink-0">
                          {notif.time}
                        </span>
                      </div>
                      <p className="text-sm text-[#5B556B] mt-1 line-clamp-2 leading-relaxed">
                        {notif.description}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* Recent Activities */}
            <section className="space-y-2.5 pt-1 pb-2">
              <h2 className="text-lg font-extrabold text-[#1A1625]">
                أحدث الأنشطة
              </h2>
              <div className="bg-white rounded-[18px] border border-[var(--luster-border)] shadow-[var(--luster-shadow-card)] divide-y divide-[var(--luster-border)]">
                {activities.slice(0, 4).map((act) => (
                  <div
                    key={act.id}
                    className="p-4 flex items-start gap-3"
                  >
                    <div className="w-9 h-9 rounded-full bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center shrink-0 mt-0.5">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[15px] font-semibold text-[#1A1625] leading-snug">
                        {act.title}
                      </p>
                      <p className="text-xs text-[#7C7591] mt-1">
                        {act.actor} · {act.time}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      {/* Notifications Modal Bottom Sheet */}
      {notificationsSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-[430px] bg-white rounded-t-[26px] p-5 max-h-[80dvh] flex flex-col shadow-2xl">
            <div className="w-10 h-1 bg-[#E5E1F2] rounded-full mx-auto mb-4" />
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xl font-extrabold text-[#1A1625]">
                مركز الإشعارات
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={markAllNotificationsRead}
                  className="text-sm font-bold text-[#6D28D9] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-[#F5F3FF]"
                >
                  <CheckCheck className="w-4 h-4" />
                  قراءة الكل
                </button>
                <button
                  type="button"
                  onClick={() => setNotificationsSheetOpen(false)}
                  aria-label="إغلاق الإشعارات"
                  className="w-10 h-10 rounded-full bg-[#F5F3FF] text-[#5B556B] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto space-y-2.5 pb-4">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    setNotificationsSheetOpen(false);
                    if (n.targetRoute) navigate(n.targetRoute);
                  }}
                  className={`w-full text-start p-4 rounded-[16px] border transition-colors ${
                    n.read
                      ? 'bg-white border-[var(--luster-border)]'
                      : 'bg-[#FAF8FF] border-[#DDD6FE]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-bold text-[#1A1625]">
                      {n.title}
                    </span>
                    <span className="text-xs text-[#7C7591]">{n.time}</span>
                  </div>
                  <p className="text-sm text-[#5B556B] mt-1 leading-relaxed">
                    {n.description}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
