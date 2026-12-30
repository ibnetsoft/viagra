-- Keep a visible, auditable exception for administrator-completed orders.
alter table public.purchases
  add column shipping_forced boolean not null default false;

create or replace function private.require_registered_delivery_address() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.shipping_status='delivered'
     and btrim(coalesce(new.address,'')) in ('배송지 미등록','','()')
     and (not new.shipping_forced or not private.is_admin()) then
    raise exception '배송지를 등록한 뒤 배송완료 처리하세요.';
  end if;
  return new;
end $$;

create or replace function private.update_shipping(p_purchase uuid,p_status text,p_tracking text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_admin();
  if p_status not in ('pending','delivered') or length(p_tracking)>100 then
    raise exception '배송 정보를 확인하세요.';
  end if;
  update public.purchases
     set shipping_status=p_status, tracking=p_tracking,
         delivered_at=case when p_status='delivered' then now() else null end,
         shipping_forced=case when p_status='pending' then false else shipping_forced end
   where id=p_purchase;
  if not found then raise exception '주문을 찾을 수 없습니다.'; end if;
  insert into public.audits(action,actor,detail)
    values('배송 수정',auth.uid()::text,p_purchase||' · '||case when p_status='delivered' then '배송완료' else '미배송' end);
end $$;

create function private.force_update_shipping(p_purchase uuid,p_tracking text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_admin();
  if length(coalesce(p_tracking,''))>100 then raise exception '운송장 번호를 확인하세요.'; end if;
  update public.purchases
     set shipping_status='delivered', shipping_forced=true,
         tracking=coalesce(p_tracking,''), delivered_at=now()
   where id=p_purchase and shipping_status='pending';
  if not found then raise exception '미배송 주문을 찾을 수 없습니다.'; end if;
  insert into public.audits(action,actor,detail)
    values('배송 강제 완료',auth.uid()::text,p_purchase::text||' · 배송완료 강제 처리');
end $$;

create function public.force_update_shipping(p_purchase uuid,p_tracking text)
returns void language sql security invoker set search_path='' as $$
  select private.force_update_shipping(p_purchase,p_tracking)
$$;

revoke all on function private.force_update_shipping(uuid,text),
  public.force_update_shipping(uuid,text) from public,anon,authenticated;
grant execute on function private.force_update_shipping(uuid,text),
  public.force_update_shipping(uuid,text) to authenticated;
