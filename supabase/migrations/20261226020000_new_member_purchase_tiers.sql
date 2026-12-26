-- Preserve every existing member and ledger under the legacy plan. New signups
-- receive the three product-purchase tiers and a total payout cap.
alter table public.members add column reward_plan text not null default 'legacy'
  check (reward_plan in ('legacy','tier_2026'));
alter table public.members alter column reward_plan set default 'tier_2026';
alter table public.members add column referral_cap_unlocked boolean not null default false;

alter table public.products add column reward_plan text not null default 'legacy'
  check (reward_plan in ('legacy','tier_2026'));
insert into public.products(id,name,description,pv_price,repeat_pv_price,reward_plan) values
 ('caa14000-0000-4000-8000-000000000101','상품구매 100만 PV','100만 PV 상품 · 등록된 배송지로 배송됩니다.',1000000,1000000,'tier_2026'),
 ('caa14000-0000-4000-8000-000000000102','상품구매 200만 PV','200만 PV 상품 · 등록된 배송지로 배송됩니다.',2000000,2000000,'tier_2026'),
 ('caa14000-0000-4000-8000-000000000103','상품구매 300만 PV','300만 PV 상품 · 등록된 배송지로 배송됩니다.',3000000,3000000,'tier_2026');

alter table public.pv_topups drop constraint pv_topups_check;
alter table public.pv_topups add constraint pv_topups_check check (
  (kind='initial' and cash=370000 and pv=300000) or
  (kind='repeat' and cash=270000 and pv=200000) or
  (pv in (1000000,2000000,3000000) and cash=pv*11/10)
);
alter table public.purchases drop constraint purchases_payment_check;
alter table public.purchases add constraint purchases_payment_check check (
  (payment_method='cash' and pv_spent=0 and
    ((kind='initial' and cash=370000 and pv=300000 and cap_added=1500000) or
     (kind='repeat' and cash=270000 and pv=200000 and cap_added=1500000))) or
  (payment_method='pv' and cash=0 and pv_spent>0 and product_id is not null and pv>0 and
    (cap_added=1500000 or
     (pv in (1000000,2000000,3000000) and cap_added in (pv*2,pv*5/2))))
);

-- The existing three-argument RPC remains available only for legacy members.
create or replace function private.credit_purchase(p_member uuid,p_request uuid,p_note text) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.members; existing public.pv_topups; k text; amount bigint; points bigint;
begin
 perform pg_advisory_xact_lock(870031);perform private.require_admin();
 if p_request is null or length(trim(coalesce(p_note,''))) not between 1 and 500 then raise exception '입금 확인 메모를 입력하세요.';end if;
 select * into m from public.members where id=p_member for update;
 if not found then raise exception '충전할 수 없는 회원입니다.';end if;
 if m.role<>'member' then raise exception '관리자는 구매할 수 없습니다.';end if;
 if m.reward_plan<>'legacy' then raise exception '신규 회원은 상품 금액을 선택하세요.';end if;
 select * into existing from public.pv_topups where id=p_request;
 if found then
  if existing.member_id<>p_member then raise exception '다른 회원에게 사용된 요청 번호입니다.';end if;
  return p_request;
 end if;
 if m.status<>'active' then raise exception '충전할 수 없는 회원입니다.';end if;
 if exists(select 1 from public.purchases where id=p_request) then raise exception '이미 사용된 요청 번호입니다.';end if;
 k:=case when exists(select 1 from public.pv_topups where member_id=p_member) then 'repeat' else 'initial' end;
 amount:=case when k='initial' then 370000 else 270000 end;
 points:=case when k='initial' then 300000 else 200000 end;
 insert into public.pv_topups(id,member_id,kind,cash,pv,note,created_by) values(p_request,p_member,k,amount,points,trim(p_note),auth.uid());
 update public.members set pv=pv+points where id=p_member;
 insert into public.audits(action,actor,detail) values('PV 충전',auth.uid()::text,m.member_code||' · '||amount||'원 · '||points||' PV · '||trim(p_note));
 return p_request;
end $$;

create function private.credit_tier(p_member uuid,p_request uuid,p_note text,p_pv bigint) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.members; existing public.pv_topups; k text; amount bigint;
begin
 perform pg_advisory_xact_lock(870031);perform private.require_admin();
 if p_request is null or length(trim(coalesce(p_note,''))) not between 1 and 500 or p_pv is null or p_pv not in (1000000,2000000,3000000)
 then raise exception '상품구매 금액과 입금 확인 메모를 확인하세요.';end if;
 select * into m from public.members where id=p_member for update;
 if found and m.role<>'member' then raise exception '관리자는 구매할 수 없습니다.';end if;
 if not found or m.reward_plan<>'tier_2026' then raise exception '신규 회원 상품구매만 처리할 수 있습니다.';end if;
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
revoke all on function private.credit_tier(uuid,uuid,text,bigint) from public,anon,authenticated;
grant execute on function private.credit_tier(uuid,uuid,text,bigint) to authenticated;
create function public.credit_tier(p_member uuid,p_request uuid,p_note text,p_pv bigint) returns uuid
language sql security invoker set search_path='' as $$ select private.credit_tier(p_member,p_request,p_note,p_pv) $$;
revoke all on function public.credit_tier(uuid,uuid,text,bigint) from public,anon;
grant execute on function public.credit_tier(uuid,uuid,text,bigint) to authenticated;

-- Unlock once, when an active directly referred member first buys a product.
-- This adds 50% of all existing tier purchases without rewriting old bonuses.
create function private.unlock_referral_cap(p_referrer uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.members m set
   referral_cap_unlocked=true,
   bonus_limit=m.bonus_limit+coalesce((select sum(p.pv)/2 from public.purchases p where p.member_id=m.id and p.payment_method='pv'),0)
 where m.id=p_referrer and m.reward_plan='tier_2026' and not m.referral_cap_unlocked
   and exists(select 1 from public.members c where c.referrer_id=m.id and c.role='member' and c.status='active'
     and exists(select 1 from public.purchases p where p.member_id=c.id and p.payment_method='pv'));
end $$;
revoke all on function private.unlock_referral_cap(uuid) from public,anon,authenticated;

-- A purchased direct member may be moved by an administrator or reactivated.
create function private.on_referral_qualification() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.role='member' and new.status='active' and new.referrer_id is not null
   and exists(select 1 from public.purchases p where p.member_id=new.id and p.payment_method='pv') then
   perform private.unlock_referral_cap(new.referrer_id);
 end if;
 return new;
end $$;
create trigger referral_qualification_changed after update of referrer_id,status on public.members
for each row execute function private.on_referral_qualification();
revoke all on function private.on_referral_qualification() from public,anon,authenticated;

create or replace function private.award(p_member uuid,p_key text,p_kind text,p_gross bigint) returns void
language plpgsql security definer set search_path='' as $$
declare m public.members; actual bigint;
begin
  select * into m from public.members where id=p_member for update;
  if not found or m.role<>'member' or exists(select 1 from public.bonuses where member_id=p_member and event_key=p_key) then return; end if;
  actual := case when m.status='active' then
    case when m.reward_plan='legacy' and p_kind in ('center','center_referral') then p_gross
    else least(p_gross,greatest(0,m.bonus_limit-m.bonus_paid)) end else 0 end;
  insert into public.bonuses(member_id,event_key,kind,gross,paid,expired,reason)
  values(p_member,p_key,p_kind,p_gross,actual,p_gross-actual,
    case when actual=p_gross then '' when m.status='suspended' then '회원 정지' else '지급 한도 초과' end);
  if m.reward_plan='tier_2026' or p_kind not in ('center','center_referral') then
    update public.members set bonus_paid=bonus_paid+actual where id=p_member;
  end if;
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
  select * into product from public.products where id=p_product and active and reward_plan=m.reward_plan for share;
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
