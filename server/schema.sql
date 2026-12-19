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
