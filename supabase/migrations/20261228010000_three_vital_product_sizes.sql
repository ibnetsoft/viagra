-- Retire the old listing while keeping historical orders and their product FK.
update public.products set active=false
where id='caa14000-0000-4000-8000-000000000001';
update public.products set
 name=case pv_price when 1000000 then '활력단 75개' when 2000000 then '활력단 150개' else '활력단 225개' end,
 description=case pv_price when 1000000 then '활력단 75개 구성 · 등록된 배송지로 배송됩니다.'
   when 2000000 then '활력단 150개 구성 · 등록된 배송지로 배송됩니다.'
   else '활력단 225개 구성 · 등록된 배송지로 배송됩니다.' end
where id in ('caa14000-0000-4000-8000-000000000101',
             'caa14000-0000-4000-8000-000000000102',
             'caa14000-0000-4000-8000-000000000103');

-- The three current deposit sizes are available to all active members. The
-- reward plan remains fixed by signup cohort, so legacy caps do not change.
create or replace function private.credit_tier(p_member uuid,p_request uuid,p_note text,p_pv bigint) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.members; existing public.pv_topups; k text; amount bigint;
begin
 perform pg_advisory_xact_lock(870031);perform private.require_admin();
 if p_request is null or length(trim(coalesce(p_note,''))) not between 1 and 500 or p_pv is null or p_pv not in (1000000,2000000,3000000)
 then raise exception '상품구매 금액과 입금 확인 메모를 확인하세요.';end if;
 select * into m from public.members where id=p_member for update;
 if found and m.role<>'member' then raise exception '관리자는 구매할 수 없습니다.';end if;
 if not found then raise exception '충전할 수 없는 회원입니다.';end if;
 select * into existing from public.pv_topups where id=p_request;
 if found then
  if existing.member_id<>p_member or existing.pv<>p_pv then raise exception '이미 사용된 요청 번호입니다.';end if;
  return p_request;
 end if;
 if m.status<>'active' then raise exception '충전할 수 없는 회원입니다.';end if;
 if exists(select 1 from public.purchases where id=p_request) then raise exception '이미 사용된 요청 번호입니다.';end if;
 k:=case when exists(select 1 from public.pv_topups where member_id=p_member) then 'repeat' else 'initial' end;
 amount:=p_pv*11/10;
 insert into public.pv_topups(id,member_id,kind,cash,pv,note,created_by) values(p_request,p_member,k,amount,p_pv,trim(p_note),auth.uid());
 update public.members set pv=pv+p_pv where id=p_member;
 insert into public.audits(action,actor,detail) values('상품구매 PV 충전',auth.uid()::text,m.member_code||' · '||amount||'원 · '||p_pv||' PV · '||trim(p_note));
 return p_request;
end $$;

create or replace function private.buy_product(p_product uuid,p_request uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare p_member uuid:=auth.uid(); product public.products; old_order public.purchases; m public.members; k text; amount bigint; points bigint; cap bigint; parent uuid; i integer;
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
  select * into m from public.members where id=p_member for update;
  if found and m.role<>'member' then raise exception '관리자는 구매할 수 없습니다.'; end if;
  if not found or m.status<>'active' then raise exception '구매할 수 없는 회원입니다.'; end if;
  select * into product from public.products where id=p_product and active for share;
  if not found then raise exception '구매할 수 없는 상품입니다.'; end if;
  k:=case when exists(select 1 from public.purchases where member_id=p_member and payment_method='pv') then 'repeat' else 'initial' end;
  amount:=0; points:=case when k='repeat' then product.repeat_pv_price else product.pv_price end;
  if m.pv<points then raise exception '보유 PV가 부족합니다.'; end if;
  cap:=case when m.reward_plan='legacy' then 1500000 when m.referral_cap_unlocked then points*5/2 else points*2 end;
  insert into public.purchases(id,member_id,kind,cash,pv,cap_added,recipient,phone,address,note,created_by,payment_method,product_id,product_name,pv_spent)
  values(p_request,p_member,k,amount,points,cap,m.name,m.phone,'('||m.postcode||') '||m.address||' '||m.address_detail,'PV 상품 구매',auth.uid(),'pv',product.id,product.name,points);
  update public.members set pv=pv-points,bonus_limit=bonus_limit+cap where id=p_member;
  if k='initial' then
    if m.referrer_id is not null then
      perform private.unlock_referral_cap(m.referrer_id);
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
