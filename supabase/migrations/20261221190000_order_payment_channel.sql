alter table public.pedidos add column if not exists payment_channel text;
alter table public.pedidos add constraint pedidos_payment_channel_check check (payment_channel is null or payment_channel in ('payment_link','web_checkout','bank_transfer','cash','other'));
comment on column public.pedidos.payment_channel is 'Payment collection route, independent of sales source and payment method';
