-- Add the 500,000 PV purchase option for a confirmed 550,000 KRW deposit.
insert into public.products(id,name,description,pv_price,repeat_pv_price,reward_plan) values
 ('caa14000-0000-4000-8000-000000000106','활력단 38개',
  '활력단 38개 구성 · 등록된 배송지로 배송됩니다.',500000,500000,'tier_2026');

alter table public.pv_topups drop constraint pv_topups_check;
alter table public.pv_topups add constraint pv_topups_check check (
  (kind='initial' and cash=370000 and pv=300000) or
  (kind='repeat' and cash=270000 and pv=200000) or
  (pv in (500000,1000000,2000000,3000000,5000000) and cash=pv*11/10)
);

alter table public.purchases drop constraint purchases_payment_check;
alter table public.purchases add constraint purchases_payment_check check (
  (payment_method='cash' and pv_spent=0 and
    ((kind='initial' and cash=370000 and pv=300000 and cap_added=1500000) or
     (kind='repeat' and cash=270000 and pv=200000 and cap_added=1500000))) or
  (payment_method='pv' and cash=0 and pv_spent>0 and product_id is not null and pv>0 and
    (cap_added=1500000 or
     (pv in (500000,1000000,2000000,3000000,5000000) and cap_added in (pv*2,pv*5/2))))
);

create or replace function private.credit_tier(p_member uuid,p_request uuid,p_note text,p_pv bigint) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.members; existing public.pv_topups; k text; amount bigint;
begin
 perform pg_advisory_xact_lock(870031);perform private.require_admin();
 if p_request is null or length(trim(coalesce(p_note,''))) not between 1 and 500 or p_pv is null or p_pv not in (500000,1000000,2000000,3000000,5000000)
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

