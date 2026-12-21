create or replace function public.admin_set_payment_channel_v1(p_id integer,p_channel text,p_actor text)
returns void language plpgsql security invoker set search_path=public as $$
declare old_channel text;
begin
 if p_channel is not null and p_channel not in ('payment_link','web_checkout','bank_transfer','cash','other') then raise exception 'invalid_payment_channel'; end if;
 select payment_channel into old_channel from pedidos where id=p_id for update;
 if not found then raise exception 'order_not_found'; end if;
 if old_channel is not distinct from p_channel then return; end if;
 update pedidos set payment_channel=p_channel,updated_at=now() where id=p_id;
 insert into order_change_log(pedido_id,actor,summary,before_snapshot,after_snapshot)
 values(p_id,coalesce(p_actor,'admin'),'Actualización de vía de pago',jsonb_build_object('payment_channel',old_channel),jsonb_build_object('payment_channel',p_channel));
end $$;
revoke all on function public.admin_set_payment_channel_v1(integer,text,text) from public,anon,authenticated;
grant execute on function public.admin_set_payment_channel_v1(integer,text,text) to service_role;
