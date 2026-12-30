-- The deployed Dec 29 checkout already offers own delivery with zone pricing.
-- Keep the existing two options and permit the third, without modifying orders.
alter table public.pedidos
  drop constraint if exists pedidos_fulfillment_method_check,
  add constraint pedidos_fulfillment_method_check
    check (fulfillment_method in ('pickup', 'app_delivery', 'delivery'));
