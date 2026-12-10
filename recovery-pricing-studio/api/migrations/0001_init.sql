-- IATC pricing API: initial schema (Neon / Postgres 15+).
-- Statements are separated by a semicolon at the end of a line; api/src/migrate.ts runs them in order.

-- The studio dataset: one row per business object (client, provider, rate card, quote, …),
-- versioned for optimistic concurrency. Deleted rows stay as tombstones so other browsers learn
-- about the delete when they poll for changes.
create table if not exists studio_entities (
  kind text not null,
  id text not null,
  data jsonb not null,
  version integer not null default 1,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (kind, id)
);
create index if not exists studio_entities_updated_at on studio_entities (updated_at);

-- Client negotiations: the latest packet both sides see, plus every version ever stored.
create table if not exists shared_deals (
  id text primary key,
  packet jsonb not null,
  round integer not null,
  turn text not null,
  status text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists shared_deal_history (
  n bigint generated always as identity primary key,
  deal_id text not null references shared_deals (id) on delete cascade,
  by_party text not null,
  round integer not null,
  status text not null,
  packet jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists shared_deal_history_deal on shared_deal_history (deal_id, n);

-- Rate requests: the price sheet a provider fills in from a link, and their latest answers.
create table if not exists rate_requests (
  id text primary key,
  card_id text not null,
  provider_name text not null,
  title text not null,
  status text not null check (status in ('open', 'submitted', 'accepted', 'cancelled')),
  request jsonb not null,
  reply jsonb,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz
);
create index if not exists rate_requests_card on rate_requests (card_id, created_at desc);
