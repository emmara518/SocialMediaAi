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
} from '../src/data/mockRepository.ts';
import { one, query, withTransaction } from './db.ts';
import type { DbExecutor } from './db.ts';

/**
 * One-time seed from the original demo repository.
 *
 * This exists so the panel opens with the LUSTER catalogue and a few sample
 * conversations instead of an empty screen. Real products and prices replace
 * these rows once the client confirms them. Idempotent: does nothing when the
 * products table already has rows.
 */

export interface SeedResult {
  seeded: boolean;
  counts: Record<string, number>;
}

const MINUTE = 60 * 1000;

function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * MINUTE);
}

export async function seedMockData(): Promise<SeedResult> {
  const existing = await one<{ count: string }>('select count(*)::text as count from products');
  if (existing && existing.count !== '0') {
    return { seeded: false, counts: {} };
  }

  await withTransaction(async (exec: DbExecutor) => {
    for (const customer of MOCK_CUSTOMERS) {
      await exec.query(
        `insert into customers (id, name, phone, market, segment, total_orders, last_active_label)
         values ($1, $2, $3, $4, $5, $6, $7) on conflict (id) do nothing`,
        [customer.id, customer.name, customer.phone, customer.market, customer.segment, customer.totalOrders, customer.lastActive]
      );
    }

    for (const product of MOCK_PRODUCTS) {
      await exec.query(
        `insert into products (id, sku, name, category, description, image, sizes, availability)
         values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (id) do nothing`,
        [product.id, product.sku, product.name, product.category, product.description, product.image, product.sizes, product.availability]
      );
    }

    for (const matrix of MOCK_PRICE_MATRICES) {
      for (const [size, byMarket] of Object.entries(matrix.bySize)) {
        for (const [market, byTier] of Object.entries(byMarket)) {
          for (const [tier, price] of Object.entries(byTier ?? {})) {
            if (typeof price !== 'number') continue;
            await exec.query(
              `insert into product_prices (product_id, size, market, tier, price)
               values ($1, $2, $3, $4, $5) on conflict do nothing`,
              [matrix.productId, size, market, tier, price]
            );
          }
        }
      }
    }

    for (const conversation of MOCK_CONVERSATIONS) {
      await exec.query(
        `insert into conversations
           (id, customer_id, market, channel, control_mode, assigned_employee, unread_count,
            last_message_preview, last_message_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (id) do nothing`,
        [
          conversation.id,
          conversation.customerId,
          conversation.market,
          conversation.channel ?? 'whatsapp',
          conversation.controlMode,
          conversation.assignedEmployee ?? null,
          conversation.unreadCount,
          conversation.lastMessagePreview,
          minutesAgo(5),
        ]
      );

      let offset = conversation.messages.length + 30;
      for (const message of conversation.messages) {
        await exec.query(
          `insert into messages (id, conversation_id, sender, sender_name, body, created_at)
           values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing`,
          [message.id, conversation.id, message.sender, message.senderName, message.text, minutesAgo(offset)]
        );
        offset -= 1;
      }
    }

    let orderOffset = 60;
    for (const order of MOCK_ORDERS) {
      await exec.query(
        `insert into orders
           (id, status, customer_id, market, pricing_tier, conversation_id,
            change_request_note, rejection_reason, owner_decision_by,
            customer_confirmed_at, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
         on conflict (id) do nothing`,
        [
          order.id,
          order.status,
          order.customerId,
          order.market,
          order.pricingTier,
          order.conversationId ?? null,
          order.changeRequestNote ?? null,
          order.rejectionReason ?? null,
          order.ownerDecisionBy ?? null,
          minutesAgo(orderOffset - 2),
          minutesAgo(orderOffset),
        ]
      );
      let position = 0;
      for (const item of order.items) {
        await exec.query(
          `insert into order_items (order_id, position, product_id, product_name, product_image, size, quantity)
           values ($1, $2, $3, $4, $5, $6, $7) on conflict (order_id, position) do nothing`,
          [order.id, position, item.productId, item.productName, item.productImage, item.size, item.quantity]
        );
        position += 1;
      }
      orderOffset += 45;
    }

    let notificationOffset = 5;
    for (const notification of MOCK_NOTIFICATIONS) {
      await exec.query(
        `insert into notifications (id, title, description, time_label, severity, is_read, target, created_at)
         values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) on conflict (id) do nothing`,
        [
          notification.id,
          notification.title,
          notification.description,
          notification.time,
          notification.severity,
          notification.read,
          notification.targetRoute ? JSON.stringify(notification.targetRoute) : null,
          minutesAgo(notificationOffset),
        ]
      );
      notificationOffset += 7;
    }

    let activityOffset = 3;
    for (const activity of MOCK_ACTIVITIES) {
      await exec.query(
        `insert into activities (id, title, actor, time_label, type, created_at)
         values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing`,
        [activity.id, activity.title, activity.actor, activity.time, activity.type, minutesAgo(activityOffset)]
      );
      activityOffset += 11;
    }

    for (const entry of MOCK_KNOWLEDGE_BASE) {
      await exec.query(
        `insert into knowledge_entries (id, title, category, summary, updated_label, active)
         values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing`,
        [entry.id, entry.title, entry.category, entry.summary, entry.updatedAt, entry.active]
      );
    }

    await exec.query(
      `insert into settings (key, value) values ('integrations', $1::jsonb)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify(MOCK_SETTINGS)]
    );
  });

  const counts: Record<string, number> = {};
  for (const table of [
    'customers',
    'products',
    'product_prices',
    'conversations',
    'messages',
    'orders',
    'order_items',
    'knowledge_entries',
    'notifications',
    'activities',
  ]) {
    const row = await one<{ count: string }>(`select count(*)::text as count from ${table}`);
    counts[table] = Number(row?.count ?? '0');
  }

  return { seeded: true, counts };
}

/** Empties every seeded table. Used by the verification script only. */
export async function truncateAll(): Promise<void> {
  for (const table of [
    'order_items',
    'orders',
    'messages',
    'conversations',
    'product_prices',
    'products',
    'customers',
    'knowledge_entries',
    'notifications',
    'activities',
    'settings',
    'webhook_events',
    'meta_sessions',
    'oauth_states',
    'auth_sessions',
    'users',
  ]) {
    await query(`delete from ${table}`);
  }
}
