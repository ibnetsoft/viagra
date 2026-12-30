-- A member may buy with PV before registering a delivery address.
-- Only orders that had no address inherit the first complete address saved later.
create function private.mark_unregistered_purchase_address() returns trigger
language plpgsql security invoker set search_path='' as $$
declare registered_postcode text; registered_address text;
begin
  if new.payment_method <> 'pv' then return new; end if;
  select postcode,address into registered_postcode,registered_address
    from public.members where id=new.member_id;
  if registered_postcode !~ '^[0-9]{5}$' or btrim(registered_address) = '' then
    new.address := '배송지 미등록';
  end if;
  return new;
end $$;

create trigger mark_unregistered_purchase_address
before insert on public.purchases for each row
execute function private.mark_unregistered_purchase_address();

create function private.fill_unregistered_purchase_addresses() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.postcode ~ '^[0-9]{5}$' and btrim(new.address) <> '' then
    update public.purchases
       set address='('||new.postcode||') '||btrim(new.address)||
         case when btrim(new.address_detail) <> '' then ' '||btrim(new.address_detail) else '' end
     where member_id=new.id and payment_method='pv' and shipping_status='pending'
       and address='배송지 미등록';
  end if;
  return new;
end $$;

create trigger fill_unregistered_purchase_addresses
after update of postcode,address,address_detail on public.members for each row
execute function private.fill_unregistered_purchase_addresses();

create function private.require_registered_delivery_address() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.shipping_status='delivered'
     and btrim(coalesce(new.address,'')) in ('배송지 미등록','','()') then
    raise exception '배송지를 등록한 뒤 배송완료 처리하세요.';
  end if;
  return new;
end $$;

create trigger require_registered_delivery_address
before update of shipping_status on public.purchases for each row
execute function private.require_registered_delivery_address();

revoke all on function private.mark_unregistered_purchase_address(),
  private.fill_unregistered_purchase_addresses(),
  private.require_registered_delivery_address() from public,anon,authenticated;
