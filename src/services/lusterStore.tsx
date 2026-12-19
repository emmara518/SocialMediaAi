import React, { createContext, useContext, useState } from 'react';
import {
  MOCK_ACTIVITIES,
  MOCK_CONVERSATIONS,
  MOCK_CUSTOMERS,
  MOCK_KNOWLEDGE_BASE,
  MOCK_NOTIFICATIONS,
  MOCK_ORDERS,
  MOCK_PRICE_MATRICES,
  MOCK_PRODUCTS,
  MOCK_SETTINGS,
} from '../data/mockRepository';
import {
  ActiveRoute,
  ActivityItem,
  ChatAttachment,
  Conversation,
  CustomerProfile,
  IntegrationSettings,
  KnowledgeEntry,
  MarketCode,
  NotificationItem,
  Order,
  PricingTier,
  Product,
  ProductPriceMatrix,
  SavedAiInsight,
} from '../types/luster';
import { requestRealAiSalesReply } from './aiSalesService';

interface LusterContextValue {
  route: ActiveRoute;
  navigate: (next: ActiveRoute) => void;
  goBack: () => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  isLoading: boolean;
  errorMessage: string | null;
  clearError: () => void;
  triggerSync: () => void;

  // Domain Data
  conversations: Conversation[];
  orders: Order[];
  products: Product[];
  priceMatrices: ProductPriceMatrix[];
  notifications: NotificationItem[];
  activities: ActivityItem[];
  knowledgeBase: KnowledgeEntry[];
  customers: CustomerProfile[];
  settings: IntegrationSettings;

  // Conversation Actions
  markConversationRead: (conversationId: string) => void;
  takeOverConversation: (conversationId: string) => void;
  releaseConversationToAI: (conversationId: string) => void;
  sendHumanMessage: (
    conversationId: string,
    text: string,
    attachment?: ChatAttachment
  ) => void;
  simulateCustomerReply: (conversationId: string, text: string) => Promise<void>;
  generateAiDraft: (conversationId: string) => Promise<string | null>;
  aiTypingConversationId: string | null;
  aiChatError: string | null;
  clearAiChatError: () => void;

  // Order Actions
  approveOrder: (orderId: string) => void;
  requestOrderChanges: (orderId: string, note: string) => void;
  rejectOrder: (orderId: string, reason: string) => void;
  createOrderFromChat: (payload: {
    conversationId: string;
    productId: string;
    size: string;
    quantity: number;
    pricingTier: PricingTier;
  }) => Order | null;

  // Product & Pricing Actions
  addProduct: (payload: {
    name: string;
    sku: string;
    category: Product['category'];
    description: string;
    sizes: string[];
    availability: Product['availability'];
    initialPrices?: Record<MarketCode, Partial<Record<PricingTier, number>>>;
  }) => Product;
  updateProductPrice: (
    productId: string,
    size: string,
    market: MarketCode,
    tier: PricingTier,
    price: number
  ) => void;
  updateProductAvailability: (
    productId: string,
    availability: Product['availability']
  ) => void;

  // Notifications & Settings Actions
  markAllNotificationsRead: () => void;
  toggleKnowledgeEntry: (id: string) => void;
  addKnowledgeEntry: (entry: Omit<KnowledgeEntry, 'id' | 'updatedAt'>) => void;
  updateSettings: (patch: Partial<IntegrationSettings>) => void;

  // Saved AI Insights & Strategies
  savedAiInsights: SavedAiInsight[];
  saveAiInsight: (
    item: Omit<SavedAiInsight, 'id' | 'savedAt'>
  ) => SavedAiInsight;
  deleteSavedAiInsight: (id: string) => void;
}

const LusterContext = createContext<LusterContextValue | null>(null);

function nowFormattedTime(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function LusterProvider({ children }: { children: React.ReactNode }) {
  const [history, setHistory] = useState<ActiveRoute[]>([{ screen: 'dashboard' }]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>(MOCK_CONVERSATIONS);
  const [orders, setOrders] = useState<Order[]>(MOCK_ORDERS);
  const [products, setProducts] = useState<Product[]>(MOCK_PRODUCTS);
  const [priceMatrices, setPriceMatrices] = useState<ProductPriceMatrix[]>(MOCK_PRICE_MATRICES);
  const [notifications, setNotifications] = useState<NotificationItem[]>(MOCK_NOTIFICATIONS);
  const [activities, setActivities] = useState<ActivityItem[]>(MOCK_ACTIVITIES);
  const [knowledgeBase, setKnowledgeBase] = useState<KnowledgeEntry[]>(MOCK_KNOWLEDGE_BASE);
  const [customers] = useState<CustomerProfile[]>(MOCK_CUSTOMERS);
  const [settings, setSettings] = useState<IntegrationSettings>(MOCK_SETTINGS);
  const [aiTypingConversationId, setAiTypingConversationId] = useState<string | null>(null);
  const [aiChatError, setAiChatError] = useState<string | null>(null);
  const [savedAiInsights, setSavedAiInsights] = useState<SavedAiInsight[]>(() => {
    try {
      const raw = window.localStorage.getItem('luster_saved_ai_insights_v1');
      if (raw) return JSON.parse(raw) as SavedAiInsight[];
    } catch {
      // Ignore malformed storage
    }
    return [];
  });

  const route = history[history.length - 1];

  const navigate = (next: ActiveRoute) => {
    setDrawerOpen(false);
    setHistory((prev) => [...prev.slice(-12), next]);
  };

  const goBack = () => {
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : [{ screen: 'dashboard' }]));
  };

  const clearError = () => setErrorMessage(null);

  const triggerSync = () => {
    setIsLoading(true);
    setErrorMessage(null);
    window.setTimeout(() => {
      setIsLoading(false);
    }, 550);
  };

  const pushActivity = (activity: Omit<ActivityItem, 'id'>) => {
    setActivities((prev) => [
      { id: `act-${Date.now()}`, ...activity },
      ...prev.slice(0, 14),
    ]);
  };

  const markConversationRead = (conversationId: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c))
    );
  };

  const takeOverConversation = (conversationId: string) => {
    const conv = conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              controlMode: 'human_active',
              assignedEmployee: 'مي',
              unreadCount: 0,
            }
          : c
      )
    );
    pushActivity({
      title: `استلام محادثة ${conv.customerName} وإيقاف المساعد الذكي`,
      actor: 'مي · مدير النظام',
      time: nowFormattedTime(),
      type: 'conversation',
    });
  };

  const releaseConversationToAI = (conversationId: string) => {
    const conv = conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              controlMode: 'ai',
              assignedEmployee: undefined,
            }
          : c
      )
    );
    pushActivity({
      title: `إعادة تفعيل المساعد الذكي لمحادثة ${conv.customerName}`,
      actor: 'مي · مدير النظام',
      time: nowFormattedTime(),
      type: 'conversation',
    });
  };

  const sendHumanMessage = (
    conversationId: string,
    text: string,
    attachment?: ChatAttachment
  ) => {
    const trimmed = text.trim();
    if (!trimmed && !attachment) return;
    const timestamp = nowFormattedTime();
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== conversationId) return c;
        const msg = {
          id: `msg-${Date.now()}`,
          sender: 'human' as const,
          senderName: 'مي (مدير النظام)',
          text: trimmed || (attachment ? attachment.title : ''),
          timestamp,
          attachment,
        };
        return {
          ...c,
          controlMode: 'human_active',
          assignedEmployee: 'مي',
          unreadCount: 0,
          lastMessagePreview: trimmed || attachment?.title || '',
          lastMessageTime: timestamp,
          messages: [...c.messages, msg],
        };
      })
    );
  };

  const clearAiChatError = () => setAiChatError(null);

  const simulateCustomerReply = async (
    conversationId: string,
    text: string
  ) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const target = conversations.find((c) => c.id === conversationId);
    if (!target) return;

    const timestamp = nowFormattedTime();
    const customerMsg = {
      id: `msg-cust-${Date.now()}`,
      sender: 'customer' as const,
      senderName: target.customerName,
      text: trimmed,
      timestamp,
    };

    const updatedHistory = [...target.messages, customerMsg];

    // CRITICAL BUSINESS RULE:
    // If human employee has taken over (controlMode === 'human_active'), AI MUST NOT send any message!
    const shouldAIReply =
      target.controlMode !== 'human_active' && settings.aiAutoReplyEnabled;

    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              unreadCount: shouldAIReply ? c.unreadCount : c.unreadCount + 1,
              lastMessagePreview: trimmed,
              lastMessageTime: timestamp,
              messages: [...c.messages, customerMsg],
            }
          : c
      )
    );

    if (!shouldAIReply) return;

    setAiTypingConversationId(conversationId);
    setAiChatError(null);

    try {
      const result = await requestRealAiSalesReply({
        customerName: target.customerName,
        market: target.market,
        channel: target.channel,
        controlMode: target.controlMode,
        messages: updatedHistory,
        products,
        priceMatrices,
        knowledgeBase,
      });

      if (result.skipped || !result.reply) return;

      const replyTime = nowFormattedTime();
      const aiMsg = {
        id: `msg-ai-${Date.now() + 1}`,
        sender: 'ai' as const,
        senderName: 'مساعد LUSTER الذكي',
        text: result.reply,
        timestamp: replyTime,
      };

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== conversationId) return c;
          // Double-check takeover wasn't activated mid-flight
          if (c.controlMode === 'human_active') return c;
          return {
            ...c,
            controlMode: result.shouldEscalateToHuman
              ? 'needs_human'
              : c.controlMode,
            lastMessagePreview: aiMsg.text,
            lastMessageTime: replyTime,
            messages: [...c.messages, aiMsg],
          };
        })
      );

      if (result.shouldEscalateToHuman) {
        pushActivity({
          title: `تصعيد محادثة ${target.customerName} للتدخل البشري${
            result.escalationReason ? ` (${result.escalationReason})` : ''
          }`,
          actor: 'مساعد LUSTER الذكي',
          time: replyTime,
          type: 'conversation',
        });
      }
    } catch (err: unknown) {
      setAiChatError(
        err instanceof Error
          ? err.message
          : 'تعذر توليد الرد من المساعد الذكي.'
      );
    } finally {
      setAiTypingConversationId((curr) =>
        curr === conversationId ? null : curr
      );
    }
  };

  const generateAiDraft = async (
    conversationId: string
  ): Promise<string | null> => {
    const target = conversations.find((c) => c.id === conversationId);
    if (!target) return null;
    setAiTypingConversationId(conversationId);
    setAiChatError(null);
    try {
      const result = await requestRealAiSalesReply({
        customerName: target.customerName,
        market: target.market,
        channel: target.channel,
        controlMode: target.controlMode,
        messages: target.messages,
        products,
        priceMatrices,
        knowledgeBase,
        draftOnly: true,
      });
      return result.reply ?? null;
    } catch (err: unknown) {
      setAiChatError(
        err instanceof Error ? err.message : 'تعذر اقتراح رد بالذكاء الاصطناعي.'
      );
      return null;
    } finally {
      setAiTypingConversationId((curr) =>
        curr === conversationId ? null : curr
      );
    }
  };

  const approveOrder = (orderId: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;
    const timestamp = `اليوم - ${nowFormattedTime()}`;
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'approved',
              ownerDecisionAt: timestamp,
              ownerDecisionBy: 'مي',
              changeRequestNote: undefined,
              rejectionReason: undefined,
            }
          : o
      )
    );
    pushActivity({
      title: `اعتماد الطلب #${orderId} (${target.customerName})`,
      actor: 'مي · مدير النظام',
      time: nowFormattedTime(),
      type: 'order',
    });
  };

  const requestOrderChanges = (orderId: string, note: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;
    const timestamp = `اليوم - ${nowFormattedTime()}`;
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'changes_requested',
              changeRequestNote: note.trim(),
              ownerDecisionAt: timestamp,
              ownerDecisionBy: 'مي',
            }
          : o
      )
    );
    pushActivity({
      title: `طلب تعديل على الطلب #${orderId}`,
      actor: 'مي · مدير النظام',
      time: nowFormattedTime(),
      type: 'order',
    });
  };

  const rejectOrder = (orderId: string, reason: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;
    const timestamp = `اليوم - ${nowFormattedTime()}`;
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'rejected',
              rejectionReason: reason.trim(),
              ownerDecisionAt: timestamp,
              ownerDecisionBy: 'مي',
            }
          : o
      )
    );
    pushActivity({
      title: `رفض الطلب #${orderId}`,
      actor: 'مي · مدير النظام',
      time: nowFormattedTime(),
      type: 'order',
    });
  };

  const createOrderFromChat = (payload: {
    conversationId: string;
    productId: string;
    size: string;
    quantity: number;
    pricingTier: PricingTier;
  }): Order | null => {
    const conv = conversations.find((c) => c.id === payload.conversationId);
    const prod = products.find((p) => p.id === payload.productId);
    if (!conv || !prod) return null;

    const nextId = String(
      Math.max(...orders.map((o) => Number(o.id) || 1000), 1024) + 1
    );
    const timestamp = `اليوم - ${nowFormattedTime()}`;
    const newOrder: Order = {
      id: nextId,
      status: 'pending_approval', // Always pending until owner approves
      customerId: conv.customerId,
      customerName: conv.customerName,
      customerPhone: conv.customerPhone,
      market: conv.market,
      pricingTier: payload.pricingTier,
      customerConfirmedAt: timestamp,
      createdAt: timestamp,
      conversationId: conv.id,
      items: [
        {
          productId: prod.id,
          productName: prod.name,
          productImage: prod.image,
          size: payload.size,
          quantity: payload.quantity,
        },
      ],
    };
    setOrders((prev) => [newOrder, ...prev]);
    pushActivity({
      title: `إنشاء طلب جديد #${nextId} بانتظار موافقة الإدارة`,
      actor: 'مي · مدير النظام',
      time: nowFormattedTime(),
      type: 'order',
    });
    return newOrder;
  };

  const addProduct = (payload: {
    name: string;
    sku: string;
    category: Product['category'];
    description: string;
    sizes: string[];
    availability: Product['availability'];
    initialPrices?: Record<MarketCode, Partial<Record<PricingTier, number>>>;
  }): Product => {
    const id = `prod-${Date.now()}`;
    const defaultImageByCategory: Record<Product['category'], string> = {
      منظفات: '/src/assets/images/luster_degreaser_bottle_1797118438027.jpg',
      معطرات: '/src/assets/images/luster_freshener_bottle_1797118437754.jpg',
      أخرى: '/src/assets/images/luster_glass_spray_bottle_1797118438663.jpg',
    };
    const newProd: Product = {
      id,
      sku: payload.sku.trim(),
      name: payload.name.trim(),
      category: payload.category,
      description: payload.description.trim(),
      image: defaultImageByCategory[payload.category],
      sizes: payload.sizes,
      availability: payload.availability,
    };

    const bySize: ProductPriceMatrix['bySize'] = {};
    for (const size of payload.sizes) {
      bySize[size] = {
        EG: payload.initialPrices?.EG ? { ...payload.initialPrices.EG } : {},
        SA: payload.initialPrices?.SA ? { ...payload.initialPrices.SA } : {},
      };
    }

    setProducts((prev) => [newProd, ...prev]);
    setPriceMatrices((prev) => [{ productId: id, bySize }, ...prev]);
    pushActivity({
      title: `إضافة منتج جديد: ${newProd.name}`,
      actor: 'مي · مدير النظام',
      time: nowFormattedTime(),
      type: 'product',
    });
    return newProd;
  };

  const updateProductPrice = (
    productId: string,
    size: string,
    market: MarketCode,
    tier: PricingTier,
    price: number
  ) => {
    setPriceMatrices((prev) => {
      const exists = prev.some((m) => m.productId === productId);
      if (!exists) {
        return [
          ...prev,
          {
            productId,
            bySize: {
              [size]: {
                EG: market === 'EG' ? { [tier]: price } : {},
                SA: market === 'SA' ? { [tier]: price } : {},
              },
            },
          },
        ];
      }
      return prev.map((m) => {
        if (m.productId !== productId) return m;
        const sizeObj = m.bySize[size] ?? { EG: {}, SA: {} };
        return {
          ...m,
          bySize: {
            ...m.bySize,
            [size]: {
              ...sizeObj,
              [market]: {
                ...(sizeObj[market] ?? {}),
                [tier]: price,
              },
            },
          },
        };
      });
    });
  };

  const updateProductAvailability = (
    productId: string,
    availability: Product['availability']
  ) => {
    setProducts((prev) =>
      prev.map((p) => (p.id === productId ? { ...p, availability } : p))
    );
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const toggleKnowledgeEntry = (id: string) => {
    setKnowledgeBase((prev) =>
      prev.map((k) => (k.id === id ? { ...k, active: !k.active } : k))
    );
  };

  const addKnowledgeEntry = (
    entry: Omit<KnowledgeEntry, 'id' | 'updatedAt'>
  ) => {
    setKnowledgeBase((prev) => [
      { id: `kb-${Date.now()}`, updatedAt: 'الآن', ...entry },
      ...prev,
    ]);
  };

  const updateSettings = (patch: Partial<IntegrationSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const persistSavedInsights = (next: SavedAiInsight[]) => {
    setSavedAiInsights(next);
    try {
      window.localStorage.setItem(
        'luster_saved_ai_insights_v1',
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  const saveAiInsight = (
    item: Omit<SavedAiInsight, 'id' | 'savedAt'>
  ): SavedAiInsight => {
    const newItem: SavedAiInsight = {
      ...item,
      id: `saved-${Date.now()}`,
      savedAt: `اليوم · ${nowFormattedTime()}`,
    };
    persistSavedInsights([newItem, ...savedAiInsights]);
    return newItem;
  };

  const deleteSavedAiInsight = (id: string) => {
    persistSavedInsights(savedAiInsights.filter((s) => s.id !== id));
  };

  return (
    <LusterContext.Provider
      value={{
        route,
        navigate,
        goBack,
        drawerOpen,
        setDrawerOpen,
        isLoading,
        errorMessage,
        clearError,
        triggerSync,
        conversations,
        orders,
        products,
        priceMatrices,
        notifications,
        activities,
        knowledgeBase,
        customers,
        settings,
        markConversationRead,
        takeOverConversation,
        releaseConversationToAI,
        sendHumanMessage,
        simulateCustomerReply,
        generateAiDraft,
        aiTypingConversationId,
        aiChatError,
        clearAiChatError,
        approveOrder,
        requestOrderChanges,
        rejectOrder,
        createOrderFromChat,
        addProduct,
        updateProductPrice,
        updateProductAvailability,
        markAllNotificationsRead,
        toggleKnowledgeEntry,
        addKnowledgeEntry,
        updateSettings,
        savedAiInsights,
        saveAiInsight,
        deleteSavedAiInsight,
      }}
    >
      {children}
    </LusterContext.Provider>
  );
}

export function useLuster() {
  const ctx = useContext(LusterContext);
  if (!ctx) throw new Error('useLuster must be used inside LusterProvider');
  return ctx;
}
