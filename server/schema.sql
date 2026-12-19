-- LUSTER smart sales assistant — Postgres schema
-- Run with: npm run db:migrate
-- All ids are application-generated text ids so the API can keep the shapes the UI already uses.

create table if not exists products (
  id text primary key,
  sku text not null default '',
  name text not null,
  category text not null check (category in ('منظفات', 'معطرات', 'أخرى')),
  description text not null default '',
  image text not null default '',
  sizes text[] not null default '{}',
  availability text not null check (availability in ('available', 'low_stock', 'unavailable')),
  created_at timestamptz not null default now()
);

create table if not exists product_prices (
  product_id text not null references products (id) on delete cascade,
  size text not null,
  market text not null check (market in ('EG', 'SA')),
  tier text not null check (tier in ('retail', 'wholesale', 'bulk_wholesale')),
  price numeric(12, 2) not null check (price >= 0),
  updated_at timestamptz not null default now(),
  primary key (product_id, size, market, tier)
);

create table if not exists customers (
  id text primary key,
  name text not null,
  phone text not null default '',
  market text not null check (market in ('EG', 'SA')),
  segment text not null check (segment in ('retail', 'wholesale', 'bulk_wholesale')),
  total_orders integer not null default 0,
  last_active_label text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists conversations (
  id text primary key,
  customer_id text not null references customers (id) on delete cascade,
  market text not null check (market in ('EG', 'SA')),
  channel text not null default 'whatsapp' check (channel in ('whatsapp', 'facebook', 'instagram')),
  -- PSID / Instagram-scoped id / WhatsApp wa_id: the address Graph sends to.
  external_thread_id text,
  control_mode text not null default 'ai' check (control_mode in ('ai', 'needs_human', 'human_active')),
  assigned_employee text,
  unread_count integer not null default 0 check (unread_count >= 0),
  last_message_preview text not null default '',
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists conversations_channel_thread_key
  on conversations (channel, external_thread_id)
  where external_thread_id is not null;

create index if not exists conversations_last_message_idx
  on conversations (last_message_at desc nulls last);

create table if not exists messages (
  id text primary key,
  conversation_id text not null references conversations (id) on delete cascade,
  sender text not null check (sender in ('customer', 'ai', 'human')),
  sender_name text not null default '',
  body text not null default '',
  -- Meta mid / wamid, so a redelivered webhook never inserts twice.
  external_message_id text,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_created_idx
  on messages (conversation_id, created_at);

create unique index if not exists messages_external_key
  on messages (external_message_id)
  where external_message_id is not null;

-- Added with the data API: product/quote cards attached to a chat message.
alter table messages add column if not exists attachment jsonb;

create table if not exists orders (
  id text primary key,
  status text not null check (status in ('pending_approval', 'changes_requested', 'approved', 'rejected')),
  customer_id text not null references customers (id) on delete cascade,
  market text not null check (market in ('EG', 'SA')),
  pricing_tier text not null check (pricing_tier in ('retail', 'wholesale', 'bulk_wholesale')),
  conversation_id text references conversations (id) on delete set null,
  customer_confirmed_at timestamptz not null default now(),
  change_request_note text,
  rejection_reason text,
  owner_decision_at timestamptz,
  owner_decision_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_status_created_idx on orders (status, created_at desc);

create table if not exists order_items (
  order_id text not null references orders (id) on delete cascade,
  position integer not null,
  product_id text not null,
  product_name text not null,
  product_image text not null default '',
  size text not null,
  quantity integer not null check (quantity > 0),
  primary key (order_id, position)
);

create table if not exists knowledge_entries (
  id text primary key,
  title text not null,
  category text not null default '',
  summary text not null default '',
  updated_label text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id text primary key,
  title text not null,
  description text not null default '',
  time_label text not null default '',
  severity text not null default 'info' check (severity in ('warning', 'info', 'success')),
  is_read boolean not null default false,
  target jsonb,
  created_at timestamptz not null default now()
);

create table if not exists activities (
  id text primary key,
  title text not null,
  actor text not null default '',
  time_label text not null default '',
  type text not null default 'order' check (type in ('order', 'conversation', 'product')),
  created_at timestamptz not null default now()
);

create index if not exists activities_created_idx on activities (created_at desc);

-- Single row per settings group; 'integrations' holds IntegrationSettings.
create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------------- admin auth ----------------

create table if not exists users (
  id text primary key,
  email text not null unique,
  password_hash text not null,
  role text not null default 'admin',
  created_at timestamptz not null default now()
);

create table if not exists auth_sessions (
  token_hash text primary key,
  user_id text not null references users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists auth_sessions_expires_idx on auth_sessions (expires_at);

-- ---------------- Meta OAuth + webhook state ----------------

create table if not exists meta_sessions (
  id text primary key,
  data jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists meta_sessions_expires_idx on meta_sessions (expires_at);

create table if not exists oauth_states (
  state text primary key,
  nonce_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists oauth_states_expires_idx on oauth_states (expires_at);

-- One row per connected Page / Instagram account / WhatsApp number. This is
-- what the webhook and the send routes use: it must outlive an admin's browser
-- session, because Meta calls us when no one is logged in.
create table if not exists meta_connections (
  id text primary key,
  kind text not null check (kind in ('page', 'whatsapp')),
  page_id text,
  page_name text,
  instagram_id text,
  phone_number_id text,
  access_token_encrypted text not null,
  updated_at timestamptz not null default now()
);

create table if not exists webhook_events (
  id text primary key,
  channel text not null check (channel in ('facebook', 'instagram', 'whatsapp')),
  sender_id text not null default '',
  sender_name text not null default '',
  body text not null default '',
  recipient_id text not null default '',
  received_at timestamptz not null default now()
);

create index if not exists webhook_events_received_idx on webhook_events (received_at desc);

-- =====================================================================
-- Strategist v2 (see strategist-v2-spec). Everything below is additive.
-- =====================================================================

-- Order economics. These are snapshots taken when the order is created, so a
-- report for last month never changes when a price or cost is edited later.
alter table orders add column if not exists goods_total numeric(12, 2);
alter table orders add column if not exists discount_amount numeric(12, 2) not null default 0;
alter table orders add column if not exists shipping_charged numeric(12, 2) not null default 0;
alter table orders add column if not exists shipping_cost numeric(12, 2);
alter table orders add column if not exists cod_fee numeric(12, 2) not null default 0;
alter table orders add column if not exists order_total numeric(12, 2);
alter table orders add column if not exists payment_method text;
alter table orders add column if not exists cod_status text;
alter table orders add column if not exists delivered_at timestamptz;
alter table orders add column if not exists collected_at timestamptz;

alter table order_items add column if not exists unit_price numeric(12, 2);
alter table order_items add column if not exists unit_cost numeric(12, 2);

-- The order lifecycle grows past approval: an approved order is not a sale.
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (
  status in ('draft', 'pending_approval', 'changes_requested', 'approved',
             'shipped', 'delivered', 'cancelled', 'rejected')
);

alter table orders drop constraint if exists orders_payment_method_check;
alter table orders add constraint orders_payment_method_check check (
  payment_method is null or payment_method in ('cod', 'prepaid')
);

alter table orders drop constraint if exists orders_cod_status_check;
alter table orders add constraint orders_cod_status_check check (
  cod_status is null or cod_status in ('pending', 'collected', 'refused', 'returned', 'partial_return', 'n_a')
);

-- Cost per product/market/size, versioned by date so historical margin stays true.
create table if not exists product_costs (
  product_id text not null references products (id) on delete cascade,
  market text not null check (market in ('EG', 'SA')),
  size text not null,
  unit_cost numeric(12, 2) not null check (unit_cost >= 0),
  effective_from timestamptz not null default now(),
  primary key (product_id, market, size, effective_from)
);

-- Conversation outcomes, so conversion and lost value can be measured.
alter table conversations add column if not exists started_at timestamptz;
alter table conversations add column if not exists first_inbound_at timestamptz;
alter table conversations add column if not exists first_response_at timestamptz;
alter table conversations add column if not exists closed_at timestamptz;
alter table conversations add column if not exists disposition text;
alter table conversations add column if not exists lost_reason text;
alter table conversations add column if not exists suggested_reason text;

alter table conversations drop constraint if exists conversations_disposition_check;
alter table conversations add constraint conversations_disposition_check check (
  disposition is null or disposition in ('open', 'won', 'lost', 'abandoned')
);

alter table conversations drop constraint if exists conversations_lost_reason_check;
alter table conversations add constraint conversations_lost_reason_check check (
  lost_reason is null or lost_reason in ('price', 'shipping_cost', 'no_stock', 'wrong_product',
                                         'no_reply', 'trust_payment', 'found_elsewhere', 'other')
);

-- Competitor prices: every number carries its source and capture date.
create table if not exists competitor_prices (
  id text primary key,
  product_id text not null references products (id) on delete cascade,
  size text not null,
  market text not null check (market in ('EG', 'SA')),
  tier text not null default 'retail' check (tier in ('retail', 'wholesale', 'bulk_wholesale')),
  competitor_name text not null,
  price numeric(12, 2) not null check (price >= 0),
  currency text not null,
  source_url text,
  capture_method text not null default 'manual' check (capture_method in ('manual', 'screenshot', 'assisted_web')),
  confidence text not null default 'medium' check (confidence in ('high', 'medium', 'low')),
  notes text,
  captured_at timestamptz not null default now(),
  captured_by text
);

create index if not exists competitor_prices_lookup_idx
  on competitor_prices (product_id, size, market, captured_at desc);

-- Shipping tariffs per carrier/governorate, versioned by date.
create table if not exists carrier_rates (
  id text primary key,
  carrier text not null,
  market text not null check (market in ('EG', 'SA')),
  governorate text not null default '',
  weight_bracket text not null default '',
  cost numeric(12, 2) not null check (cost >= 0),
  return_fee numeric(12, 2) not null default 0,
  cod_fee_pct numeric(6, 3) not null default 0,
  effective_from timestamptz not null default now()
);

-- Merchant targets the plan is measured against.
create table if not exists goals (
  id text primary key,
  market text not null check (market in ('EG', 'SA')),
  metric_key text not null,
  period text not null check (period in ('month', 'week')),
  target_value numeric(14, 2) not null,
  set_at timestamptz not null default now(),
  set_by text,
  note text
);

-- Stored reports: one object per run, with the engine versions that made it.
create table if not exists strategist_reports (
  id text primary key,
  mode text not null,
  market text not null,
  period_from timestamptz not null,
  period_to timestamptz not null,
  data_quality_score integer not null default 0,
  facts_hash text not null,
  rules_version text not null,
  prompt_version text,
  model text,
  report jsonb not null,
  created_at timestamptz not null default now(),
  created_by text
);

create index if not exists strategist_reports_recent_idx
  on strategist_reports (market, created_at desc);

-- Plans generated from a report.
create table if not exists strategist_plans (
  id text primary key,
  market text not null,
  period text not null check (period in ('week', 'month')),
  starts_on date not null,
  ends_on date not null,
  report_id text references strategist_reports (id) on delete set null,
  objectives jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists strategist_plans_active_idx
  on strategist_plans (market, starts_on desc);

-- Strategist chat history (replaces the browser's in-memory history).
create table if not exists strategist_chat_messages (
  id text primary key,
  market text not null,
  role text not null check (role in ('user', 'assistant')),
  body text not null,
  fact_refs text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- The advisor chat is the operator's own conversation history: it belongs to
-- the signed-in account and must survive a reload, another device and a new
-- deploy. Nothing in the app deletes these rows.
alter table strategist_chat_messages add column if not exists user_email text;
create index if not exists strategist_chat_messages_user_idx
  on strategist_chat_messages (user_email, created_at);
