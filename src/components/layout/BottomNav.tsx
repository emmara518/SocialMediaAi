import React from 'react';
import {
  Home,
  MessageCircle,
  ClipboardList,
  Package,
  LayoutGrid,
} from 'lucide-react';
import { useLuster } from '../../services/lusterStore';

export function BottomNav() {
  const { route, navigate, setDrawerOpen, drawerOpen, conversations, orders } =
    useLuster();

  const unreadChats = conversations.reduce((acc, c) => acc + c.unreadCount, 0);
  const pendingOrders = orders.filter(
    (o) => o.status === 'pending_approval' || o.status === 'changes_requested'
  ).length;

  // Hide bottom tab bar on focused detail screens
  const isDetailScreen =
    route.screen === 'conversation_detail' ||
    route.screen === 'order_detail' ||
    route.screen === 'product_detail';

  if (isDetailScreen) return null;

  const items = [
    {
      id: 'dashboard',
      label: 'الرئيسية',
      icon: Home,
      active: route.screen === 'dashboard' && !drawerOpen,
      badge: 0,
      onClick: () => navigate({ screen: 'dashboard' }),
    },
    {
      id: 'conversations',
      label: 'المحادثات',
      icon: MessageCircle,
      active: route.screen === 'conversations' && !drawerOpen,
      badge: unreadChats,
      onClick: () => navigate({ screen: 'conversations' }),
    },
    {
      id: 'orders',
      label: 'الطلبات',
      icon: ClipboardList,
      active: route.screen === 'orders' && !drawerOpen,
      badge: pendingOrders,
      onClick: () => navigate({ screen: 'orders' }),
    },
    {
      id: 'products',
      label: 'المنتجات',
      icon: Package,
      active: route.screen === 'products' && !drawerOpen,
      badge: 0,
      onClick: () => navigate({ screen: 'products' }),
    },
    {
      id: 'more',
      label: 'المزيد',
      icon: LayoutGrid,
      active:
        drawerOpen ||
        [
          'pricing',
          'knowledge_base',
          'customers',
          'reports',
          'settings',
          'ai_strategist',
          'social_hub',
        ].includes(route.screen),
      badge: 0,
      onClick: () => setDrawerOpen(true),
    },
  ];

  return (
    <nav
      aria-label="التنقل الرئيسي"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-white/95 backdrop-blur-md border-t border-[var(--luster-border)] shadow-[var(--luster-shadow-nav)] pb-safe"
    >
      <div className="grid grid-cols-5 items-center h-[68px] px-1">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`relative flex flex-col items-center justify-center min-h-[52px] py-1 rounded-xl transition-colors whitespace-nowrap ${
                item.active
                  ? 'text-[#6D28D9]'
                  : 'text-[#7C7591] hover:text-[#524C63]'
              }`}
            >
              <div className="relative">
                <Icon
                  className="w-[22px] h-[22px]"
                  strokeWidth={item.active ? 2.4 : 1.95}
                />
                {item.badge > 0 && (
                  <span className="absolute -top-1.5 -start-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </div>
              <span
                className={`text-xs mt-1 leading-none ${
                  item.active ? 'font-extrabold' : 'font-bold'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
