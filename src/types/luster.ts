export type MarketCode = 'EG' | 'SA';

export type PricingTier = 'retail' | 'wholesale' | 'bulk_wholesale';

export type ConversationControlMode = 'ai' | 'needs_human' | 'human_active';

export type MessageSender = 'customer' | 'ai' | 'human';

export type OrderStatus =
  | 'pending_approval'
  | 'changes_requested'
  | 'approved'
  | 'rejected';

export type ProductCategory = 'منظفات' | 'معطرات' | 'أخرى';

export type ProductAvailability = 'available' | 'low_stock' | 'unavailable';

export type PrimaryTab = 'dashboard' | 'conversations' | 'orders' | 'products' | 'more';

export type ActiveRoute =
  | { screen: 'dashboard' }
  | { screen: 'conversations'; initialFilter?: ConversationFilter }
  | { screen: 'conversation_detail'; conversationId: string }
  | { screen: 'orders'; initialFilter?: OrderFilter }
  | { screen: 'order_detail'; orderId: string }
  | { screen: 'products' }
  | { screen: 'product_detail'; productId: string }
  | { screen: 'pricing' }
  | { screen: 'knowledge_base' }
  | { screen: 'customers' }
  | { screen: 'reports' }
  | { screen: 'settings' }
  | { screen: 'ai_strategist' }
  | { screen: 'strategist_report' }
  | {
      screen: 'social_hub';
      initialTab?: 'comments' | 'publish';
      prefillPostText?: string;
    };

export type ConversationFilter = 'all' | 'unread' | 'needs_human' | 'human_active';

export type OrderFilter = 'all' | 'pending_approval' | 'changes_requested' | 'approved' | 'rejected';

export interface ChatAttachment {
  type: 'product' | 'quote' | 'image';
  title: string;
  subtitle?: string;
  productId?: string;
}

export interface ChatMessage {
  id: string;
  sender: MessageSender;
  senderName: string;
  text: string;
  timestamp: string;
  attachment?: ChatAttachment;
}

export interface Conversation {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  avatarInitial: string;
  avatarColorClass: string;
  market: MarketCode;
  channel?: 'whatsapp' | 'facebook' | 'instagram';
  isOnline: boolean;
  unreadCount: number;
  controlMode: ConversationControlMode;
  assignedEmployee?: string;
  lastMessagePreview: string;
  lastMessageTime: string;
  messages: ChatMessage[];
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  description: string;
  image: string;
  sizes: string[];
  availability: ProductAvailability;
}

export interface ProductPriceMatrix {
  productId: string;
  /** Keyed by size -> market -> tier -> numeric unit price */
  bySize: Record<
    string,
    Record<MarketCode, Partial<Record<PricingTier, number>>>
  >;
}

export interface OrderItem {
  productId: string;
  productName: string;
  productImage: string;
  size: string;
  quantity: number;
}

export interface Order {
  id: string;
  status: OrderStatus;
  customerId: string;
  customerName: string;
  customerPhone: string;
  market: MarketCode;
  pricingTier: PricingTier;
  customerConfirmedAt: string;
  createdAt: string;
  conversationId?: string;
  items: OrderItem[];
  changeRequestNote?: string;
  rejectionReason?: string;
  ownerDecisionAt?: string;
  ownerDecisionBy?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  time: string;
  read: boolean;
  severity: 'warning' | 'info' | 'success';
  targetRoute?: ActiveRoute;
}

export interface ActivityItem {
  id: string;
  title: string;
  actor: string;
  time: string;
  type: 'order' | 'conversation' | 'product';
}

export interface KnowledgeEntry {
  id: string;
  title: string;
  category: string;
  summary: string;
  updatedAt: string;
  active: boolean;
}

export interface CustomerProfile {
  id: string;
  name: string;
  phone: string;
  market: MarketCode;
  segment: PricingTier;
  totalOrders: number;
  lastActive: string;
}

export interface IntegrationSettings {
  whatsappConnected: boolean;
  aiAutoReplyEnabled: boolean;
  requireOwnerApproval: boolean;
  escalationKeywords: string[];
}

export interface SavedAiInsight {
  id: string;
  kind: 'brief' | 'chat_reply';
  mode: 'market_analysis' | 'strategy' | 'marketing' | 'chat';
  market: MarketCode | 'ALL';
  title: string;
  summary: string;
  cards?: Array<{
    title: string;
    insight: string;
    actionStep: string;
    expectedImpact: string;
    tag: string;
  }>;
  marketingCopy?: string;
  savedAt: string;
}

export interface SocialCommentReplyItem {
  id: string;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface SocialCommentItem {
  id: string;
  platform: 'facebook' | 'instagram';
  postId: string;
  postTitle: string;
  authorName: string;
  message: string;
  createdAt: string;
  replied: boolean;
  replies: SocialCommentReplyItem[];
  source: 'live_meta' | 'preview';
}

export interface SocialPostDraftRecord {
  id: string;
  text: string;
  targets: string[];
  status: 'published' | 'draft' | 'partial_error';
  createdAt: string;
  externalIds?: string[];
  note?: string;
}

/** One call returns everything the panel renders; see server/data.ts. */
export interface BootstrapPayload {
  conversations: Conversation[];
  orders: Order[];
  products: Product[];
  priceMatrices: ProductPriceMatrix[];
  notifications: NotificationItem[];
  activities: ActivityItem[];
  knowledgeBase: KnowledgeEntry[];
  customers: CustomerProfile[];
  settings: IntegrationSettings;
}
