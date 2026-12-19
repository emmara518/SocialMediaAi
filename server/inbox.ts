import { many, one, query } from './db.ts';
import { buildCatalogSnapshot } from './ai/catalog.ts';
import { generateSalesReply } from './ai/salesReply.ts';
import { findConnection } from './connections.ts';
import { graphSend } from './meta/graph.ts';
import { formatClock } from './format.ts';
import { loadSettings, recordActivity } from './data.ts';
import type { MarketCode } from '../src/types/luster.ts';

/**
 * The inbox loop: the product.
 *
 * A customer message arrives on the webhook, lands in Postgres, and — when the
 * conversation is on "ai" and auto-reply is on — the assistant answers, the
 * answer is delivered through the Graph API, and the whole exchange is stored.
 * Anything the assistant cannot settle is escalated to a human instead of being
 * guessed.
 */

export interface IncomingMessage {
  channel: 'facebook' | 'instagram' | 'whatsapp';
  senderId: string;
  senderName: string;
  text: string;
  externalId: string;
  recipientId: string;
}

export interface IngestResult {
  duplicate: boolean;
  conversationId?: string;
  replied: boolean;
  escalated?: boolean;
  deliveryError?: string;
  reason?: string;
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** WhatsApp ids are phone numbers, so the country code tells us the market. */
function inferMarket(channel: IncomingMessage['channel'], senderId: string): MarketCode {
  if (channel !== 'whatsapp') return 'EG';
  const digits = senderId.replace(/\D/g, '');
  if (digits.startsWith('966')) return 'SA';
  return 'EG';
}

async function ensureConversation(event: IncomingMessage): Promise<{
  conversationId: string;
  customerName: string;
  controlMode: 'ai' | 'needs_human' | 'human_active';
}> {
  const existing = await one<{
    id: string;
    control_mode: 'ai' | 'needs_human' | 'human_active';
    customer_name: string;
  }>(
    `select c.id, c.control_mode, cu.name as customer_name
       from conversations c
       join customers cu on cu.id = c.customer_id
      where c.channel = $1 and c.external_thread_id = $2
      limit 1`,
    [event.channel, event.senderId]
  );
  if (existing) {
    return {
      conversationId: existing.id,
      customerName: existing.customer_name,
      controlMode: existing.control_mode,
    };
  }

  const market = inferMarket(event.channel, event.senderId);
  const customerId = newId('cust');
  const conversationId = newId('conv');
  const customerName = event.senderName || (event.channel === 'whatsapp' ? event.senderId : 'عميل جديد');

  await query(
    `insert into customers (id, name, phone, market, segment)
     values ($1, $2, $3, $4, 'retail')`,
    [customerId, customerName, event.channel === 'whatsapp' ? event.senderId : '', market]
  );
  await query(
    `insert into conversations (id, customer_id, market, channel, external_thread_id, control_mode)
     values ($1, $2, $3, $4, $5, 'ai')`,
    [conversationId, customerId, market, event.channel, event.senderId]
  );

  return { conversationId, customerName, controlMode: 'ai' };
}

export async function ingestIncomingMessage(event: IncomingMessage): Promise<IngestResult> {
  const text = event.text.trim();
  if (!text) {
    return { duplicate: false, replied: false, reason: 'EMPTY_MESSAGE' };
  }

  const conversation = await ensureConversation(event);

  // Meta retries deliveries; the unique index on external_message_id is the gate.
  const inserted = await one<{ id: string }>(
    `insert into messages (id, conversation_id, sender, sender_name, body, external_message_id)
     values ($1, $2, 'customer', $3, $4, $5)
     on conflict (external_message_id) where external_message_id is not null do nothing
     returning id`,
    [newId('msg'), conversation.conversationId, event.senderName || 'عميل', text, event.externalId]
  );

  if (!inserted) {
    return { duplicate: true, conversationId: conversation.conversationId, replied: false };
  }

  await query(
    `update conversations
        set last_message_preview = $2,
            last_message_at = now(),
            unread_count = unread_count + 1,
            updated_at = now()
      where id = $1`,
    [conversation.conversationId, text.slice(0, 160)]
  );

  const settings = await loadSettings();
  if (conversation.controlMode === 'human_active') {
    return {
      duplicate: false,
      conversationId: conversation.conversationId,
      replied: false,
      reason: 'HUMAN_ACTIVE',
    };
  }
  if (!settings.aiAutoReplyEnabled) {
    return {
      duplicate: false,
      conversationId: conversation.conversationId,
      replied: false,
      reason: 'AI_DISABLED',
    };
  }

  const history = await many<{ sender: 'customer' | 'ai' | 'human'; body: string }>(
    `select sender, body from messages
      where conversation_id = $1 order by created_at desc limit 10`,
    [conversation.conversationId]
  );

  const market = (
    await one<{ market: MarketCode }>('select market from conversations where id = $1', [
      conversation.conversationId,
    ])
  )?.market ?? 'EG';

  const knowledgeBase = await many<{ title: string; summary: string }>(
    `select title, summary from knowledge_entries where active = true order by created_at asc`
  );

  let reply: Awaited<ReturnType<typeof generateSalesReply>>;
  try {
    reply = await generateSalesReply({
      customerName: conversation.customerName,
      market,
      channel: event.channel,
      controlMode: conversation.controlMode,
      messages: history.reverse().map((row) => ({ sender: row.sender, text: row.body })),
      products: await buildCatalogSnapshot(market),
      knowledgeBase,
    });
  } catch (error) {
    // No key, quota, or a malformed answer: a human takes over instead of silence.
    await query(`update conversations set control_mode = 'needs_human', updated_at = now() where id = $1`, [
      conversation.conversationId,
    ]);
    await recordActivity(
      `تعذر توليد رد آلي لمحادثة ${conversation.customerName} — حُوّلت للتدخل البشري`,
      'مساعد LUSTER الذكي',
      'conversation'
    );
    return {
      duplicate: false,
      conversationId: conversation.conversationId,
      replied: false,
      escalated: true,
      reason: error instanceof Error ? error.message : 'AI_FAILED',
    };
  }

  if (reply.skipped || !reply.reply) {
    return {
      duplicate: false,
      conversationId: conversation.conversationId,
      replied: false,
      reason: reply.reason ?? 'NO_REPLY',
    };
  }

  const connection = await findConnection(event.channel, event.recipientId);
  if (!connection) {
    await query(`update conversations set control_mode = 'needs_human', updated_at = now() where id = $1`, [
      conversation.conversationId,
    ]);
    await recordActivity(
      `لا يوجد حساب ميتا مربوط للرد على ${conversation.customerName} — حُوّلت للتدخل البشري`,
      'مساعد LUSTER الذكي',
      'conversation'
    );
    return {
      duplicate: false,
      conversationId: conversation.conversationId,
      replied: false,
      escalated: true,
      reason: 'NO_CONNECTION',
    };
  }

  const delivery = await graphSend({
    channel: event.channel,
    recipientId: event.senderId,
    text: reply.reply,
    accessToken: connection.accessToken,
    pageId: connection.pageId,
    instagramId: connection.instagramId,
    phoneNumberId: connection.phoneNumberId,
  });

  if (!delivery.ok) {
    await query(`update conversations set control_mode = 'needs_human', updated_at = now() where id = $1`, [
      conversation.conversationId,
    ]);
    await recordActivity(
      `فشل إرسال رد المساعد إلى ${conversation.customerName} — حُوّلت للتدخل البشري`,
      'مساعد LUSTER الذكي',
      'conversation'
    );
    return {
      duplicate: false,
      conversationId: conversation.conversationId,
      replied: false,
      escalated: true,
      deliveryError: delivery.error,
    };
  }

  await query(
    `insert into messages (id, conversation_id, sender, sender_name, body, external_message_id)
     values ($1, $2, 'ai', 'مساعد LUSTER الذكي', $3, $4)
     on conflict (external_message_id) where external_message_id is not null do nothing`,
    [newId('msg'), conversation.conversationId, reply.reply, delivery.messageId ?? null]
  );
  await query(
    `update conversations
        set last_message_preview = $2, last_message_at = now(), updated_at = now()
      where id = $1`,
    [conversation.conversationId, reply.reply.slice(0, 160)]
  );

  if (reply.shouldEscalateToHuman) {
    await query(`update conversations set control_mode = 'needs_human', updated_at = now() where id = $1`, [
      conversation.conversationId,
    ]);
    await recordActivity(
      `تصعيد محادثة ${conversation.customerName} للتدخل البشري${
        reply.escalationReason ? ` (${reply.escalationReason})` : ''
      }`,
      'مساعد LUSTER الذكي',
      'conversation'
    );
  }

  return {
    duplicate: false,
    conversationId: conversation.conversationId,
    replied: true,
    escalated: Boolean(reply.shouldEscalateToHuman),
  };
}

export { formatClock };
