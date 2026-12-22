insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('delivery-proofs','delivery-proofs',false,10485760,ARRAY['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create table public.delivery_couriers (
  phone text primary key check (phone ~ '^[0-9]{10,15}$'),
  display_name text not null,
  active boolean not null default false
);
create table public.delivery_intents (
  message_id text primary key,
  phone text not null references public.delivery_couriers(phone),
  pedido_id integer not null references public.pedidos(id),
  sent_at timestamptz not null
);
create index on public.delivery_intents(phone, sent_at);
create table public.delivery_proofs (
  message_id text primary key,
  pedido_id integer unique references public.pedidos(id),
  requested_order integer,
  phone text not null references public.delivery_couriers(phone),
  courier_name text not null,
  object_path text not null,
  sent_at timestamptz not null,
  outcome text not null check (outcome in ('delivered','review','already_delivered')),
  reason text,
  created_at timestamptz not null default now()
);
alter table public.delivery_couriers enable row level security;
alter table public.delivery_intents enable row level security;
alter table public.delivery_proofs enable row level security;
revoke all on public.delivery_couriers, public.delivery_intents, public.delivery_proofs from anon, authenticated;
grant all on public.delivery_couriers, public.delivery_intents, public.delivery_proofs to service_role;

create function public.confirm_whatsapp_delivery(
  p_phone text, p_message text, p_sent_at timestamptz, p_order integer, p_path text
) returns text language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_name text; v_order integer := p_order; v_count integer; v_status text; v_payment text;
  v_outcome text := 'review'; v_reason text := null; v_requested integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_phone, 0));
  select display_name into v_name from delivery_couriers where phone = p_phone and active;
  if not found then return 'unauthorized'; end if;
  if exists (select 1 from delivery_proofs where message_id = p_message) then return 'duplicate'; end if;
  if v_order is null then
    select count(distinct pedido_id), min(pedido_id) into v_count, v_order from delivery_intents
      where phone = p_phone and sent_at between p_sent_at - interval '15 minutes' and p_sent_at
      and not exists (select 1 from delivery_proofs d where d.pedido_id = delivery_intents.pedido_id);
    if v_count <> 1 then v_order := null; v_reason := 'missing_or_ambiguous_order'; end if;
  end if;
  v_requested := v_order;
  if v_order is not null then
    select estado, payment_status into v_status, v_payment from pedidos where id = v_order for update;
    if not found then v_order := null; v_reason := 'order_not_found';
    elsif lower(coalesce(v_status,'')) in ('completado','entregado','delivered') then
      v_outcome := 'already_delivered'; v_reason := 'already_delivered'; v_order := null;
    elsif lower(coalesce(v_status,'')) not in ('pagado','confirmado','despachado','enviado','procesando') or v_payment is distinct from 'paid' then
      v_reason := 'order_not_eligible'; v_order := null;
    elsif exists (select 1 from delivery_proofs where pedido_id = v_order) then
      v_outcome := 'already_delivered'; v_reason := 'duplicate_order'; v_order := null;
    else
      update pedidos set estado = 'Completado', updated_at = now() where id = v_order;
      insert into order_status_history(pedido_id,old_status,new_status,payment_status,notes)
        values (v_order,v_status,'Completado',v_payment,'Entrega confirmada por WhatsApp: ' || v_name);
      v_outcome := 'delivered';
    end if;
  end if;
  insert into delivery_proofs(message_id,pedido_id,requested_order,phone,courier_name,object_path,sent_at,outcome,reason)
    values(p_message,v_order,v_requested,p_phone,v_name,p_path,p_sent_at,v_outcome,v_reason);
  return v_outcome;
end $$;
revoke all on function public.confirm_whatsapp_delivery(text,text,timestamptz,integer,text) from public, anon, authenticated;
grant execute on function public.confirm_whatsapp_delivery(text,text,timestamptz,integer,text) to service_role;
