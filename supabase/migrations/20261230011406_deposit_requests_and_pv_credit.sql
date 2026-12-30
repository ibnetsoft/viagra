-- Member-reported bank deposits are requests, not credited PV. An admin
-- compares them with the company bank statement before approving.
create table public.deposit_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id),
  depositor_name text not null check (length(trim(depositor_name)) between 1 and 80),
  cash bigint not null check (cash in (550000,1100000,2200000,3300000,5500000)),
  pv bigint generated always as (cash * 10 / 11) stored,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text not null default '',
  processed_by uuid references public.members(id),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  check (status = 'pending' or (processed_by is not null and processed_at is not null))
);
create index deposit_requests_member_idx on public.deposit_requests(member_id, created_at desc);
create index deposit_requests_status_idx on public.deposit_requests(status, created_at desc);
create index deposit_requests_processed_by_idx on public.deposit_requests(processed_by)
  where processed_by is not null;
create unique index deposit_requests_pending_duplicate_idx on public.deposit_requests(member_id, depositor_name, cash)
  where status = 'pending';
alter table public.deposit_requests enable row level security;
create policy deposit_requests_read on public.deposit_requests for select to authenticated
  using (member_id = (select auth.uid()) or (select private.is_admin()));
revoke all on public.deposit_requests from public, anon, authenticated;
grant select on public.deposit_requests to authenticated;
grant all on public.deposit_requests to service_role;

create function private.request_deposit(p_depositor_name text, p_cash bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare requester uuid := auth.uid(); created uuid;
begin
  if requester is null or not exists (
    select 1 from public.members where id = requester and role = 'member' and status = 'active'
  ) then raise exception '로그인이 필요합니다.' using errcode = '42501'; end if;
  if p_depositor_name is null or length(trim(p_depositor_name)) not between 1 and 80 then
    raise exception '입금자명을 확인하세요.';
  end if;
  if p_cash is null or p_cash not in (550000,1100000,2200000,3300000,5500000) then
    raise exception '신청 가능한 입금액을 확인하세요.';
  end if;
  insert into public.deposit_requests(member_id,depositor_name,cash)
  values(requester,trim(p_depositor_name),p_cash) returning id into created;
  insert into public.audits(action,actor,detail)
  values('입금 신청',requester::text,trim(p_depositor_name)||' · '||p_cash||'원');
  return created;
end $$;
create function public.request_deposit(p_depositor_name text, p_cash bigint) returns uuid
language sql security invoker set search_path = '' as $$
  select private.request_deposit(p_depositor_name,p_cash)
$$;

create function private.process_deposit(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare request public.deposit_requests;
begin
  perform private.require_admin();
  if p_status not in ('approved','rejected') then raise exception '처리 상태를 확인하세요.'; end if;
  select * into request from public.deposit_requests where id = p_id for update;
  if not found then raise exception '입금 신청을 찾을 수 없습니다.'; end if;
  if request.status <> 'pending' then raise exception '이미 처리된 입금 신청입니다.'; end if;
  if p_status = 'approved' then
    perform private.credit_tier(request.member_id,request.id,
      '입금자 '||request.depositor_name||' · 통장 입금 확인',request.pv);
  end if;
  update public.deposit_requests set status=p_status,
    admin_note=left(trim(coalesce(p_note,'')),500),processed_by=auth.uid(),processed_at=now()
    where id=p_id;
  insert into public.audits(action,actor,detail)
  values(case when p_status='approved' then '입금 승인' else '입금 반려' end,
    auth.uid()::text,request.id||' · '||request.depositor_name||' · '||request.cash||'원');
end $$;
create function public.process_deposit(p_id uuid, p_status text, p_note text default '') returns void
language sql security invoker set search_path = '' as $$
  select private.process_deposit(p_id,p_status,p_note)
$$;

revoke all on function private.request_deposit(text,bigint),public.request_deposit(text,bigint),
  private.process_deposit(uuid,text,text),public.process_deposit(uuid,text,text)
  from public,anon,authenticated;
grant execute on function private.request_deposit(text,bigint),public.request_deposit(text,bigint),
  private.process_deposit(uuid,text,text),public.process_deposit(uuid,text,text) to authenticated;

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
