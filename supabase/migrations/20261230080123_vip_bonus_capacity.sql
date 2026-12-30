-- VIP uses an administrator-set total payout ceiling while enabled.
-- Its payout counter stays separate from purchase-based capacity so the
-- previous regular-member limit is preserved if VIP is later disabled.
alter table public.members
  add column vip_bonus_limit bigint not null default 0
    check (vip_bonus_limit between 0 and 1000000000000),
  add column vip_bonus_paid bigint not null default 0
    check (vip_bonus_paid >= 0 and vip_bonus_paid <= vip_bonus_limit);

-- Preserve the usable ceiling of members who were already marked VIP.
update public.members m set vip_bonus_limit = greatest(m.bonus_limit,
  coalesce((select sum(b.paid) from public.bonuses b where b.member_id = m.id),0))
where m.membership_tier = 'vip';

drop function public.set_member_tier(uuid,text);
drop function private.set_member_tier(uuid,text);

create function private.set_member_vip(p_member uuid, p_enabled boolean, p_limit bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare target public.members%rowtype; next_tier text; total_paid bigint;
begin
  perform private.require_admin();
  if p_enabled is null or p_limit is null or p_limit < 0 or p_limit > 1000000000000
     or (p_enabled and p_limit = 0) then
    raise exception 'VIP 수당 한도를 확인하세요.';
  end if;
  select * into target from public.members where id = p_member for update;
  if not found or target.role <> 'member' then
    raise exception '일반 회원만 VIP 자격을 설정할 수 있습니다.';
  end if;
  if p_limit < target.vip_bonus_paid then
    raise exception '이미 지급된 VIP 수당보다 한도를 낮출 수 없습니다.';
  end if;
  select coalesce(sum(paid),0)::bigint into total_paid
  from public.bonuses where member_id = p_member;
  if p_enabled and p_limit < total_paid then
    raise exception '지금까지 지급된 총수당보다 VIP 한도를 낮출 수 없습니다.';
  end if;
  next_tier := case when p_enabled then 'vip' else 'regular' end;
  if target.membership_tier = next_tier and target.vip_bonus_limit = p_limit then return; end if;
  update public.members set membership_tier = next_tier, vip_bonus_limit = p_limit
  where id = p_member;
  insert into public.audits(action, actor, detail)
  values ('회원 VIP 수당 자격 변경', auth.uid()::text,
    target.member_code || ' · ' || target.membership_tier || ' → ' || next_tier ||
    ' · VIP 한도 ' || target.vip_bonus_limit || ' → ' || p_limit);
end $$;

create function public.set_member_vip(p_member uuid, p_enabled boolean, p_limit bigint)
returns void language sql security invoker set search_path = '' as $$
  select private.set_member_vip(p_member, p_enabled, p_limit)
$$;
revoke all on function private.set_member_vip(uuid,boolean,bigint),
  public.set_member_vip(uuid,boolean,bigint) from public,anon,authenticated;
grant execute on function private.set_member_vip(uuid,boolean,bigint),
  public.set_member_vip(uuid,boolean,bigint) to authenticated;

-- A VIP's configured ceiling replaces the purchase-based ceiling while VIP
-- is enabled. All historical paid bonuses count toward that total.
create or replace function private.award(p_member uuid,p_key text,p_kind text,p_gross bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.members; actual bigint; total_paid bigint;
begin
  select * into m from public.members where id = p_member for update;
  if not found or m.role <> 'member' or exists(
    select 1 from public.bonuses where member_id = p_member and event_key = p_key
  ) then return; end if;
  if m.status <> 'active' then
    actual := 0;
  elsif m.membership_tier = 'vip' then
    select coalesce(sum(paid),0)::bigint into total_paid
    from public.bonuses where member_id = p_member;
    actual := least(p_gross, greatest(0, m.vip_bonus_limit - total_paid));
  elsif m.reward_plan = 'legacy' and p_kind in ('center','center_referral') then
    actual := p_gross;
  else
    actual := least(p_gross, greatest(0, m.bonus_limit - m.bonus_paid));
  end if;
  insert into public.bonuses(member_id,event_key,kind,gross,paid,expired,reason)
  values(p_member,p_key,p_kind,p_gross,actual,p_gross-actual,
    case when actual = p_gross then '' when m.status = 'suspended' then '회원 정지'
      else '지급 한도 초과' end);
  if m.membership_tier = 'vip' then
    update public.members set vip_bonus_paid = vip_bonus_paid + actual where id = p_member;
  elsif m.reward_plan = 'tier_2026' or p_kind not in ('center','center_referral') then
    update public.members set bonus_paid = bonus_paid + actual where id = p_member;
  end if;
end $$;
revoke all on function private.award(uuid,text,text,bigint) from public,anon,authenticated;
