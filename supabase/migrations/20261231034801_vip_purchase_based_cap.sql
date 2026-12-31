-- Keep historical administrator credits and VIP limit entries in the ledger,
-- but derive a VIP's active payout ceiling only from the member's own PV buys.
alter table public.members add column purchase_bonus_limit bigint not null default 0
  check (purchase_bonus_limit >= 0);

update public.members m set purchase_bonus_limit =
  coalesce((select sum(p.pv)::bigint from public.purchases p
    where p.member_id=m.id and p.payment_method='pv'),0)
  * case when m.referral_cap_unlocked then 5 else 4 end / 2;

create function private.track_purchase_bonus_limit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.payment_method='pv' then
    update public.members m set purchase_bonus_limit=m.purchase_bonus_limit+
      case when m.referral_cap_unlocked then new.pv*5/2 else new.pv*2 end
    where m.id=new.member_id;
  end if;
  return new;
end $$;
create trigger purchase_bonus_limit_added after insert on public.purchases
for each row execute function private.track_purchase_bonus_limit();
revoke all on function private.track_purchase_bonus_limit() from public,anon,authenticated;

-- Legacy members may become VIP later. Their referral flag affects only the
-- VIP purchase ceiling; their original regular-plan limit remains unchanged.
create or replace function private.unlock_referral_cap(p_referrer uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.members m set
    referral_cap_unlocked=true,
    purchase_bonus_limit=m.purchase_bonus_limit+
      coalesce((select sum(p.pv)::bigint/2 from public.purchases p
        where p.member_id=m.id and p.payment_method='pv'),0),
    bonus_limit=case when m.reward_plan='tier_2026' then m.bonus_limit+
      coalesce((select sum(p.pv)::bigint/2 from public.purchases p
        where p.member_id=m.id and p.payment_method='pv'),0)
      else m.bonus_limit end
  where m.id=p_referrer and (m.reward_plan='tier_2026' or m.membership_tier='vip')
    and not m.referral_cap_unlocked
    and exists(select 1 from public.members c
      where c.referrer_id=m.id and c.role='member' and c.status='active'
      and exists(select 1 from public.purchases p
        where p.member_id=c.id and p.payment_method='pv'));
end $$;

do $$ declare vip record;
begin
  for vip in select id from public.members where membership_tier='vip' loop
    perform private.unlock_referral_cap(vip.id);
  end loop;
end $$;

-- Previous VIP payouts are retained. When VIP is removed they continue to
-- count against the ordinary limit, even if they already exceed it.
alter table public.members drop constraint members_check;
alter table public.members add constraint members_bonus_paid_check check (bonus_paid >= 0);

drop function public.set_member_vip(uuid,boolean,bigint);
drop function private.set_member_vip(uuid,boolean,bigint);
create function private.set_member_vip(p_member uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare target public.members%rowtype; next_tier text; total_paid bigint;
begin
  perform private.require_admin();
  if p_enabled is null then raise exception 'VIP 설정을 확인하세요.'; end if;
  select * into target from public.members where id=p_member for update;
  if not found or target.role<>'member' then
    raise exception '일반 회원만 VIP 자격을 설정할 수 있습니다.';
  end if;
  next_tier:=case when p_enabled then 'vip' else 'regular' end;
  if target.membership_tier=next_tier then return; end if;
  select coalesce(sum(paid),0)::bigint into total_paid
  from public.bonuses where member_id=p_member;
  update public.members set membership_tier=next_tier,
    bonus_paid=case when p_enabled then bonus_paid
      else greatest(bonus_paid,total_paid) end
  where id=p_member;
  if p_enabled then perform private.unlock_referral_cap(p_member); end if;
  insert into public.audits(action,actor,detail)
  values('회원 VIP 수당 자격 변경',auth.uid()::text,
    target.member_code||' · '||target.membership_tier||' → '||next_tier);
end $$;
create function public.set_member_vip(p_member uuid,p_enabled boolean) returns void
language sql security invoker set search_path='' as $$
  select private.set_member_vip(p_member,p_enabled)
$$;
revoke all on function private.set_member_vip(uuid,boolean),
  public.set_member_vip(uuid,boolean) from public,anon,authenticated;
grant execute on function private.set_member_vip(uuid,boolean),
  public.set_member_vip(uuid,boolean) to authenticated;

create or replace function private.award(p_member uuid,p_key text,p_kind text,p_gross bigint)
returns void language plpgsql security definer set search_path='' as $$
declare m public.members; actual bigint; total_paid bigint;
begin
  select * into m from public.members where id=p_member for update;
  if not found or m.role<>'member' or exists(
    select 1 from public.bonuses where member_id=p_member and event_key=p_key
  ) then return; end if;
  if m.status<>'active' then
    actual:=0;
  elsif m.membership_tier='vip' then
    select coalesce(sum(paid),0)::bigint into total_paid
    from public.bonuses where member_id=p_member;
    actual:=least(p_gross,greatest(0,m.purchase_bonus_limit-total_paid));
  elsif m.reward_plan='legacy' and p_kind in ('center','center_referral') then
    actual:=p_gross;
  else
    actual:=least(p_gross,greatest(0,m.bonus_limit-m.bonus_paid));
  end if;
  insert into public.bonuses(member_id,event_key,kind,gross,paid,expired,reason)
  values(p_member,p_key,p_kind,p_gross,actual,p_gross-actual,
    case when actual=p_gross then '' when m.status='suspended' then '회원 정지'
      else '지급 한도 초과' end);
  if m.membership_tier<>'vip' and
    (m.reward_plan='tier_2026' or p_kind not in ('center','center_referral')) then
    update public.members set bonus_paid=bonus_paid+actual where id=p_member;
  end if;
end $$;
revoke all on function private.award(uuid,text,text,bigint) from public,anon,authenticated;

-- Manual capacity cannot silently enlarge a purchase-only VIP ceiling.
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
  if not found or m.role<>'member' or m.status<>'active'
     or m.membership_tier='vip' then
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
