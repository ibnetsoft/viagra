-- VIP remains a historical display label. Every member now draws bonuses
-- from one total: purchase capacity plus administrator capacity credits.
-- Bring previously paid VIP bonuses into the shared payout counter first.
update public.members m set bonus_paid=greatest(m.bonus_paid,
  coalesce((select sum(b.paid)::bigint from public.bonuses b
    where b.member_id=m.id),0))
where m.membership_tier='vip';

drop function public.set_member_vip(uuid,boolean);
drop function private.set_member_vip(uuid,boolean);

create or replace function private.award(p_member uuid,p_key text,p_kind text,p_gross bigint)
returns void language plpgsql security definer set search_path='' as $$
declare m public.members; actual bigint;
begin
  select * into m from public.members where id=p_member for update;
  if not found or m.role<>'member' or exists(
    select 1 from public.bonuses where member_id=p_member and event_key=p_key
  ) then return; end if;
  if m.status<>'active' then
    actual:=0;
  elsif m.reward_plan='legacy' and p_kind in ('center','center_referral') then
    actual:=p_gross;
  else
    actual:=least(p_gross,greatest(0,m.bonus_limit-m.bonus_paid));
  end if;
  insert into public.bonuses(member_id,event_key,kind,gross,paid,expired,reason)
  values(p_member,p_key,p_kind,p_gross,actual,p_gross-actual,
    case when actual=p_gross then '' when m.status='suspended' then '회원 정지'
      else '지급 한도 초과' end);
  if m.reward_plan='tier_2026' or p_kind not in ('center','center_referral') then
    update public.members set bonus_paid=bonus_paid+actual where id=p_member;
  end if;
end $$;
revoke all on function private.award(uuid,text,text,bigint) from public,anon,authenticated;

-- The same idempotent credit operation is available for VIP-labeled members.
create or replace function private.credit_bonus_cap(p_member uuid,p_request uuid,p_amount bigint,p_note text) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.members; existing public.bonus_cap_credits;
begin
  perform pg_advisory_xact_lock(870031);
  perform private.require_admin();
  if p_request is null or p_member is null or p_amount is null
     or p_amount not between 1 and 1000000000000
     or length(trim(coalesce(p_note,''))) not between 1 and 500 then
    raise exception '회원, 추가 금액과 처리 메모를 확인하세요.';
  end if;
  select * into existing from public.bonus_cap_credits where id=p_request;
  if found then
    if existing.member_id<>p_member or existing.amount<>p_amount
       or existing.note<>trim(p_note) then
      raise exception '이미 사용된 요청 번호입니다.';
    end if;
    return p_request;
  end if;
  select * into m from public.members where id=p_member for update;
  if not found or m.role<>'member' or m.status<>'active' then
    raise exception '한도를 추가할 수 없는 회원입니다.';
  end if;
  update public.members set bonus_limit=bonus_limit+p_amount where id=p_member;
  insert into public.bonus_cap_credits(id,member_id,amount,note,created_by)
    values(p_request,p_member,p_amount,trim(p_note),auth.uid());
  insert into public.audits(action,actor,detail)
    values('보너스 한도 추가',auth.uid()::text,
      m.member_code||' · +'||p_amount||'원 · '||trim(p_note));
  return p_request;
end $$;
revoke all on function private.credit_bonus_cap(uuid,uuid,bigint,text)
  from public,anon,authenticated;
grant execute on function private.credit_bonus_cap(uuid,uuid,bigint,text)
  to authenticated;
