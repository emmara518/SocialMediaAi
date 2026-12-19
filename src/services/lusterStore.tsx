import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  ActiveRoute,
  ActivityItem,
  BootstrapPayload,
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
import { decorateConversation } from './avatar';
import { dataApi } from './apiClient';

/**
 * The panel's single store.
 *
 * It used to hold the demo repository in React state, so nothing survived a
 * reload. It now mirrors the server: one bootstrap call fills it, and every
 * action writes through the data API. Writes are applied locally first so the
 * UI stays instant, then reconciled with the server's answer.
 */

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

const DEFAULT_SETTINGS: IntegrationSettings = {
  whatsappConnected: false,
  aiAutoReplyEnabled: true,
  requireOwnerApproval: true,
  escalationKeywords: [],
};

const EMPTY_SNAPSHOT: BootstrapPayload = {
  conversations: [],
  orders: [],
  products: [],
  priceMatrices: [],
  notifications: [],
  activities: [],
  knowledgeBase: [],
  customers: [],
  settings: DEFAULT_SETTINGS,
};

const LusterContext = createContext<LusterContextValue | null>(null);

function nowFormattedTime(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function withDecoratedConversations(snapshot: BootstrapPayload): BootstrapPayload {
  return {
    ...snapshot,
    conversations: snapshot.conversations.map(decorateConversation),
  };
}

export function LusterProvider({ children }: { children: React.ReactNode }) {
  const [history, setHistory] = useState<ActiveRoute[]>([{ screen: 'dashboard' }]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [data, setData] = useState<BootstrapPayload>(EMPTY_SNAPSHOT);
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

  const {
    conversations,
    orders,
    products,
    priceMatrices,
    notifications,
    activities,
    knowledgeBase,
    customers,
    settings,
  } = data;

  const route = history[history.length - 1] ?? { screen: 'dashboard' };

  const refresh = useCallback(async () => {
    setIsLoading(true);
    try {
      const snapshot = await dataApi.bootstrap();
      setData(withDecoratedConversations(snapshot));
      setErrorMessage(null);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'تعذر تحميل بيانات المتجر.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const replaceConversation = useCallback((conversation: Conversation) => {
    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((item) =>
        item.id === conversation.id ? decorateConversation(conversation) : item
      ),
    }));
  }, []);

  const pushActivity = useCallback(
    (activity: Omit<ActivityItem, 'id'>) => {
      setData((prev) => ({
        ...prev,
        activities: [
          { id: `act-${Date.now()}`, ...activity },
          ...prev.activities.slice(0, 14),
        ],
      }));
    },
    []
  );

  /** Runs a server write; on failure it reloads the truth and surfaces the error. */
  const runWrite = useCallback(
    (label: string, run: () => Promise<void>) => {
      void run().catch(async (err: unknown) => {
        setErrorMessage(
          err instanceof Error
            ? `${label}: ${err.message}`
            : `${label}: تعذر إتمام الطلب.`
        );
        await refresh();
      });
    },
    [refresh]
  );

  const navigate = (next: ActiveRoute) => {
    setDrawerOpen(false);
    setHistory((prev) => [...prev.slice(-12), next]);
  };

  const goBack = () => {
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : [{ screen: 'dashboard' }]));
  };

  const clearError = () => setErrorMessage(null);

  const triggerSync = () => {
    void refresh();
  };

  const markConversationRead = (conversationId: string) => {
    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === conversationId ? { ...c, unreadCount: 0 } : c
      ),
    }));
    runWrite('تعذر تعليم المحادثة كمقروءة', async () => {
      const { conversation } = await dataApi.markConversationRead(conversationId);
      replaceConversation(conversation);
    });
  };

  const takeOverConversation = (conversationId: string) => {
    const conv = conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === conversationId
          ? { ...c, controlMode: 'human_active', assignedEmployee: 'مدير النظام', unreadCount: 0 }
          : c
      ),
    }));
    pushActivity({
      title: `استلام محادثة ${conv.customerName} وإيقاف المساعد الذكي`,
      actor: 'مدير النظام',
      time: nowFormattedTime(),
      type: 'conversation',
    });
    runWrite('تعذر استلام المحادثة', async () => {
      const { conversation } = await dataApi.takeOverConversation(conversationId);
      replaceConversation(conversation);
    });
  };

  const releaseConversationToAI = (conversationId: string) => {
    const conv = conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === conversationId
          ? { ...c, controlMode: 'ai', assignedEmployee: undefined }
          : c
      ),
    }));
    pushActivity({
      title: `إعادة تفعيل المساعد الذكي لمحادثة ${conv.customerName}`,
      actor: 'مدير النظام',
      time: nowFormattedTime(),
      type: 'conversation',
    });
    runWrite('تعذر إعادة المحادثة للمساعد', async () => {
      const { conversation } = await dataApi.releaseConversationToAI(conversationId);
      replaceConversation(conversation);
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
    const body = trimmed || attachment?.title || '';

    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        return {
          ...c,
          controlMode: 'human_active',
          assignedEmployee: 'مدير النظام',
          unreadCount: 0,
          lastMessagePreview: body,
          lastMessageTime: timestamp,
          messages: [
            ...c.messages,
            {
              id: `msg-local-${Date.now()}`,
              sender: 'human' as const,
              senderName: 'مدير النظام',
              text: body,
              timestamp,
              attachment,
            },
          ],
        };
      }),
    }));

    runWrite('تعذر حفظ الرسالة', async () => {
      const { conversation } = await dataApi.sendMessage(conversationId, {
        text: body,
        attachment,
      });
      replaceConversation(conversation);
    });
  };

  const clearAiChatError = () => setAiChatError(null);

  /**
   * Local AI rehearsal: types a customer message and asks the AI for the reply
   * without touching Meta. Kept for testing the assistant's answers; these
   * messages are intentionally not persisted.
   */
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
    // If a human has taken over (controlMode === 'human_active'), the AI must not send.
    const shouldAIReply =
      target.controlMode !== 'human_active' && settings.aiAutoReplyEnabled;

    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              unreadCount: shouldAIReply ? c.unreadCount : c.unreadCount + 1,
              lastMessagePreview: trimmed,
              lastMessageTime: timestamp,
              messages: [...c.messages, customerMsg],
            }
          : c
      ),
    }));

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

      setData((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) => {
          if (c.id !== conversationId) return c;
          // Double-check takeover wasn't activated mid-flight
          if (c.controlMode === 'human_active') return c;
          return {
            ...c,
            controlMode: result.shouldEscalateToHuman ? 'needs_human' : c.controlMode,
            lastMessagePreview: aiMsg.text,
            lastMessageTime: replyTime,
            messages: [...c.messages, aiMsg],
          };
        }),
      }));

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
        err instanceof Error ? err.message : 'تعذر توليد الرد من المساعد الذكي.'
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

  const applyOrderDecision = (
    orderId: string,
    patch: Partial<Order>,
    activityTitle: string
  ) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;
    const stamp = `اليوم - ${nowFormattedTime()}`;
    setData((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId
          ? { ...o, ...patch, ownerDecisionAt: stamp, ownerDecisionBy: 'مدير النظام' }
          : o
      ),
    }));
    pushActivity({
      title: activityTitle,
      actor: 'مدير النظام',
      time: nowFormattedTime(),
      type: 'order',
    });
  };

  const approveOrder = (orderId: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;
    applyOrderDecision(
      orderId,
      { status: 'approved', changeRequestNote: undefined, rejectionReason: undefined },
      `اعتماد الطلب #${orderId} (${target.customerName})`
    );
    runWrite('تعذر اعتماد الطلب', async () => {
      const { order } = await dataApi.approveOrder(orderId);
      setData((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === order.id ? order : o)),
      }));
    });
  };

  const requestOrderChanges = (orderId: string, note: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;
    applyOrderDecision(
      orderId,
      { status: 'changes_requested', changeRequestNote: note.trim() },
      `طلب تعديل على الطلب #${orderId}`
    );
    runWrite('تعذر حفظ طلب التعديل', async () => {
      const { order } = await dataApi.requestOrderChanges(orderId, note.trim());
      setData((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === order.id ? order : o)),
      }));
    });
  };

  const rejectOrder = (orderId: string, reason: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;
    applyOrderDecision(
      orderId,
      { status: 'rejected', rejectionReason: reason.trim() },
      `رفض الطلب #${orderId}`
    );
    runWrite('تعذر رفض الطلب', async () => {
      const { order } = await dataApi.rejectOrder(orderId, reason.trim());
      setData((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === order.id ? order : o)),
      }));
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
    const stamp = `اليوم - ${nowFormattedTime()}`;
    const newOrder: Order = {
      id: nextId,
      status: 'pending_approval',
      customerId: conv.customerId,
      customerName: conv.customerName,
      customerPhone: conv.customerPhone,
      market: conv.market,
      pricingTier: payload.pricingTier,
      customerConfirmedAt: stamp,
      createdAt: stamp,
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

    setData((prev) => ({ ...prev, orders: [newOrder, ...prev.orders] }));
    pushActivity({
      title: `إنشاء طلب جديد #${nextId} بانتظار موافقة الإدارة`,
      actor: 'مدير النظام',
      time: nowFormattedTime(),
      type: 'order',
    });

    runWrite('تعذر إنشاء الطلب', async () => {
      const { order } = await dataApi.createOrder({ id: nextId, ...payload });
      setData((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === order.id ? order : o)),
      }));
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

    setData((prev) => ({
      ...prev,
      products: [newProd, ...prev.products],
      priceMatrices: [{ productId: id, bySize }, ...prev.priceMatrices],
    }));
    pushActivity({
      title: `إضافة منتج جديد: ${newProd.name}`,
      actor: 'مدير النظام',
      time: nowFormattedTime(),
      type: 'product',
    });

    runWrite('تعذر حفظ المنتج', async () => {
      const { product, priceMatrix } = await dataApi.addProduct({ id, ...payload });
      setData((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === id ? product : p)),
        priceMatrices: [
          priceMatrix,
          ...prev.priceMatrices.filter((m) => m.productId !== id),
        ],
      }));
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
    setData((prev) => {
      const exists = prev.priceMatrices.some((m) => m.productId === productId);
      if (!exists) {
        return {
          ...prev,
          priceMatrices: [
            ...prev.priceMatrices,
            {
              productId,
              bySize: {
                [size]: {
                  EG: market === 'EG' ? { [tier]: price } : {},
                  SA: market === 'SA' ? { [tier]: price } : {},
                },
              },
            },
          ],
        };
      }
      return {
        ...prev,
        priceMatrices: prev.priceMatrices.map((m) => {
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
        }),
      };
    });

    runWrite('تعذر حفظ السعر', async () => {
      const { priceMatrix } = await dataApi.setProductPrice(productId, {
        size,
        market,
        tier,
        price,
      });
      setData((prev) => ({
        ...prev,
        priceMatrices: [
          priceMatrix,
          ...prev.priceMatrices.filter((m) => m.productId !== productId),
        ],
      }));
    });
  };

  const updateProductAvailability = (
    productId: string,
    availability: Product['availability']
  ) => {
    setData((prev) => ({
      ...prev,
      products: prev.products.map((p) =>
        p.id === productId ? { ...p, availability } : p
      ),
    }));
    runWrite('تعذر تحديث حالة التوفر', async () => {
      const { product } = await dataApi.setProductAvailability(productId, availability);
      setData((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === product.id ? product : p)),
      }));
    });
  };

  const markAllNotificationsRead = () => {
    setData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
    runWrite('تعذر تعليم الإشعارات كمقروءة', async () => {
      await dataApi.markAllNotificationsRead();
    });
  };

  const toggleKnowledgeEntry = (id: string) => {
    setData((prev) => ({
      ...prev,
      knowledgeBase: prev.knowledgeBase.map((k) =>
        k.id === id ? { ...k, active: !k.active } : k
      ),
    }));
    runWrite('تعذر تحديث القاعدة', async () => {
      const { entry } = await dataApi.toggleKnowledgeEntry(id);
      setData((prev) => ({
        ...prev,
        knowledgeBase: prev.knowledgeBase.map((k) => (k.id === entry.id ? entry : k)),
      }));
    });
  };

  const addKnowledgeEntry = (entry: Omit<KnowledgeEntry, 'id' | 'updatedAt'>) => {
    const optimistic: KnowledgeEntry = {
      id: `kb-local-${Date.now()}`,
      updatedAt: 'الآن',
      ...entry,
    };
    setData((prev) => ({
      ...prev,
      knowledgeBase: [optimistic, ...prev.knowledgeBase],
    }));
    runWrite('تعذر حفظ القاعدة', async () => {
      const { entry: saved } = await dataApi.addKnowledgeEntry(entry);
      setData((prev) => ({
        ...prev,
        knowledgeBase: prev.knowledgeBase.map((k) =>
          k.id === optimistic.id ? saved : k
        ),
      }));
    });
  };

  const updateSettings = (patch: Partial<IntegrationSettings>) => {
    setData((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
    runWrite('تعذر حفظ الإعدادات', async () => {
      const { settings: saved } = await dataApi.updateSettings(patch);
      setData((prev) => ({ ...prev, settings: saved }));
    });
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
