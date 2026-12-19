import React from 'react';
import {
  X,
  Home,
  MessageCircle,
  ClipboardList,
  Package,
  Tag,
  BookOpen,
  Users,
  BarChart2,
  BarChart3,
  Settings,
  Sparkles,
  Megaphone,
} from 'lucide-react';
import { useLuster } from '../../services/lusterStore';
import { BrandMark } from '../ui/BrandMark';
import { ActiveRoute } from '../../types/luster';

export function NavigationDrawer() {
  const { drawerOpen, setDrawerOpen, route, navigate, conversations, orders } =
    useLuster();

  if (!drawerOpen) return null;

  const unreadChats = conversations.reduce((sum, c) => sum + c.unreadCount, 0);
  const pendingOrders = orders.filter(
    (o) => o.status === 'pending_approval' || o.status === 'changes_requested'
  ).length;

  const navItems: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    target: ActiveRoute;
    activeScreens: string[];
    badge?: number;
  }> = [
    {
      id: 'dashboard',
      label: 'الرئيسية',
      icon: Home,
      target: { screen: 'dashboard' },
      activeScreens: ['dashboard'],
    },
    {
      id: 'conversations',
      label: 'المحادثات',
      icon: MessageCircle,
      target: { screen: 'conversations' },
      activeScreens: ['conversations', 'conversation_detail'],
      badge: unreadChats,
    },
    {
      id: 'orders',
      label: 'الطلبات',
      icon: ClipboardList,
      target: { screen: 'orders' },
      activeScreens: ['orders', 'order_detail'],
      badge: pendingOrders,
    },
    {
      id: 'products',
      label: 'المنتجات',
      icon: Package,
      target: { screen: 'products' },
      activeScreens: ['products', 'product_detail'],
    },
    {
      id: 'pricing',
      label: 'الأسعار',
      icon: Tag,
      target: { screen: 'pricing' },
      activeScreens: ['pricing'],
    },
    {
      id: 'knowledge_base',
      label: 'قاعدة المعرفة',
      icon: BookOpen,
      target: { screen: 'knowledge_base' },
      activeScreens: ['knowledge_base'],
    },
    {
      id: 'customers',
      label: 'العملاء',
      icon: Users,
      target: { screen: 'customers' },
      activeScreens: ['customers'],
    },
    {
      id: 'reports',
      label: 'التقارير',
      icon: BarChart2,
      target: { screen: 'reports' },
      activeScreens: ['reports'],
    },
    {
      id: 'ai_strategist',
      label: 'المستشار الذكي (التسويق والسوق)',
      icon: Sparkles,
      target: { screen: 'ai_strategist' },
      activeScreens: ['ai_strategist'],
    },
    {
      id: 'strategist_report',
      label: 'تقرير المستشار (أرقام وتوصيات)',
      icon: BarChart3,
      target: { screen: 'strategist_report' },
      activeScreens: ['strategist_report'],
    },
    {
      id: 'social_hub',
      label: 'التعليقات والنشر (صفحة وجروبات)',
      icon: Megaphone,
      target: { screen: 'social_hub' },
      activeScreens: ['social_hub'],
    },
    {
      id: 'settings',
      label: 'الإعدادات والتكاملات',
      icon: Settings,
      target: { screen: 'settings' },
      activeScreens: ['settings'],
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start max-w-[430px] mx-auto"
      role="dialog"
      aria-modal="true"
      aria-label="قائمة التنقل"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="إغلاق القائمة"
        onClick={() => setDrawerOpen(false)}
        className="fixed inset-0 bg-[#1A1625]/45 backdrop-blur-[2px]"
      />

      {/* Drawer Panel (RTL starts on right) */}
      <aside className="relative z-10 w-[84%] max-w-[336px] h-full bg-white shadow-2xl flex flex-col overflow-hidden">
        {/* Curved Purple Header matching Reference Screen 6 */}
        <div className="relative bg-gradient-to-br from-[#5B21B6] via-[#6D28D9] to-[#8B5CF6] pt-5 pb-10 px-5 text-white shrink-0">
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="إغلاق"
              className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5 text-white" />
            </button>
            <div className="w-10" />
          </div>

          <div className="flex justify-center">
            <BrandMark variant="light" size="md" showSubtitle />
          </div>

          {/* Soft Curved Bottom Cutout */}
          <div
            aria-hidden="true"
            className="absolute -bottom-5 left-0 right-0 h-8 bg-white rounded-t-[28px]"
          />
        </div>

        {/* User Profile Row */}
        <div className="px-5 pb-4 pt-1 flex items-center justify-between border-b border-[var(--luster-border)]">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-[#EDE9FE] text-[#5B21B6] flex items-center justify-center font-extrabold text-xl shrink-0">
              م
            </div>
            <div>
              <p className="text-lg font-extrabold text-[#1A1625] leading-tight">
                مي
              </p>
              <p className="text-sm font-medium text-[#7C7591] mt-0.5">
                مدير النظام
              </p>
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <div className="flex-1 overflow-y-auto px-3 py-3 pb-6 space-y-1">
          {navItems.map((item, index) => {
            const Icon = item.icon;
            const isActive = item.activeScreens.includes(route.screen);
            const showDividerBefore = index === 10;

            return (
              <React.Fragment key={item.id}>
                {showDividerBefore && (
                  <div className="my-2 border-t border-[var(--luster-border)]" />
                )}
                <button
                  type="button"
                  onClick={() => navigate(item.target)}
                  className={`w-full min-h-[48px] px-3.5 rounded-[14px] flex items-center justify-between gap-2 transition-colors ${
                    isActive
                      ? 'bg-[#F3EFFE] text-[#6D28D9] font-bold'
                      : 'text-[#2D2640] hover:bg-[#F9F8FD] font-medium'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-5 h-5 shrink-0 ${
                        isActive ? 'text-[#6D28D9]' : 'text-[#5B556B]'
                      }`}
                    />
                    <span className="text-base truncate">{item.label}</span>
                  </div>

                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="min-w-[24px] h-[24px] px-1.5 rounded-full bg-[#EF4444] text-white text-xs font-bold flex items-center justify-center tabular-nums shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
