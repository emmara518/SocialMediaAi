import { Router } from 'express';
import { safeRouter } from './http.ts';
import type { Request, Response } from 'express';
import { many, one, query, withTransaction } from './db.ts';
import type { DbExecutor } from './db.ts';
import { formatClock, formatDateTimeLabel } from './format.ts';
import { findConnection } from './connections.ts';
import { graphSend } from './meta/graph.ts';
import type {
  ActivityItem,
  BootstrapPayload,
  ChatAttachment,
  ChatMessage,
  Conversation,
  ConversationControlMode,
  CustomerProfile,
  IntegrationSettings,
  KnowledgeEntry,
  MarketCode,
  NotificationItem,
  Order,
  OrderItem,
  OrderStatus,
  PricingTier,
  Product,
  ProductAvailability,
  ProductCategory,
  ProductPriceMatrix,
} from '../src/types/luster.ts';

export type { BootstrapPayload };

/**
 * The single data API behind the panel.
 *
 * Every read and write goes through here, and every response uses the exact
 * shapes in src/types/luster.ts, so the screens stay untouched: they still read
 * one context, but that context now talks to Postgres instead of
 * src/data/mockRepository.ts.
 */

const SETTINGS_KEY = 'integrations';
const MAX_MESSAGE_LENGTH = 4000;

const DEFAULT_SETTINGS: IntegrationSettings = {
  whatsappConnected: false,
  aiAutoReplyEnabled: true,
  requireOwnerApproval: true,
  escalationKeywords: [],
};

// ---------------- row shapes ----------------

interface ProductRow {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  description: string;
  image: string;
  sizes: string[];
  availability: ProductAvailability;
}

interface PriceRow {
  product_id: string;
  size: string;
  market: MarketCode;
  tier: PricingTier;
  price: string;
}

interface CustomerRow {
  id: string;
  name: string;
  phone: string;
  market: MarketCode;
  segment: PricingTier;
  total_orders: number;
  last_active_label: string;
}

interface ConversationRow {
  id: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  market: MarketCode;
  channel: 'whatsapp' | 'facebook' | 'instagram';
  control_mode: ConversationControlMode;
  assigned_employee: string | null;
  unread_count: number;
  last_message_preview: string;
  last_message_at: Date | null;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  sender: 'customer' | 'ai' | 'human';
  sender_name: string;
  body: string;
  attachment: ChatAttachment | null;
  created_at: Date;
}

interface OrderRow {
  id: string;
  status: OrderStatus;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  market: MarketCode;
  pricing_tier: PricingTier;
  conversation_id: string | null;
  change_request_note: string | null;
  rejection_reason: string | null;
  owner_decision_at: Date | null;
  owner_decision_by: string | null;
  customer_confirmed_at: Date;
  created_at: Date;
}

interface OrderItemRow {
  order_id: string;
  product_id: string;
  product_name: string;
  product_image: string;
  size: string;
  quantity: number;
}

// ---------------- mappers ----------------

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    description: row.description,
    image: row.image,
    sizes: row.sizes ?? [],
    availability: row.availability,
  };
}

function buildPriceMatrices(rows: PriceRow[]): ProductPriceMatrix[] {
  const byProduct = new Map<string, ProductPriceMatrix['bySize']>();
  for (const row of rows) {
    const bySize = byProduct.get(row.product_id) ?? {};
    const byMarket = bySize[row.size] ?? { EG: {}, SA: {} };
    const price = Number(row.price);
    byMarket[row.market] = {
      ...(byMarket[row.market] ?? {}),
      [row.tier]: Number.isFinite(price) ? price : undefined,
    };
    bySize[row.size] = byMarket;
    byProduct.set(row.product_id, bySize);
  }
  return [...byProduct.entries()].map(([productId, bySize]) => ({
    productId,
    bySize,
  }));
}

function mapMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    sender: row.sender,
    senderName: row.sender_name,
    text: row.body,
    timestamp: formatClock(row.created_at),
    ...(row.attachment ? { attachment: row.attachment } : {}),
  };
}

function mapConversation(
  row: ConversationRow,
  messages: ChatMessage[]
): Conversation {
  return {
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    // Avatar styling is derived in the browser (src/services/avatar.ts) so the
    // Tailwind classes stay in the client bundle.
    avatarInitial: '',
    avatarColorClass: '',
    market: row.market,
    channel: row.channel,
    isOnline: false,
    unreadCount: row.unread_count,
    controlMode: row.control_mode,
    assignedEmployee: row.assigned_employee ?? undefined,
    lastMessagePreview: row.last_message_preview,
    lastMessageTime: formatClock(row.last_message_at),
    messages,
  };
}

function mapOrder(row: OrderRow, items: OrderItem[]): Order {
  return {
    id: row.id,
    status: row.status,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    market: row.market,
    pricingTier: row.pricing_tier,
    customerConfirmedAt: formatDateTimeLabel(row.customer_confirmed_at),
    createdAt: formatDateTimeLabel(row.created_at),
    conversationId: row.conversation_id ?? undefined,
    items,
    changeRequestNote: row.change_request_note ?? undefined,
    rejectionReason: row.rejection_reason ?? undefined,
    ownerDecisionAt: row.owner_decision_at
      ? formatDateTimeLabel(row.owner_decision_at)
      : undefined,
    ownerDecisionBy: row.owner_decision_by ?? undefined,
  };
}

// ---------------- reads ----------------

export async function loadConversation(
  conversationId: string,
  exec: DbExecutor | null = null
): Promise<Conversation | null> {
  const run = exec ?? { query };
  const convResult = await run.query<ConversationRow>(
    `select c.id, c.customer_id, cu.name as customer_name, cu.phone as customer_phone,
            c.market, c.channel, c.control_mode, c.assigned_employee,
            c.unread_count, c.last_message_preview, c.last_message_at
       from conversations c
       join customers cu on cu.id = c.customer_id
      where c.id = $1`,
    [conversationId]
  );
  const row = convResult.rows[0];
  if (!row) return null;

  const messagesResult = await run.query<MessageRow>(
    `select id, conversation_id, sender, sender_name, body, attachment, created_at
       from messages where conversation_id = $1 order by created_at asc`,
    [conversationId]
  );
  return mapConversation(row, messagesResult.rows.map(mapMessage));
}

export async function loadOrder(orderId: string): Promise<Order | null> {
  const row = await one<OrderRow>(
    `select o.id, o.status, o.customer_id, cu.name as customer_name,
            cu.phone as customer_phone, o.market, o.pricing_tier, o.conversation_id,
            o.change_request_note, o.rejection_reason, o.owner_decision_at,
            o.owner_decision_by, o.customer_confirmed_at, o.created_at
       from orders o
       join customers cu on cu.id = o.customer_id
      where o.id = $1`,
    [orderId]
  );
  if (!row) return null;
  const items = await many<OrderItemRow>(
    `select order_id, product_id, product_name, product_image, size, quantity
       from order_items where order_id = $1 order by position asc`,
    [orderId]
  );
  return mapOrder(
    row,
    items.map((item) => ({
      productId: item.product_id,
      productName: item.product_name,
      productImage: item.product_image,
      size: item.size,
      quantity: item.quantity,
    }))
  );
}

export async function loadSettings(): Promise<IntegrationSettings> {
  const row = await one<{ value: IntegrationSettings }>(
    'select value from settings where key = $1',
    [SETTINGS_KEY]
  );
  return { ...DEFAULT_SETTINGS, ...(row?.value ?? {}) };
}

export async function getBootstrap(): Promise<BootstrapPayload> {
  const productRows = await many<ProductRow>(
    `select id, sku, name, category, description, image, sizes, availability
       from products order by created_at asc, id asc`
  );
  const priceRows = await many<PriceRow>(
    `select product_id, size, market, tier, price from product_prices`
  );
  const customerRows = await many<CustomerRow>(
    `select id, name, phone, market, segment, total_orders, last_active_label
       from customers order by created_at asc, id asc`
  );
  const conversationRows = await many<ConversationRow>(
    `select c.id, c.customer_id, cu.name as customer_name, cu.phone as customer_phone,
            c.market, c.channel, c.control_mode, c.assigned_employee,
            c.unread_count, c.last_message_preview, c.last_message_at
       from conversations c
       join customers cu on cu.id = c.customer_id
      order by c.last_message_at desc nulls last, c.created_at desc`
  );
  const conversationIds = conversationRows.map((row) => row.id);
  const messageRows = conversationIds.length
    ? await many<MessageRow>(
        `select id, conversation_id, sender, sender_name, body, attachment, created_at
           from messages where conversation_id = any($1::text[])
          order by created_at asc`,
        [conversationIds]
      )
    : [];

  const messagesByConversation = new Map<string, ChatMessage[]>();
  for (const row of messageRows) {
    const list = messagesByConversation.get(row.conversation_id) ?? [];
    list.push(mapMessage(row));
    messagesByConversation.set(row.conversation_id, list);
  }

  const orderRows = await many<OrderRow>(
    `select o.id, o.status, o.customer_id, cu.name as customer_name,
            cu.phone as customer_phone, o.market, o.pricing_tier, o.conversation_id,
            o.change_request_note, o.rejection_reason, o.owner_decision_at,
            o.owner_decision_by, o.customer_confirmed_at, o.created_at
       from orders o
       join customers cu on cu.id = o.customer_id
      order by o.created_at desc`
  );
  const orderItemRows = await many<OrderItemRow>(
    `select order_id, product_id, product_name, product_image, size, quantity
       from order_items order by order_id, position asc`
  );
  const itemsByOrder = new Map<string, OrderItem[]>();
  for (const row of orderItemRows) {
    const list = itemsByOrder.get(row.order_id) ?? [];
    list.push({
      productId: row.product_id,
      productName: row.product_name,
      productImage: row.product_image,
      size: row.size,
      quantity: row.quantity,
    });
    itemsByOrder.set(row.order_id, list);
  }

  const notificationRows = await many<{
    id: string;
    title: string;
    description: string;
    time_label: string;
    severity: NotificationItem['severity'];
    is_read: boolean;
    target: NotificationItem['targetRoute'] | null;
  }>(
    `select id, title, description, time_label, severity, is_read, target
       from notifications order by created_at desc limit 50`
  );

  const activityRows = await many<{
    id: string;
    title: string;
    actor: string;
    time_label: string;
    type: ActivityItem['type'];
  }>(
    `select id, title, actor, time_label, type
       from activities order by created_at desc limit 20`
  );

  const knowledgeRows = await many<{
    id: string;
    title: string;
    category: string;
    summary: string;
    updated_label: string;
    active: boolean;
  }>(
    `select id, title, category, summary, updated_label, active
       from knowledge_entries order by created_at asc, id asc`
  );

  return {
    conversations: conversationRows.map((row) =>
      mapConversation(row, messagesByConversation.get(row.id) ?? [])
    ),
    orders: orderRows.map((row) => mapOrder(row, itemsByOrder.get(row.id) ?? [])),
    products: productRows.map(mapProduct),
    priceMatrices: buildPriceMatrices(priceRows),
    notifications: notificationRows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      time: row.time_label,
      read: row.is_read,
      severity: row.severity,
      targetRoute: row.target ?? undefined,
    })),
    activities: activityRows.map((row) => ({
      id: row.id,
      title: row.title,
      actor: row.actor,
      time: row.time_label,
      type: row.type,
    })),
    knowledgeBase: knowledgeRows.map((row) => ({
      id: row.id,
      title: row.title,
      category: row.category,
      summary: row.summary,
      updatedAt: row.updated_label,
      active: row.active,
    })),
    customers: customerRows.map((row) => ({
      id: row.id,
      name: row.name,
      phone: row.phone,
      market: row.market,
      segment: row.segment,
      totalOrders: row.total_orders,
      lastActive: row.last_active_label,
    })),
    settings: await loadSettings(),
  };
}

// ---------------- writes ----------------

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export async function recordActivity(
  title: string,
  actor: string,
  type: ActivityItem['type']
): Promise<void> {
  await query(
    `insert into activities (id, title, actor, time_label, type)
     values ($1, $2, $3, $4, $5)`,
    [newId('act'), title, actor, formatClock(new Date()), type]
  );
}

export async function addMessage(
  conversationId: string,
  input: { text: string; sender: 'customer' | 'ai' | 'human'; senderName: string; attachment?: ChatAttachment }
): Promise<Conversation | null> {
  const conversation = await one<{ id: string }>(
    'select id from conversations where id = $1',
    [conversationId]
  );
  if (!conversation) return null;

  await query(
    `insert into messages (id, conversation_id, sender, sender_name, body, attachment)
     values ($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      newId('msg'),
      conversationId,
      input.sender,
      input.senderName,
      input.text.slice(0, MAX_MESSAGE_LENGTH),
      input.attachment ? JSON.stringify(input.attachment) : null,
    ]
  );

  await query(
    `update conversations
        set last_message_preview = $2,
            last_message_at = now(),
            unread_count = case when $3 = 'customer' then unread_count + 1 else 0 end,
            control_mode = case when $3 = 'human' then 'human_active' else control_mode end,
            assigned_employee = case when $3 = 'human' then $4 else assigned_employee end,
            updated_at = now()
      where id = $1`,
    [conversationId, input.text.slice(0, 160), input.sender, input.senderName]
  );

  return loadConversation(conversationId);
}

export interface DeliveryResult {
  sent: boolean;
  error?: string;
}

/**
 * Sends an operator's message to the customer through Meta.
 * The message is already stored when this runs, so a delivery failure loses
 * nothing — it surfaces as an error and the conversation stays human-owned.
 */
export async function deliverToCustomer(
  conversationId: string,
  text: string
): Promise<DeliveryResult> {
  const conversation = await one<{
    channel: 'whatsapp' | 'facebook' | 'instagram';
    external_thread_id: string | null;
  }>('select channel, external_thread_id from conversations where id = $1', [conversationId]);

  if (!conversation?.external_thread_id) {
    return { sent: false, error: 'هذه المحادثة غير مربوطة بقناة ميتا، فلم تُرسل الرسالة.' };
  }

  const connection = await findConnection(conversation.channel);
  if (!connection) {
    return { sent: false, error: 'لا يوجد حساب ميتا مربوط، فلم تُرسل الرسالة إلى العميل.' };
  }

  const delivery = await graphSend({
    channel: conversation.channel,
    recipientId: conversation.external_thread_id,
    text,
    accessToken: connection.accessToken,
    pageId: connection.pageId,
    instagramId: connection.instagramId,
    phoneNumberId: connection.phoneNumberId,
  });

  return delivery.ok ? { sent: true } : { sent: false, error: delivery.error };
}

export async function setControlMode(
  conversationId: string,
  mode: ConversationControlMode,
  assignedEmployee: string | null
): Promise<Conversation | null> {
  await query(
    `update conversations
        set control_mode = $2, assigned_employee = $3, unread_count = 0, updated_at = now()
      where id = $1`,
    [conversationId, mode, assignedEmployee]
  );
  return loadConversation(conversationId);
}

export async function markConversationRead(
  conversationId: string
): Promise<Conversation | null> {
  await query(
    'update conversations set unread_count = 0, updated_at = now() where id = $1',
    [conversationId]
  );
  return loadConversation(conversationId);
}

export async function createOrder(input: {
  id?: string;
  conversationId: string;
  productId: string;
  size: string;
  quantity: number;
  pricingTier: PricingTier;
}): Promise<Order | null> {
  const conversation = await one<{ customer_id: string; market: MarketCode }>(
    'select customer_id, market from conversations where id = $1',
    [input.conversationId]
  );
  const product = await one<ProductRow>(
    'select id, sku, name, category, description, image, sizes, availability from products where id = $1',
    [input.productId]
  );
  if (!conversation || !product) return null;

  return withTransaction(async (exec) => {
    let orderId = input.id && /^[0-9]+$/.test(input.id) ? input.id : '';
    if (!orderId) {
      const next = await exec.query<{ next_id: string }>(
        `select coalesce(max(id::bigint), 1024) + 1 as next_id
           from orders where id ~ '^[0-9]+$'`
      );
      orderId = String(next.rows[0]?.next_id ?? '1025');
    }

    await exec.query(
      `insert into orders (id, status, customer_id, market, pricing_tier, conversation_id)
       values ($1, 'pending_approval', $2, $3, $4, $5)`,
      [orderId, conversation.customer_id, conversation.market, input.pricingTier, input.conversationId]
    );
    await exec.query(
      `insert into order_items (order_id, position, product_id, product_name, product_image, size, quantity)
       values ($1, 0, $2, $3, $4, $5, $6)`,
      [orderId, product.id, product.name, product.image, input.size, input.quantity]
    );
    return orderId;
  }).then((orderId) => loadOrder(orderId));
}

export async function decideOrder(
  orderId: string,
  decision: {
    status: Extract<OrderStatus, 'approved' | 'changes_requested' | 'rejected'>;
    by: string;
    note?: string;
  }
): Promise<Order | null> {
  await query(
    `update orders
        set status = $2,
            owner_decision_at = now(),
            owner_decision_by = $3,
            change_request_note = case when $2 = 'changes_requested' then $4 else null end,
            rejection_reason = case when $2 = 'rejected' then $4 else null end,
            updated_at = now()
      where id = $1`,
    [orderId, decision.status, decision.by, decision.note ?? null]
  );
  return loadOrder(orderId);
}

export async function createProduct(input: {
  id?: string;
  name: string;
  sku: string;
  category: ProductCategory;
  description: string;
  sizes: string[];
  availability: ProductAvailability;
  initialPrices?: Record<MarketCode, Partial<Record<PricingTier, number>>>;
}): Promise<{ product: Product; priceMatrix: ProductPriceMatrix } | null> {
  const id = input.id && /^[A-Za-z0-9_-]+$/.test(input.id) ? input.id : newId('prod');
  const defaultImageByCategory: Record<ProductCategory, string> = {
    منظفات: '/src/assets/images/luster_degreaser_bottle_1797118438027.jpg',
    معطرات: '/src/assets/images/luster_freshener_bottle_1797118437754.jpg',
    أخرى: '/src/assets/images/luster_glass_spray_bottle_1797118438663.jpg',
  };
  const image = defaultImageByCategory[input.category] ?? defaultImageByCategory['أخرى'];
  const sizes = input.sizes.filter((size) => size.trim().length > 0);

  await withTransaction(async (exec) => {
    await exec.query(
      `insert into products (id, sku, name, category, description, image, sizes, availability)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, input.sku.trim(), input.name.trim(), input.category, input.description.trim(), image, sizes, input.availability]
    );
    for (const size of sizes) {
      for (const market of ['EG', 'SA'] as MarketCode[]) {
        for (const [tier, price] of Object.entries(input.initialPrices?.[market] ?? {})) {
          if (typeof price !== 'number' || !Number.isFinite(price)) continue;
          await exec.query(
            `insert into product_prices (product_id, size, market, tier, price)
             values ($1, $2, $3, $4, $5) on conflict do nothing`,
            [id, size, market, tier, price]
          );
        }
      }
    }
  });

  const productRow = await one<ProductRow>(
    'select id, sku, name, category, description, image, sizes, availability from products where id = $1',
    [id]
  );
  if (!productRow) return null;
  const prices = await many<PriceRow>(
    'select product_id, size, market, tier, price from product_prices where product_id = $1',
    [id]
  );
  return {
    product: mapProduct(productRow),
    priceMatrix: buildPriceMatrices(prices)[0] ?? { productId: id, bySize: {} },
  };
}

export async function setProductPrice(input: {
  productId: string;
  size: string;
  market: MarketCode;
  tier: PricingTier;
  price: number;
}): Promise<ProductPriceMatrix> {
  await query(
    `insert into product_prices (product_id, size, market, tier, price)
     values ($1, $2, $3, $4, $5)
     on conflict (product_id, size, market, tier)
     do update set price = excluded.price, updated_at = now()`,
    [input.productId, input.size, input.market, input.tier, input.price]
  );
  const rows = await many<PriceRow>(
    'select product_id, size, market, tier, price from product_prices where product_id = $1',
    [input.productId]
  );
  return buildPriceMatrices(rows)[0] ?? { productId: input.productId, bySize: {} };
}

export async function setProductAvailability(
  productId: string,
  availability: ProductAvailability
): Promise<Product | null> {
  await query('update products set availability = $2 where id = $1', [productId, availability]);
  const row = await one<ProductRow>(
    'select id, sku, name, category, description, image, sizes, availability from products where id = $1',
    [productId]
  );
  return row ? mapProduct(row) : null;
}

export async function createKnowledgeEntry(input: {
  title: string;
  category: string;
  summary: string;
  active: boolean;
}): Promise<KnowledgeEntry> {
  const id = newId('kb');
  await query(
    `insert into knowledge_entries (id, title, category, summary, updated_label, active)
     values ($1, $2, $3, $4, $5, $6)`,
    [id, input.title, input.category, input.summary, 'الآن', input.active]
  );
  return { id, title: input.title, category: input.category, summary: input.summary, updatedAt: 'الآن', active: input.active };
}

export async function toggleKnowledgeEntry(
  id: string
): Promise<KnowledgeEntry | null> {
  const row = await one<{
    id: string;
    title: string;
    category: string;
    summary: string;
    updated_label: string;
    active: boolean;
  }>(
    `update knowledge_entries
        set active = not active, updated_label = 'الآن'
      where id = $1
      returning id, title, category, summary, updated_label, active`,
    [id]
  );
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    summary: row.summary,
    updatedAt: row.updated_label,
    active: row.active,
  };
}

export async function updateSettings(
  patch: Partial<IntegrationSettings>
): Promise<IntegrationSettings> {
  const current = await loadSettings();
  const next: IntegrationSettings = { ...current, ...patch };
  await query(
    `insert into settings (key, value) values ($1, $2::jsonb)
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [SETTINGS_KEY, JSON.stringify(next)]
  );
  return next;
}

export async function markAllNotificationsRead(): Promise<void> {
  await query('update notifications set is_read = true where is_read = false');
}

// ---------------- HTTP surface ----------------

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

function asString(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function asNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const MARKETS: MarketCode[] = ['EG', 'SA'];
const TIERS: PricingTier[] = ['retail', 'wholesale', 'bulk_wholesale'];
const AVAILABILITY: ProductAvailability[] = ['available', 'low_stock', 'unavailable'];
const CATEGORIES: ProductCategory[] = ['منظفات', 'معطرات', 'أخرى'];

function actorOf(res: Response): string {
  const user = (res.locals as { user?: { email?: string } }).user;
  return user?.email ?? 'مدير النظام';
}

/** Product cost capture. A cost change is a new row, so old reports keep their snapshot. */
export async function setProductCost(input: {
  productId: string;
  market: MarketCode;
  size: string;
  unitCost: number;
  effectiveFrom?: string;
}): Promise<{ productId: string; market: MarketCode; size: string; unitCost: number; effectiveFrom: string }> {
  const effectiveFrom = input.effectiveFrom ?? new Date().toISOString();
  await query(
    `insert into product_costs (product_id, market, size, unit_cost, effective_from)
     values ($1, $2, $3, $4, $5)
     on conflict (product_id, market, size, effective_from)
     do update set unit_cost = excluded.unit_cost`,
    [input.productId, input.market, input.size, input.unitCost, effectiveFrom]
  );
  return {
    productId: input.productId,
    market: input.market,
    size: input.size,
    unitCost: input.unitCost,
    effectiveFrom,
  };
}

export async function listProductCosts(productId?: string): Promise<Array<{
  productId: string;
  market: MarketCode;
  size: string;
  unitCost: number;
  effectiveFrom: string;
}>> {
  const rows = await many<{ product_id: string; market: MarketCode; size: string; unit_cost: string; effective_from: Date }>(
    productId
      ? `select product_id, market, size, unit_cost, effective_from from product_costs
          where product_id = $1 order by effective_from desc limit 100`
      : `select product_id, market, size, unit_cost, effective_from from product_costs
          order by effective_from desc limit 200`,
    productId ? [productId] : []
  );
  return rows.map((row) => ({
    productId: row.product_id,
    market: row.market,
    size: row.size,
    unitCost: Number(row.unit_cost),
    effectiveFrom: new Date(row.effective_from).toISOString(),
  }));
}

/** Fulfilment capture: what the order really cost to ship and how the COD ended. */
export async function setOrderFulfilment(input: {
  orderId: string;
  paymentMethod?: 'cod' | 'prepaid' | null;
  codStatus?: 'pending' | 'collected' | 'refused' | 'returned' | 'partial_return' | 'n_a' | null;
  shippingCost?: number | null;
  shippingCharged?: number | null;
  codFee?: number | null;
  deliveredAt?: string | null;
  collectedAt?: string | null;
}): Promise<boolean> {
  const sets: string[] = [];
  const params: unknown[] = [];
  const push = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };
  if (input.paymentMethod !== undefined) push('payment_method', input.paymentMethod);
  if (input.codStatus !== undefined) push('cod_status', input.codStatus);
  if (input.shippingCost !== undefined) push('shipping_cost', input.shippingCost);
  if (input.shippingCharged !== undefined) push('shipping_charged', input.shippingCharged);
  if (input.codFee !== undefined) push('cod_fee', input.codFee);
  if (input.deliveredAt !== undefined) push('delivered_at', input.deliveredAt);
  if (input.collectedAt !== undefined) push('collected_at', input.collectedAt);
  if (sets.length === 0) return false;
  params.push(input.orderId);
  const result = await query(
    `update orders set ${sets.join(', ')}, updated_at = now() where id = $${params.length}`,
    params
  );
  return (result.rowCount ?? 0) > 0;
}

/** Conversation outcome capture: why it was won or lost. */
export async function setConversationOutcome(input: {
  conversationId: string;
  disposition: 'won' | 'lost' | 'open' | 'abandoned';
  lostReason?: string | null;
}): Promise<boolean> {
  const result = await query(
    `update conversations
        set disposition = $2,
            lost_reason = $3,
            closed_at = case when $2 = 'open' then null else coalesce(closed_at, now()) end
      where id = $1`,
    [input.conversationId, input.disposition, input.lostReason ?? null]
  );
  return (result.rowCount ?? 0) > 0;
}

export function createDataRouter(): Router {
  const router = safeRouter();

  router.get('/bootstrap', async (_req: Request, res: Response) => {
    res.json(await getBootstrap());
  });

  router.post('/conversations/:id/read', async (req: Request, res: Response) => {
    const conversation = await markConversationRead(req.params['id'] as string);
    if (!conversation) return fail(res, 404, 'المحادثة غير موجودة.');
    res.json({ conversation });
  });

  router.post('/conversations/:id/takeover', async (req: Request, res: Response) => {
    const conversation = await setControlMode(req.params['id'] as string, 'human_active', actorOf(res));
    if (!conversation) return fail(res, 404, 'المحادثة غير موجودة.');
    await recordActivity(
      `استلام محادثة ${conversation.customerName} وإيقاف المساعد الذكي`,
      actorOf(res),
      'conversation'
    );
    res.json({ conversation });
  });

  router.post('/conversations/:id/release', async (req: Request, res: Response) => {
    const conversation = await setControlMode(req.params['id'] as string, 'ai', null);
    if (!conversation) return fail(res, 404, 'المحادثة غير موجودة.');
    await recordActivity(
      `إعادة تفعيل المساعد الذكي لمحادثة ${conversation.customerName}`,
      actorOf(res),
      'conversation'
    );
    res.json({ conversation });
  });

  router.post('/conversations/:id/messages', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { text?: unknown; attachment?: unknown };
    const text = asString(body.text, MAX_MESSAGE_LENGTH).trim();
    const attachment = body.attachment as ChatAttachment | undefined;
    if (!text && !attachment) return fail(res, 400, 'اكتب نص الرسالة أولاً.');

    const conversation = await addMessage(req.params['id'] as string, {
      text: text || (attachment?.title ?? ''),
      sender: 'human',
      senderName: actorOf(res),
      attachment,
    });
    if (!conversation) return fail(res, 404, 'المحادثة غير موجودة.');
    const delivery = await deliverToCustomer(conversation.id, text || (attachment?.title ?? ''));
    res.json({ conversation, delivery });
  });

  router.post('/orders', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const conversationId = asString(body['conversationId'], 120);
    const productId = asString(body['productId'], 120);
    const size = asString(body['size'], 60);
    const quantity = asNumber(body['quantity']);
    const pricingTier = asString(body['pricingTier'], 40) as PricingTier;

    if (!conversationId || !productId || !size || !quantity || quantity <= 0) {
      return fail(res, 400, 'بيانات الطلب ناقصة.');
    }
    if (!TIERS.includes(pricingTier)) return fail(res, 400, 'فئة تسعير غير صالحة.');

    const order = await createOrder({
      id: asString(body['id'], 40) || undefined,
      conversationId,
      productId,
      size,
      quantity,
      pricingTier,
    });
    if (!order) return fail(res, 404, 'المحادثة أو المنتج غير موجود.');
    await recordActivity(
      `إنشاء طلب جديد #${order.id} بانتظار موافقة الإدارة`,
      actorOf(res),
      'order'
    );
    res.json({ order });
  });

  router.post('/orders/:id/approve', async (req: Request, res: Response) => {
    const order = await decideOrder(req.params['id'] as string, { status: 'approved', by: actorOf(res) });
    if (!order) return fail(res, 404, 'الطلب غير موجود.');
    await recordActivity(`اعتماد الطلب #${order.id} (${order.customerName})`, actorOf(res), 'order');
    res.json({ order });
  });

  router.post('/orders/:id/request-changes', async (req: Request, res: Response) => {
    const note = asString((req.body ?? {})['note'], 500).trim();
    if (!note) return fail(res, 400, 'اكتب سبب طلب التعديل.');
    const order = await decideOrder(req.params['id'] as string, {
      status: 'changes_requested',
      by: actorOf(res),
      note,
    });
    if (!order) return fail(res, 404, 'الطلب غير موجود.');
    await recordActivity(`طلب تعديل على الطلب #${order.id}`, actorOf(res), 'order');
    res.json({ order });
  });

  router.post('/orders/:id/reject', async (req: Request, res: Response) => {
    const reason = asString((req.body ?? {})['reason'], 500).trim();
    if (!reason) return fail(res, 400, 'اكتب سبب الرفض.');
    const order = await decideOrder(req.params['id'] as string, {
      status: 'rejected',
      by: actorOf(res),
      note: reason,
    });
    if (!order) return fail(res, 404, 'الطلب غير موجود.');
    await recordActivity(`رفض الطلب #${order.id}`, actorOf(res), 'order');
    res.json({ order });
  });

  router.post('/products', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = asString(body['name'], 200).trim();
    const category = asString(body['category'], 40) as ProductCategory;
    const availability = (asString(body['availability'], 40) || 'available') as ProductAvailability;
    const sizes = Array.isArray(body['sizes'])
      ? body['sizes'].map((size) => asString(size, 40)).filter(Boolean)
      : [];

    if (!name) return fail(res, 400, 'اسم المنتج مطلوب.');
    if (!CATEGORIES.includes(category)) return fail(res, 400, 'تصنيف غير صالح.');
    if (!AVAILABILITY.includes(availability)) return fail(res, 400, 'حالة توفر غير صالحة.');
    if (sizes.length === 0) return fail(res, 400, 'أضف حجماً واحداً على الأقل.');

    const created = await createProduct({
      id: asString(body['id'], 80) || undefined,
      name,
      sku: asString(body['sku'], 60),
      category,
      description: asString(body['description'], 2000),
      sizes,
      availability,
      initialPrices: body['initialPrices'] as
        | Record<MarketCode, Partial<Record<PricingTier, number>>>
        | undefined,
    });
    if (!created) return fail(res, 500, 'تعذر إنشاء المنتج.');
    await recordActivity(`إضافة منتج جديد: ${created.product.name}`, actorOf(res), 'product');
    res.json(created);
  });

  router.patch('/products/:id/price', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const size = asString(body['size'], 60);
    const market = asString(body['market'], 4) as MarketCode;
    const tier = asString(body['tier'], 40) as PricingTier;
    const price = asNumber(body['price']);

    if (!size) return fail(res, 400, 'الحجم مطلوب.');
    if (!MARKETS.includes(market)) return fail(res, 400, 'سوق غير صالح.');
    if (!TIERS.includes(tier)) return fail(res, 400, 'فئة تسعير غير صالحة.');
    if (price === null || price < 0) return fail(res, 400, 'سعر غير صالح.');

    const priceMatrix = await setProductPrice({
      productId: req.params['id'] as string,
      size,
      market,
      tier,
      price,
    });
    res.json({ priceMatrix });
  });

  router.post('/products/:id/cost', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const size = asString(body['size'], 60);
    const market = asString(body['market'], 4) as MarketCode;
    const unitCost = asNumber(body['unitCost']);
    const effectiveFrom = asString(body['effectiveFrom'], 40) || undefined;

    if (!size) return fail(res, 400, 'الحجم مطلوب.');
    if (!MARKETS.includes(market)) return fail(res, 400, 'سوق غير صالح.');
    if (unitCost === null || unitCost < 0) return fail(res, 400, 'تكلفة غير صالحة.');
    if (effectiveFrom && Number.isNaN(Date.parse(effectiveFrom))) {
      return fail(res, 400, 'تاريخ سريان غير صالح.');
    }

    const cost = await setProductCost({
      productId: req.params['id'] as string,
      market,
      size,
      unitCost,
      ...(effectiveFrom ? { effectiveFrom } : {}),
    });
    res.json({ cost, costs: await listProductCosts(req.params['id'] as string) });
  });

  router.get('/products/:id/costs', async (req: Request, res: Response) => {
    res.json({ costs: await listProductCosts(req.params['id'] as string) });
  });

  router.patch('/orders/:id/fulfilment', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const paymentMethod = body['paymentMethod'];
    const codStatus = body['codStatus'];
    const shippingCost = body['shippingCost'] === undefined ? undefined : asNumber(body['shippingCost']);
    const shippingCharged = body['shippingCharged'] === undefined ? undefined : asNumber(body['shippingCharged']);
    const codFee = body['codFee'] === undefined ? undefined : asNumber(body['codFee']);
    const deliveredAt = body['deliveredAt'] === undefined ? undefined : asString(body['deliveredAt'], 40) || null;
    const collectedAt = body['collectedAt'] === undefined ? undefined : asString(body['collectedAt'], 40) || null;

    if (paymentMethod !== undefined && !['cod', 'prepaid', null].includes(paymentMethod as string | null)) {
      return fail(res, 400, 'طريقة دفع غير صالحة.');
    }
    if (
      codStatus !== undefined &&
      !['pending', 'collected', 'refused', 'returned', 'partial_return', 'n_a', null].includes(codStatus as string | null)
    ) {
      return fail(res, 400, 'حالة تحصيل غير صالحة.');
    }
    for (const value of [shippingCost, shippingCharged, codFee]) {
      if (value !== undefined && (value === null || value < 0)) return fail(res, 400, 'قيمة غير صالحة.');
    }

    const updated = await setOrderFulfilment({
      orderId: req.params['id'] as string,
      ...(paymentMethod === undefined ? {} : { paymentMethod: paymentMethod as 'cod' | 'prepaid' | null }),
      ...(codStatus === undefined ? {} : { codStatus: codStatus as 'pending' | 'collected' | 'refused' | 'returned' | 'partial_return' | 'n_a' | null }),
      ...(shippingCost === undefined ? {} : { shippingCost }),
      ...(shippingCharged === undefined ? {} : { shippingCharged }),
      ...(codFee === undefined ? {} : { codFee }),
      ...(deliveredAt === undefined ? {} : { deliveredAt }),
      ...(collectedAt === undefined ? {} : { collectedAt }),
    });
    if (!updated) return fail(res, 404, 'الطلب غير موجود.');
    res.json({ order: await loadOrder(req.params['id'] as string) });
  });

  router.patch('/conversations/:id/outcome', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const disposition = asString(body['disposition'], 20);
    const lostReason = asString(body['lostReason'], 40) || null;
    if (!['won', 'lost', 'open', 'abandoned'].includes(disposition)) {
      return fail(res, 400, 'نتيجة محادثة غير صالحة.');
    }
    if (
      lostReason !== null &&
      !['price', 'shipping_cost', 'no_stock', 'wrong_product', 'no_reply', 'trust_payment', 'found_elsewhere', 'other'].includes(lostReason)
    ) {
      return fail(res, 400, 'سبب خسارة غير صالح.');
    }
    if (disposition === 'lost' && lostReason === null) {
      return fail(res, 400, 'سبب الخسارة مطلوب لما المحادثة تتحسب خاسرة.');
    }
    const updated = await setConversationOutcome({
      conversationId: req.params['id'] as string,
      disposition: disposition as 'won' | 'lost' | 'open' | 'abandoned',
      lostReason,
    });
    if (!updated) return fail(res, 404, 'المحادثة غير موجودة.');
    res.json({ conversation: await loadConversation(req.params['id'] as string) });
  });

  router.patch('/products/:id/availability', async (req: Request, res: Response) => {
    const availability = asString((req.body ?? {})['availability'], 40) as ProductAvailability;
    if (!AVAILABILITY.includes(availability)) return fail(res, 400, 'حالة توفر غير صالحة.');
    const product = await setProductAvailability(req.params['id'] as string, availability);
    if (!product) return fail(res, 404, 'المنتج غير موجود.');
    res.json({ product });
  });

  router.post('/knowledge', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = asString(body['title'], 200).trim();
    if (!title) return fail(res, 400, 'عنوان القاعدة مطلوب.');
    const entry = await createKnowledgeEntry({
      title,
      category: asString(body['category'], 120),
      summary: asString(body['summary'], 4000),
      active: body['active'] !== false,
    });
    res.json({ entry });
  });

  router.patch('/knowledge/:id/toggle', async (req: Request, res: Response) => {
    const entry = await toggleKnowledgeEntry(req.params['id'] as string);
    if (!entry) return fail(res, 404, 'القاعدة غير موجودة.');
    res.json({ entry });
  });

  router.patch('/settings', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<IntegrationSettings>;
    const patch: Partial<IntegrationSettings> = {};
    if (typeof body.whatsappConnected === 'boolean') patch.whatsappConnected = body.whatsappConnected;
    if (typeof body.aiAutoReplyEnabled === 'boolean') patch.aiAutoReplyEnabled = body.aiAutoReplyEnabled;
    if (typeof body.requireOwnerApproval === 'boolean') patch.requireOwnerApproval = body.requireOwnerApproval;
    if (Array.isArray(body.escalationKeywords)) {
      patch.escalationKeywords = body.escalationKeywords
        .map((word) => asString(word, 60))
        .filter(Boolean);
    }
    res.json({ settings: await updateSettings(patch) });
  });

  router.post('/notifications/read-all', async (_req: Request, res: Response) => {
    await markAllNotificationsRead();
    res.json({ ok: true });
  });

  return router;
}
