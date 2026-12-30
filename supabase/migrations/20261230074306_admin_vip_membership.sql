-- Membership is separate from the sales-based grade and financial reward plan.
alter table public.members add column membership_tier text not null default 'regular'
  check (membership_tier in ('regular', 'vip'));

create function private.set_member_tier(p_member uuid, p_tier text)
returns void language plpgsql security definer set search_path = '' as $$
declare target public.members%rowtype;
begin
  perform private.require_admin();
  if p_tier is null or p_tier not in ('regular', 'vip') then
    raise exception '회원 등급을 확인하세요.';
  end if;
  select * into target from public.members where id = p_member for update;
  if not found or target.role <> 'member' then
    raise exception '일반 회원만 VIP 등급을 변경할 수 있습니다.';
  end if;
  if target.membership_tier = p_tier then return; end if;
  update public.members set membership_tier = p_tier where id = p_member;
  insert into public.audits(action, actor, detail)
  values ('회원 VIP 등급 변경', auth.uid()::text,
    target.member_code || ' · ' || target.membership_tier || ' → ' || p_tier);
end $$;

create function public.set_member_tier(p_member uuid, p_tier text)
returns void language sql security invoker set search_path = '' as $$
  select private.set_member_tier(p_member, p_tier)
$$;

revoke all on function private.set_member_tier(uuid,text), public.set_member_tier(uuid,text)
  from public, anon, authenticated;
grant execute on function private.set_member_tier(uuid,text), public.set_member_tier(uuid,text)
  to authenticated;
