-- Keep earlier daily rank awards intact. New rank awards begin with the
-- current Korean calendar month; topups never count as product sales.
create table private.rank_policy (
  singleton boolean primary key default true check (singleton),
  effective_day date not null
);
insert into private.rank_policy(effective_day)
values (date_trunc('month',now() at time zone 'Asia/Seoul')::date);
alter table private.rank_policy enable row level security;

create table private.monthly_rank_closes (
  month date primary key,
  sales_pv bigint not null check (sales_pv>=0),
  created_at timestamptz not null default now(),
  check (month=date_trunc('month',month)::date)
);
alter table private.monthly_rank_closes enable row level security;
create table private.monthly_rank_levels (
  month date not null references private.monthly_rank_closes(month),
  member_id uuid not null references public.members(id),
  level integer not null check (level between 1 and 5),
  primary key (month,member_id)
);
alter table private.monthly_rank_levels enable row level security;
revoke all on private.rank_policy,private.monthly_rank_closes,private.monthly_rank_levels from public,anon,authenticated;

-- Each purchase belongs to every ancestor's left or right sponsor leg.
-- A higher rank qualifies in every lower rank pool as well.
create function private.rank_levels(p_as_of date)
returns table(member_id uuid,level integer)
language sql stable security definer set search_path='' as $$
 with recursive downline(root_id,member_id,leg,path) as (
   select parent.id,child.id,child.position,array[parent.id,child.id]
   from public.members parent join public.members child on child.sponsor_id=parent.id
   where parent.role='member' and child.role='member'
   union all
   select d.root_id,child.id,d.leg,d.path||child.id
   from downline d join public.members child on child.sponsor_id=d.member_id
   where child.role='member' and not child.id=any(d.path)
 ),
 sales as (
   select p.member_id,sum(p.pv)::bigint pv from public.purchases p
   where (p.created_at at time zone 'Asia/Seoul')::date<=p_as_of
   group by p.member_id
 ),
 leg_sales as (
   select d.root_id,d.leg,sum(coalesce(s.pv,0))::bigint pv
   from downline d left join sales s on s.member_id=d.member_id
   group by d.root_id,d.leg
 ),
 advisor as (
   select m.id from public.members m join leg_sales s on s.root_id=m.id
   where m.role='member' and m.status='active'
   group by m.id
   having coalesce(sum(s.pv) filter (where s.leg='L'),0)>=30000000
      and coalesce(sum(s.pv) filter (where s.leg='R'),0)>=30000000
 ),
 consultant as (
   select d.root_id id from downline d join advisor r on r.id=d.member_id
   join public.members m on m.id=d.root_id and m.status='active'
   group by d.root_id having bool_or(d.leg='L') and bool_or(d.leg='R')
 ),
 curator as (
   select d.root_id id from downline d join consultant r on r.id=d.member_id
   join public.members m on m.id=d.root_id and m.status='active'
   group by d.root_id having bool_or(d.leg='L') and bool_or(d.leg='R')
 ),
 mentor as (
   select d.root_id id from downline d join curator r on r.id=d.member_id
   join public.members m on m.id=d.root_id and m.status='active'
   group by d.root_id having bool_or(d.leg='L') and bool_or(d.leg='R')
 ),
 director as (
   select d.root_id id from downline d join mentor r on r.id=d.member_id
   join public.members m on m.id=d.root_id and m.status='active'
   group by d.root_id having bool_or(d.leg='L') and bool_or(d.leg='R')
 )
 select m.id,
   case when dr.id is not null then 5 when mt.id is not null then 4
     when cr.id is not null then 3 when cs.id is not null then 2
     when ad.id is not null then 1 else 0 end
 from public.members m
 left join advisor ad on ad.id=m.id
 left join consultant cs on cs.id=m.id
 left join curator cr on cr.id=m.id
 left join mentor mt on mt.id=m.id
 left join director dr on dr.id=m.id
 where m.role='member';
$$;
revoke all on function private.rank_levels(date) from public,anon,authenticated;

create function private.close_rank_month(p_month date) returns void
language plpgsql security definer set search_path='' as $$
declare effective date; last_day date; sales bigint; total_pool bigint; assigned bigint:=0;
        band bigint; recipients bigint; n bigint; tier integer; v_kind text; recipient record;
begin
 perform pg_advisory_xact_lock(870031);
 select effective_day into effective from private.rank_policy where singleton;
 if p_month is null or p_month<>date_trunc('month',p_month)::date
   or p_month>=date_trunc('month',now() at time zone 'Asia/Seoul')::date
 then raise exception '마감된 월만 정산할 수 있습니다.'; end if;
 if p_month<date_trunc('month',effective)::date then return; end if;
 last_day:=(p_month+interval '1 month'-interval '1 day')::date;
 insert into private.monthly_rank_closes(month,sales_pv)
 select p_month,coalesce(sum(p.pv),0)::bigint from public.purchases p
 where (p.created_at at time zone 'Asia/Seoul')::date>=greatest(p_month,effective)
   and (p.created_at at time zone 'Asia/Seoul')::date<=last_day
 on conflict do nothing returning sales_pv into sales;
 if not found then return; end if;
 insert into private.monthly_rank_levels(month,member_id,level)
 select p_month,r.member_id,r.level from private.rank_levels(last_day) r where r.level>0;
 total_pool:=sales/10;
 for tier in 1..5 loop
   band:=case tier when 1 then sales*4/100 when 2 then sales*3/100
     when 3 then sales/100 when 4 then sales/100 else total_pool-assigned end;
   assigned:=assigned+band;
   select count(*) into recipients from private.monthly_rank_levels
   where month=p_month and level>=tier;
   if band=0 or recipients=0 then continue; end if;
   v_kind:=case tier when 1 then 'rank_advisor' when 2 then 'rank_consultant'
     when 3 then 'rank_curator' when 4 then 'rank_mentor' else 'rank_director' end;
   n:=0;
   for recipient in select member_id from private.monthly_rank_levels
     where month=p_month and level>=tier order by member_id loop
     n:=n+1;
     perform private.award(recipient.member_id,'rank:'||p_month||':'||tier,v_kind,
       band/recipients+case when n<=band%recipients then 1 else 0 end);
   end loop;
 end loop;
 insert into public.audits(action,actor,detail)
 values('월간 직급 정산',coalesce(auth.uid()::text,'scheduler'),p_month::text||' · '||sales||' PV');
end $$;
revoke all on function private.close_rank_month(date) from public,anon,authenticated;

-- Earlier days retain the previous team/head rule and recorded awards.
create function private.settle_legacy_rank_day(p_day date) returns void
language plpgsql security definer set search_path='' as $$
declare pool bigint; recipient record; n bigint; i bigint; v_kind text;
begin
 for v_kind in select unnest(array['team','head']) loop
   select coalesce(sum(pv),0)/(case when v_kind='team' then 5 else 10 end) into pool
   from public.purchases where payment_method='pv' and kind='repeat'
     and (created_at at time zone 'Asia/Seoul')::date=p_day;
   with team as (select m.id from public.members m where m.role='member' and m.status='active' and m.bonus_limit>0 and
     (select count(*) from public.members r where r.role='member' and r.referrer_id=m.id and r.bonus_limit>0 and r.status='active')>=5),
   head as (select m.id from public.members m where m.role='member' and m.status='active' and m.bonus_limit>0 and
     (select count(*) from public.members r join team t on t.id=r.id where r.role='member' and r.referrer_id=m.id)>=3),
   eligible as (select id from team where v_kind='team' union select id from head)
   select count(*) into n from eligible;
   if n=0 or pool=0 then continue; end if;
   i:=0;
   for recipient in
     with team as (select m.id from public.members m where m.role='member' and m.status='active' and m.bonus_limit>0 and
       (select count(*) from public.members r where r.role='member' and r.referrer_id=m.id and r.bonus_limit>0 and r.status='active')>=5),
     head as (select m.id from public.members m where m.role='member' and m.status='active' and m.bonus_limit>0 and
       (select count(*) from public.members r join team t on t.id=r.id where r.role='member' and r.referrer_id=m.id)>=3)
     select id from team where v_kind='team' union select id from head order by id
   loop
     i:=i+1;
     perform private.award(recipient.id,'daily:'||p_day||':'||v_kind,v_kind,
       pool/n+case when i<=pool%n then 1 else 0 end);
   end loop;
 end loop;
end $$;
revoke all on function private.settle_legacy_rank_day(date) from public,anon,authenticated;

create or replace function private.close_day(p_day date) returns void
language plpgsql security definer set search_path='' as $$
declare effective date;
begin
 perform pg_advisory_xact_lock(870031);
 if p_day >= (now() at time zone 'Asia/Seoul')::date then raise exception '마감된 날짜만 정산할 수 있습니다.'; end if;
 insert into private.daily_closes(day) values(p_day) on conflict do nothing;
 if not found then return; end if;
 select effective_day into effective from private.rank_policy where singleton;
 if p_day<effective then perform private.settle_legacy_rank_day(p_day); end if;
 perform private.settle_centers(p_day);
 insert into public.audits(action,actor,detail)
 values('일일 정산',coalesce(auth.uid()::text,'scheduler'),p_day::text);
end $$;

create or replace function private.close_due(p_through date) returns void
language plpgsql security definer set search_path='' as $$
declare item record; effective date;
begin
 perform pg_advisory_xact_lock(870031);
 if p_through >= (now() at time zone 'Asia/Seoul')::date then raise exception '마감된 날짜만 정산할 수 있습니다.'; end if;
 for item in select distinct (p.created_at at time zone 'Asia/Seoul')::date as day
   from public.purchases p where (p.created_at at time zone 'Asia/Seoul')::date<=p_through
   and not exists(select 1 from private.daily_closes c where c.day=(p.created_at at time zone 'Asia/Seoul')::date)
   order by day
 loop perform private.close_day(item.day); end loop;
 select effective_day into effective from private.rank_policy where singleton;
 for item in select generate_series(date_trunc('month',effective)::date,
   date_trunc('month',p_through)::date,interval '1 month')::date as month
 loop
   if item.month<date_trunc('month',now() at time zone 'Asia/Seoul')::date then
     perform private.close_rank_month(item.month);
   end if;
 end loop;
end $$;

create or replace function private.my_grade() returns text
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); v_level integer;
begin
 if me is null then raise exception '로그인이 필요합니다.' using errcode='42501'; end if;
 if exists(select 1 from public.centers where owner_id=me) then return '센터'; end if;
 select level into v_level from private.rank_levels((now() at time zone 'Asia/Seoul')::date)
 where member_id=me;
 return case v_level when 5 then '디렉터' when 4 then '멘토' when 3 then '큐레이터'
   when 2 then '컨설턴트' when 1 then '어드바이저' else '일반회원' end;
end $$;
