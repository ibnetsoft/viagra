-- Admin-issued bonus capacity is separate from deposits, PV purchases, and payouts.
create table public.bonus_cap_credits (
  id uuid primary key,
  member_id uuid not null references public.members(id),
  amount bigint not null check (amount between 1 and 1000000000000),
  note text not null check (length(trim(note)) between 1 and 500),
  created_by uuid not null references public.members(id),
  created_at timestamptz not null default now()
);
create index bonus_cap_credits_member_idx on public.bonus_cap_credits(member_id,created_at desc);
alter table public.bonus_cap_credits enable row level security;
revoke all on public.bonus_cap_credits from public,anon,authenticated;
grant select on public.bonus_cap_credits to authenticated;
create policy bonus_cap_credits_admin_read on public.bonus_cap_credits
  for select to authenticated using ((select private.is_admin()));

create function private.credit_bonus_cap(p_member uuid,p_request uuid,p_amount bigint,p_note text) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.members; existing public.bonus_cap_credits;
begin
  perform pg_advisory_xact_lock(870031);
  perform private.require_admin();
  if p_request is null or p_member is null or p_amount is null or p_amount not between 1 and 1000000000000
     or length(trim(coalesce(p_note,''))) not between 1 and 500 then
    raise exception '회원, 추가 금액과 처리 메모를 확인하세요.';
  end if;
  select * into existing from public.bonus_cap_credits where id=p_request;
  if found then
    if existing.member_id<>p_member or existing.amount<>p_amount or existing.note<>trim(p_note) then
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
    values('보너스 한도 추가',auth.uid()::text,m.member_code||' · +'||p_amount||'원 · '||trim(p_note));
  return p_request;
end $$;

create function public.credit_bonus_cap(p_member uuid,p_request uuid,p_amount bigint,p_note text) returns uuid
language sql security invoker set search_path='' as $$
  select private.credit_bonus_cap(p_member,p_request,p_amount,p_note)
$$;
revoke all on function private.credit_bonus_cap(uuid,uuid,bigint,text),
  public.credit_bonus_cap(uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function private.credit_bonus_cap(uuid,uuid,bigint,text),
  public.credit_bonus_cap(uuid,uuid,bigint,text) to authenticated;
