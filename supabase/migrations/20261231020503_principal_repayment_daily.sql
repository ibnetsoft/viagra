-- Only members who join after activation participate. Earlier purchases and
-- members are never backfilled into the 2% principal repayment plan.
create table private.principal_repayment_policy (
  singleton boolean primary key default true check (singleton),
  effective_at timestamptz not null default now()
);
insert into private.principal_repayment_policy(singleton) values (true);
alter table private.principal_repayment_policy enable row level security;
revoke all on private.principal_repayment_policy from public,anon,authenticated;

-- This close ledger is independent of sales-day closes: repayment continues
-- on days with no new purchases and can be retried without paying twice.
create table private.principal_repayment_closes (
  day date primary key,
  created_at timestamptz not null default now()
);
alter table private.principal_repayment_closes enable row level security;
revoke all on private.principal_repayment_closes from public,anon,authenticated;

create function private.settle_principal_repayment_day(p_day date) returns void
language plpgsql security definer set search_path='' as $$
declare activation timestamptz; purchase record; installment integer; gross bigint;
begin
  if p_day >= (now() at time zone 'Asia/Seoul')::date then
    raise exception '마감된 날짜만 정산할 수 있습니다.';
  end if;
  select effective_at into activation from private.principal_repayment_policy where singleton;
  if p_day < (activation at time zone 'Asia/Seoul')::date then return; end if;
  insert into private.principal_repayment_closes(day) values(p_day) on conflict do nothing;
  if not found then return; end if;

  -- Closing the purchase day at 00:01 KST pays its first 2% the next day.
  -- Fifty installments sum to exactly the purchased PV, even for non-round PV.
  for purchase in
    select p.id,p.member_id,p.pv,
      (p.created_at at time zone 'Asia/Seoul')::date as purchase_day
    from public.purchases p join public.members m on m.id=p.member_id
    where p.payment_method='pv' and p.created_at>=activation and m.created_at>=activation
      and (p.created_at at time zone 'Asia/Seoul')::date between p_day-49 and p_day
    order by p.created_at,p.id
  loop
    installment := p_day-purchase.purchase_day;
    gross := purchase.pv*(installment+1)/50-purchase.pv*installment/50;
    if gross>0 then
      perform private.award(purchase.member_id,
        'principal:'||purchase.id::text||':'||(p_day+1)::text,
        'principal_repayment',gross);
    end if;
  end loop;
end $$;
revoke all on function private.settle_principal_repayment_day(date) from public,anon,authenticated;

-- Preserve chronological order between sales-day bonuses and repayment.
-- The existing 00:01 KST cron job calls this function for yesterday.
create or replace function private.close_due(p_through date) returns void
language plpgsql security definer set search_path='' as $$
declare item record; effective date; activation_day date;
begin
  perform pg_advisory_xact_lock(870031);
  if p_through >= (now() at time zone 'Asia/Seoul')::date then
    raise exception '마감된 날짜만 정산할 수 있습니다.';
  end if;
  select (effective_at at time zone 'Asia/Seoul')::date into activation_day
    from private.principal_repayment_policy where singleton;
  for item in
    select day from (
      select distinct (p.created_at at time zone 'Asia/Seoul')::date as day
      from public.purchases p
      where (p.created_at at time zone 'Asia/Seoul')::date<=p_through
        and not exists(select 1 from private.daily_closes c
          where c.day=(p.created_at at time zone 'Asia/Seoul')::date)
      union
      select activation_day+offsets.n as day
      from generate_series(0,p_through-activation_day) as offsets(n)
      where not exists(select 1 from private.principal_repayment_closes c
        where c.day=activation_day+offsets.n)
    ) due_days order by day
  loop
    if exists(select 1 from public.purchases p
      where (p.created_at at time zone 'Asia/Seoul')::date=item.day)
      and not exists(select 1 from private.daily_closes c where c.day=item.day) then
      perform private.close_day(item.day);
    end if;
    if item.day>=activation_day then
      perform private.settle_principal_repayment_day(item.day);
    end if;
  end loop;
  select effective_day into effective from private.rank_policy where singleton;
  for item in select generate_series(date_trunc('month',effective)::date,
    date_trunc('month',p_through)::date,interval '1 month')::date as month
  loop
    if item.month<date_trunc('month',now() at time zone 'Asia/Seoul')::date then
      perform private.close_rank_month(item.month);
    end if;
  end loop;
end $$;
