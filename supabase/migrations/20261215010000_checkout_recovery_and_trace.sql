begin;

-- Recovery state is attached to one canonical order. Existing order_id is
-- preserved; these fields make the automated sender claim-safe and observable.
alter table public.carritos_abandonados
  add column if not exists recovery_claim_token uuid,
  add column if not exists recovery_claimed_at timestamptz,
  add column if not exists recovery_attempts integer not null default 0,
  add column if not exists contacted_at timestamptz,
  add column if not exists last_contact_channel text,
  add column if not exists last_contact_error text,
  add column if not exists recovered_at timestamptz,
  add column if not exists recovery_delivery_status text not null default 'idle',
  add column if not exists recovery_delivery_key text,
  add column if not exists recovery_delivery_started_at timestamptz,
  add column if not exists recovery_delivery_message_id text,
  add column if not exists recovery_delivery_channel text;

alter table public.carritos_abandonados
  drop constraint if exists carritos_recovery_delivery_status_check;
alter table public.carritos_abandonados
  add constraint carritos_recovery_delivery_status_check
  check (recovery_delivery_status in ('idle','sending','sent'));

create index if not exists carritos_recovery_due_idx
  on public.carritos_abandonados (last_activity_at, recovery_claimed_at)
  where contactado = false and recuperado = false;
create index if not exists carritos_recovery_delivery_idx
  on public.carritos_abandonados (recovery_delivery_status, recovery_delivery_started_at)
  where contactado = false and recuperado = false;

-- Server-side checkout timeline. It intentionally stores stage metadata only;
-- never card data, access tokens, or full personal details.
create table if not exists public.checkout_stage_events (
  id uuid primary key default gen_random_uuid(),
  event_id text not null,
  business_unit_id uuid not null references public.business_units(id) on delete cascade,
  customer_id uuid references public.omnichannel_contacts(id) on delete set null,
  cart_id uuid references public.carritos_abandonados(id) on delete set null,
  order_id integer references public.pedidos(id) on delete set null,
  session_id text,
  stage text not null,
  outcome text not null default 'ok',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint checkout_stage_event_key unique (business_unit_id, event_id),
  constraint checkout_stage_outcome_check check (outcome in ('ok','failed','pending','cancelled','rejected'))
);

create index if not exists checkout_stage_events_created_idx
  on public.checkout_stage_events (business_unit_id, created_at desc);
create index if not exists checkout_stage_events_order_idx
  on public.checkout_stage_events (order_id, created_at desc)
  where order_id is not null;

alter table public.checkout_stage_events enable row level security;
revoke all on table public.checkout_stage_events from anon, authenticated;
grant all on table public.checkout_stage_events to service_role;

commit;
