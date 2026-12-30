-- One bonus won converts to one PV and back, with no fee. Payout-cap usage is
-- unchanged; the swap ledger affects only spendable bonus funds.
create table public.member_swaps (
  id uuid primary key,
  member_id uuid not null references public.members(id),
  direction text not null check (direction in ('bonus_to_pv','pv_to_bonus')),
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index member_swaps_member_idx on public.member_swaps(member_id,created_at desc);
alter table public.member_swaps enable row level security;
create policy member_swaps_read on public.member_swaps for select to authenticated
  using (member_id=(select auth.uid()) or (select private.is_admin()));
revoke all on public.member_swaps from public,anon,authenticated;
grant select on public.member_swaps to authenticated;
grant all on public.member_swaps to service_role;

create or replace function private.withdrawal_available(p_member uuid) returns bigint
language sql stable security definer set search_path='' as $$
  select greatest(0,
    coalesce((select sum(paid) from public.bonuses where member_id=p_member),0)
    + coalesce((select sum(amount) from public.member_transfers
      where recipient_id=p_member and asset='bonus'),0)
    - coalesce((select sum(amount) from public.member_transfers
      where sender_id=p_member and asset='bonus'),0)
    + coalesce((select sum(amount) from public.member_swaps
      where member_id=p_member and direction='pv_to_bonus'),0)
    - coalesce((select sum(amount) from public.member_swaps
      where member_id=p_member and direction='bonus_to_pv'),0)
    - coalesce((select sum(amount) from public.withdrawals
      where member_id=p_member and status in ('pending','approved')),0)
  )::bigint
$$;

create function private.swap_member_assets(p_request uuid,p_direction text,p_amount bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); member_row public.members; existing public.member_swaps;
begin
  if me is null then raise exception '로그인이 필요합니다.' using errcode='42501'; end if;
  if p_request is null or p_direction is null or p_direction not in ('bonus_to_pv','pv_to_bonus')
    or p_amount is null or p_amount<=0 then raise exception '전환 내용을 확인하세요.'; end if;
  select * into member_row from public.members where id=me and role='member' and status='active' for update;
  if not found then raise exception '전환할 수 없는 회원입니다.' using errcode='42501'; end if;
  select * into existing from public.member_swaps where id=p_request;
  if found then
    if existing.member_id=me and existing.direction=p_direction and existing.amount=p_amount then return p_request; end if;
    raise exception '이미 사용된 요청 번호입니다.';
  end if;
  if p_direction='bonus_to_pv' then
    if p_amount>private.withdrawal_available(me) then raise exception '전환 가능한 보너스가 부족합니다.'; end if;
    update public.members set pv=pv+p_amount where id=me;
  else
    if p_amount>member_row.pv then raise exception '전환 가능한 PV가 부족합니다.'; end if;
    update public.members set pv=pv-p_amount where id=me;
  end if;
  insert into public.member_swaps(id,member_id,direction,amount)
  values(p_request,me,p_direction,p_amount);
  insert into public.audits(action,actor,detail)
  values('보너스·PV 전환',me::text,member_row.member_code||' · '||p_direction||' · '||p_amount);
  return p_request;
end $$;
create function public.swap_member_assets(p_request uuid,p_direction text,p_amount bigint)
returns uuid language sql security invoker set search_path='' as $$
  select private.swap_member_assets(p_request,p_direction,p_amount)
$$;
revoke all on function private.swap_member_assets(uuid,text,bigint),public.swap_member_assets(uuid,text,bigint)
  from public,anon,authenticated;
grant execute on function private.swap_member_assets(uuid,text,bigint),public.swap_member_assets(uuid,text,bigint)
  to authenticated;

create or replace function public.admin_workspace_data() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare profile public.members;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다.' using errcode = '42501'; end if;
  select * into profile from public.members where id = auth.uid();
  if not found then return null; end if;
  if profile.role <> 'admin' or profile.status <> 'active' then
    return jsonb_build_object('profile',to_jsonb(profile));
  end if;
  return jsonb_build_object(
    'profile', to_jsonb(profile),
    'members', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc, m.id)
      from public.members m), '[]'::jsonb),
    'purchases', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id)
      from public.purchases p where p.payment_method = 'pv'), '[]'::jsonb),
    'bonuses', coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id)
      from public.bonuses b), '[]'::jsonb),
    'audits', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc, a.id)
      from (select * from public.audits order by created_at desc, id limit 100) a), '[]'::jsonb),
    'centers', coalesce((select jsonb_agg(to_jsonb(c) order by c.id)
      from public.centers c where c.deleted_at is null), '[]'::jsonb),
    'topups', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id)
      from public.pv_topups t), '[]'::jsonb),
    'bonusCapCredits', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc, c.id)
      from public.bonus_cap_credits c), '[]'::jsonb),
    'centerUnpaid', coalesce((select jsonb_agg(to_jsonb(u) order by u.created_at desc, u.id)
      from public.center_referral_unpaid u), '[]'::jsonb),
    'withdrawals', coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at desc, w.id)
      from public.withdrawals w), '[]'::jsonb),
    'depositRequests', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc, d.id)
      from public.deposit_requests d), '[]'::jsonb),
    'memberTransfers', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id)
      from public.member_transfers t), '[]'::jsonb),
    'memberSwaps', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc, s.id)
      from public.member_swaps s), '[]'::jsonb),
    'centerStats', public.admin_center_stats(),
    'topupReportFrom', (select topup_report_from from public.admin_reporting_settings where id = 1),
    'bonusReportFrom', (select bonus_report_from from public.admin_reporting_settings where id = 1)
  );
end $$;

create or replace function public.member_page_data(p_section text) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare profile public.members;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다.' using errcode = '42501'; end if;
  if p_section is null or p_section not in
    ('home','bonuses','orders','profile','products','organization','notifications') then
    raise exception '화면을 확인하세요.';
  end if;
  select * into profile from public.members where id = auth.uid();
  if not found then return null; end if;
  if profile.role <> 'member' or profile.status <> 'active' then
    return jsonb_build_object('member',to_jsonb(profile));
  end if;
  return jsonb_build_object(
    'member', to_jsonb(profile) || jsonb_build_object('grade',
      case when p_section in ('home','profile') then public.my_grade() else null end),
    'purchases', case
      when p_section = 'home' then coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id)
        from (select * from public.purchases where member_id = profile.id and payment_method = 'pv'
          order by created_at desc, id limit 1) p), '[]'::jsonb)
      when p_section = 'orders' then coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id)
        from public.purchases p where p.member_id = profile.id and p.payment_method = 'pv'), '[]'::jsonb)
      else '[]'::jsonb end,
    'purchaseCount', case when p_section in ('home','products') then
      (select count(*) from public.purchases p where p.member_id = profile.id and p.payment_method = 'pv')
      else null end,
    'bonuses', case when p_section = 'bonuses' then coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id)
      from public.bonuses b where b.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'withdrawals', case when p_section in ('bonuses','profile') then coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at desc, w.id)
      from public.withdrawals w where w.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'depositRequests', case when p_section = 'bonuses' then coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc, d.id)
      from public.deposit_requests d where d.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'memberTransfers', case when p_section = 'bonuses' then coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id)
      from public.member_transfers t where t.sender_id = profile.id or t.recipient_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'memberSwaps', case when p_section = 'bonuses' then coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc, s.id)
      from public.member_swaps s where s.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'products', case when p_section = 'products' then coalesce((select jsonb_agg(to_jsonb(p) order by p.pv_price)
      from public.products p where p.active), '[]'::jsonb) else '[]'::jsonb end,
    'totalPaid', case when p_section = 'home' then
      (select coalesce(sum(b.paid),0) from public.bonuses b where b.member_id = profile.id)
      else null end,
    'centerName', case when p_section = 'profile' then
      (select c.name from public.centers c where c.id = profile.center_id)
      else null end,
    'referrerName', case when p_section = 'profile' then public.my_referrer_name()
      else null end
  );
end $$;
