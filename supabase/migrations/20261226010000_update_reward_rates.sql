-- New purchases use direct referral 10% once and repeat-purchase sponsor
-- rewards of 1% through ten generations. Existing bonus rows stay unchanged.
create or replace function private.buy_product(p_product uuid,p_request uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare p_member uuid:=auth.uid(); product public.products; old_order public.purchases; m public.members; k text; amount bigint; points bigint; parent uuid; i integer;
begin
  perform pg_advisory_xact_lock(870031);
  if p_member is null or not exists(select 1 from public.members where id=p_member and status='active') then raise exception '로그인이 필요합니다.' using errcode='42501'; end if;
  perform private.close_due((now() at time zone 'Asia/Seoul')::date-1);
  if p_request is null or p_product is null then raise exception '상품과 요청 번호를 확인하세요.'; end if;
  select * into old_order from public.purchases where id=p_request;
  if found then
    if old_order.member_id<>p_member or old_order.product_id is distinct from p_product or old_order.payment_method<>'pv' then raise exception '이미 사용된 요청 번호입니다.'; end if;
    return p_request;
  end if;
  if exists(select 1 from public.pv_topups where id=p_request) then raise exception '이미 사용된 요청 번호입니다.'; end if;
  select * into product from public.products where id=p_product and active for share;
  if not found then raise exception '구매할 수 없는 상품입니다.'; end if;
  select * into m from public.members where id=p_member for update;
  if not found or m.status<>'active' then raise exception '충전할 수 없는 회원입니다.'; end if;
  k:=case when exists(select 1 from public.purchases where member_id=p_member and payment_method='pv') then 'repeat' else 'initial' end;
  amount:=0; points:=case when k='repeat' then product.repeat_pv_price else product.pv_price end;
  if m.pv<points then raise exception '보유 PV가 부족합니다.'; end if;
  insert into public.purchases(id,member_id,kind,cash,pv,cap_added,recipient,phone,address,note,created_by,payment_method,product_id,product_name,pv_spent)
  values(p_request,p_member,k,amount,points,1500000,m.name,m.phone,'('||m.postcode||') '||m.address||' '||m.address_detail,'PV 상품 구매',auth.uid(),'pv',product.id,product.name,points);
  update public.members set pv=pv-points,bonus_limit=bonus_limit+1500000 where id=p_member;
  if k='initial' then
    if m.referrer_id is not null then
      perform private.award(m.referrer_id,p_request||':referral','referral1',points/10);
    end if;
  else
    parent:=m.sponsor_id;
    for i in 1..10 loop
      exit when parent is null;
      perform private.award(parent,p_request||':rollup','rollup',points/100);
      select sponsor_id into parent from public.members where id=parent;
    end loop;
  end if;
  insert into private.center_sales(purchase_id,center_id,center_name,owner_id,referrer_id,pv,day)
  select p_request,c.id,c.name,c.owner_id,r.id,points,(now() at time zone 'Asia/Seoul')::date
  from public.centers c join public.members o on o.id=c.owner_id and o.role='member'
  left join public.members r on r.id=o.referrer_id and r.role='member'
  where c.id=m.center_id;
  insert into public.audits(action,actor,detail) values('PV 상품 구매',auth.uid()::text,m.member_code||' · '||product.name||' · '||points||' PV · 주문 '||p_request);
  return p_request;
end $$;

-- Center rewards are settled by Korean sales day. Keep the old 3%/2% split
-- for any earlier day that has not closed yet; use 4%/1% from this day onward.
create or replace function private.settle_centers(p_day date) returns void
language plpgsql security definer set search_path='' as $$
declare s record; center_rate integer; referral_rate integer;
begin
 center_rate:=case when p_day>=date '2026-12-26' then 4 else 3 end;
 referral_rate:=case when p_day>=date '2026-12-26' then 1 else 2 end;
 for s in select center_id,owner_id,sum(pv)::bigint pv from private.center_sales where day=p_day group by center_id,owner_id loop
  perform private.award(s.owner_id,'center:'||p_day||':'||s.center_id,'center',s.pv*center_rate/100);
 end loop;
 for s in select center_id,owner_id,referrer_id,max(center_name) center_name,sum(pv)::bigint pv from private.center_sales where day=p_day group by center_id,owner_id,referrer_id loop
  if s.referrer_id is null then
   insert into public.center_referral_unpaid(day,center_id,center_name,owner_id,sales_pv,amount)
   values(p_day,s.center_id,s.center_name,s.owner_id,s.pv,s.pv*referral_rate/100) on conflict do nothing;
  else
   perform private.award(s.referrer_id,'center-referral:'||p_day||':'||s.center_id||':'||s.owner_id,'center_referral',s.pv*referral_rate/100);
  end if;
 end loop;
end $$;
revoke all on function private.settle_centers(date) from public,anon,authenticated;
