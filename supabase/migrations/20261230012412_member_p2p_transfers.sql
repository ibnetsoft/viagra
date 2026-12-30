-- Member-to-member transfers are immediate and keep a permanent audit trail.
-- Bonus transfers move spendable funds without changing payout-cap usage.
create table public.member_transfers (
  id uuid primary key,
  sender_id uuid not null references public.members(id),
  recipient_id uuid not null references public.members(id),
  sender_name text not null,
  sender_username text not null,
  recipient_name text not null,
  recipient_username text not null,
  asset text not null check (asset in ('bonus','pv','lucky_bag','treasure_box')),
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index member_transfers_sender_idx on public.member_transfers(sender_id,created_at desc);
create index member_transfers_recipient_idx on public.member_transfers(recipient_id,created_at desc);
alter table public.member_transfers enable row level security;
create policy member_transfers_read on public.member_transfers for select to authenticated
  using (sender_id=(select auth.uid()) or recipient_id=(select auth.uid()) or (select private.is_admin()));
revoke all on public.member_transfers from public,anon,authenticated;
grant select on public.member_transfers to authenticated;
grant all on public.member_transfers to service_role;

create function private.find_transfer_recipient(p_username text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare target public.members;
begin
  if auth.uid() is null or not exists(select 1 from public.members
    where id=auth.uid() and role='member' and status='active') then
    raise exception '로그인이 필요합니다.' using errcode='42501';
  end if;
  if p_username is null or length(trim(p_username)) not between 4 and 20 then
    return null;
  end if;
  select * into target from public.members where username=lower(trim(p_username))
    and role='member' and status='active' and id<>auth.uid();
  if not found then return null; end if;
  return jsonb_build_object('username',target.username,'name',target.name,'member_code',target.member_code);
end $$;
create function public.find_transfer_recipient(p_username text) returns jsonb
language sql stable security invoker set search_path='' as $$
  select private.find_transfer_recipient(p_username)
$$;

create or replace function private.withdrawal_available(p_member uuid) returns bigint
language sql stable security definer set search_path='' as $$
  select greatest(0,
    coalesce((select sum(paid) from public.bonuses where member_id=p_member),0)
    + coalesce((select sum(amount) from public.member_transfers
      where recipient_id=p_member and asset='bonus'),0)
    - coalesce((select sum(amount) from public.member_transfers
      where sender_id=p_member and asset='bonus'),0)
    - coalesce((select sum(amount) from public.withdrawals
      where member_id=p_member and status in ('pending','approved')),0)
  )::bigint
$$;

-- Serialize withdrawal requests with outgoing bonus transfers on the member row.
create or replace function private.request_withdrawal(p_amount bigint,p_note text) returns uuid
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); m public.members; available bigint; new_id uuid;
begin
  if me is null then raise exception '로그인이 필요합니다.' using errcode='42501'; end if;
  select * into m from public.members where id=me and role='member' and status='active' for update;
  if not found then raise exception '로그인이 필요합니다.' using errcode='42501'; end if;
  if m.bank_name is null or m.account_number is null or m.account_holder is null then
    raise exception '출금 계좌를 먼저 등록하세요.';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception '출금 금액을 확인하세요.'; end if;
  available:=private.withdrawal_available(me);
  if p_amount>available then raise exception '출금 가능액이 부족합니다.'; end if;
  insert into public.withdrawals(member_id,amount,bank_name,account_number,account_holder,note)
  values(me,p_amount,m.bank_name,m.account_number,m.account_holder,left(trim(coalesce(p_note,'')),500))
  returning id into new_id;
  insert into public.audits(action,actor,detail) values('출금 신청',me::text,p_amount::text||'원');
  return new_id;
end $$;

create function private.transfer_member_asset(p_request uuid,p_recipient_username text,p_asset text,p_amount bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); sender public.members; recipient public.members;
  existing public.member_transfers; target_id uuid; available bigint;
begin
  if me is null then raise exception '로그인이 필요합니다.' using errcode='42501'; end if;
  if p_request is null or p_asset is null or p_asset not in ('bonus','pv','lucky_bag','treasure_box')
    or p_amount is null or p_amount <= 0 then raise exception '이체 내용을 확인하세요.'; end if;
  if p_recipient_username is null or length(trim(p_recipient_username)) not between 4 and 20 then
    raise exception '받는 사람의 아이디를 확인하세요.'; end if;
  select id into target_id from public.members where username=lower(trim(p_recipient_username))
    and role='member' and status='active';
  if target_id is null or target_id=me then raise exception '받는 사람의 아이디를 확인하세요.'; end if;
  -- Lock both balances in the same order for concurrent sends and withdrawals.
  perform id from public.members where id in (me,target_id) order by id for update;
  select * into sender from public.members where id=me;
  select * into recipient from public.members where id=target_id;
  if sender.role<>'member' or sender.status<>'active' or recipient.role<>'member'
    or recipient.status<>'active' or recipient.username<>lower(trim(p_recipient_username)) then
    raise exception '이체할 수 없는 회원입니다.';
  end if;
  select * into existing from public.member_transfers where id=p_request;
  if found then
    if existing.sender_id=me and existing.recipient_id=target_id
      and existing.asset=p_asset and existing.amount=p_amount then return p_request; end if;
    raise exception '이미 사용된 요청 번호입니다.';
  end if;
  if p_asset='bonus' then
    available:=private.withdrawal_available(me);
    if p_amount>available then raise exception '이체 가능한 보너스가 부족합니다.'; end if;
  elsif p_asset='pv' then
    if p_amount>sender.pv then raise exception '이체 가능한 PV가 부족합니다.'; end if;
    update public.members set pv=pv-p_amount where id=me;
    update public.members set pv=pv+p_amount where id=target_id;
  elsif p_asset='lucky_bag' then
    if p_amount>sender.lucky_bag_count then raise exception '복주머니 수량이 부족합니다.'; end if;
    update public.members set lucky_bag_count=lucky_bag_count-p_amount where id=me;
    update public.members set lucky_bag_count=lucky_bag_count+p_amount where id=target_id;
  else
    if p_amount>sender.treasure_box_count then raise exception '보물상자 수량이 부족합니다.'; end if;
    update public.members set treasure_box_count=treasure_box_count-p_amount where id=me;
    update public.members set treasure_box_count=treasure_box_count+p_amount where id=target_id;
  end if;
  insert into public.member_transfers(id,sender_id,recipient_id,sender_name,sender_username,
    recipient_name,recipient_username,asset,amount)
  values(p_request,me,target_id,sender.name,sender.username,recipient.name,recipient.username,p_asset,p_amount);
  insert into public.audits(action,actor,detail)
  values('회원 이체',me::text,sender.member_code||' → '||recipient.member_code||' · '||p_asset||' '||p_amount);
  return p_request;
end $$;
create function public.transfer_member_asset(p_request uuid,p_recipient_username text,p_asset text,p_amount bigint)
returns uuid language sql security invoker set search_path='' as $$
  select private.transfer_member_asset(p_request,p_recipient_username,p_asset,p_amount)
$$;

revoke all on function private.find_transfer_recipient(text),public.find_transfer_recipient(text),
  private.transfer_member_asset(uuid,text,text,bigint),public.transfer_member_asset(uuid,text,text,bigint)
  from public,anon,authenticated;
grant execute on function private.find_transfer_recipient(text),public.find_transfer_recipient(text),
  private.transfer_member_asset(uuid,text,text,bigint),public.transfer_member_asset(uuid,text,text,bigint)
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

