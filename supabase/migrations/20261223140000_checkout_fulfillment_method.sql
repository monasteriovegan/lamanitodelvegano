alter table public.pedidos add column if not exists fulfillment_method text
  check (fulfillment_method in ('pickup','app_delivery'));
