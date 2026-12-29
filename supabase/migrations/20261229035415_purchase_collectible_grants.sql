-- Grant the purchase gifts only when a new PV order is inserted. A retry with
-- the same request ID returns the existing order and never fires this trigger.
create function private.grant_purchase_collectibles() returns trigger
language plpgsql security definer set search_path = '' as $$
declare bags integer := 0; boxes integer := 0;
begin
  if new.payment_method <> 'pv' then return new; end if;

  case
    when new.product_id = 'caa14000-0000-4000-8000-000000000102' and new.pv_spent = 2000000 then bags := 1;
    when new.product_id = 'caa14000-0000-4000-8000-000000000103' and new.pv_spent = 3000000 then bags := 2;
    when new.product_id = 'caa14000-0000-4000-8000-000000000105' and new.pv_spent = 5000000 then bags := 3; boxes := 1;
    else return new;
  end case;

  update public.members
     set lucky_bag_count = lucky_bag_count + bags,
         treasure_box_count = treasure_box_count + boxes
   where id = new.member_id;
  insert into public.audits(action, actor, detail)
  values ('상품구매 보유품 지급', new.member_id::text,
    '주문 ' || new.id || ' · 복주머니 +' || bags || '개 · 보물상자 +' || boxes || '개');
  return new;
end $$;

create trigger purchase_collectible_grants
after insert on public.purchases
for each row execute function private.grant_purchase_collectibles();

revoke all on function private.grant_purchase_collectibles() from public, anon, authenticated;
