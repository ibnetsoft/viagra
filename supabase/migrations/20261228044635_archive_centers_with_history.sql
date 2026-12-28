-- Archive unused centers so historical sales, bonuses and their foreign keys
-- remain intact. Active center names may be reused after archive.
alter table public.centers add column deleted_at timestamptz;
alter table public.centers drop constraint centers_name_key;
create unique index centers_active_name_key on public.centers(name) where deleted_at is null;

drop policy centers_read on public.centers;
create policy centers_read on public.centers for select to authenticated
using (deleted_at is null and ((select private.is_admin()) or owner_id=(select auth.uid())
  or id in (select center_id from public.members where id=(select auth.uid()))));

-- Keep archived center IDs unavailable for both signups and admin reassignment.
create function private.member_center_active_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.center_id is not null and not exists(
   select 1 from public.centers where id=new.center_id and deleted_at is null
 ) then raise exception '선택한 센터를 확인하세요.'; end if;
 return new;
end $$;
create trigger member_center_active_guard before insert or update of center_id on public.members
for each row execute function private.member_center_active_guard();
revoke all on function private.member_center_active_guard() from public,anon,authenticated;

create or replace function private.signup_placement(p_referrer text,p_sponsor text,p_position text,p_center uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r uuid; s uuid; pos text:=nullif(trim(p_position),'');
begin
 perform pg_advisory_xact_lock(870031);
 if coalesce(trim(p_referrer),'')<>'' then
  select id into r from public.members where username=lower(trim(p_referrer)) and role='member' and status='active';
  if r is null then raise exception '추천인 아이디를 확인하세요. 활동 중인 회원만 지정할 수 있습니다.';end if;
 end if;
 if coalesce(trim(p_sponsor),'')<>'' then
  select id into s from public.members where username=lower(trim(p_sponsor)) and role='member' and status='active';
  if s is null then raise exception '후원인 아이디를 확인하세요. 활동 중인 회원만 지정할 수 있습니다.';end if;
  if pos is null or pos not in ('L','R') then raise exception '후원인의 좌·우 자리를 선택하세요.';end if;
  if exists(select 1 from public.members where sponsor_id=s and position=pos) then raise exception '선택한 후원인의 자리가 이미 사용 중입니다. 다른 자리 또는 후원인을 선택하세요.';end if;
 elsif pos is not null then raise exception '후원인 아이디를 먼저 입력하세요.';
 end if;
 if p_center is not null and not exists(
   select 1 from public.centers c join public.members m on m.id=c.owner_id
   where c.id=p_center and c.deleted_at is null and m.role='member' and m.status='active'
 ) then raise exception '선택한 센터를 확인하세요.';end if;
 return jsonb_build_object('referrer_id',r,'sponsor_id',s,'position',pos,'center_id',p_center);
end $$;

create or replace function private.update_center(p_id uuid,p_name text,p_owner uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_admin();
 perform pg_advisory_xact_lock(870031);
 if p_name is null or length(trim(p_name)) not between 1 and 80 then raise exception '센터명을 확인하세요.'; end if;
 if not exists(select 1 from public.members where id=p_owner and role='member' and status='active') then raise exception '정상 회원을 센터장으로 선택하세요.'; end if;
 update public.centers set name=trim(p_name),owner_id=p_owner where id=p_id and deleted_at is null;
 if not found then raise exception '센터를 찾을 수 없습니다.'; end if;
 insert into public.audits(action,actor,detail) values('센터 수정',auth.uid()::text,p_id||' · '||trim(p_name));
end $$;

create or replace function private.delete_center(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_center public.centers%rowtype;
begin
 perform private.require_admin();
 perform pg_advisory_xact_lock(870031);
 select * into v_center from public.centers where id=p_id for update;
 if not found then raise exception '센터를 찾을 수 없습니다.'; end if;
 if v_center.deleted_at is not null then return; end if;
 if exists(select 1 from public.members where center_id=p_id) then
   raise exception '소속 회원이 있는 센터는 삭제할 수 없습니다.';
 end if;
 update public.centers set deleted_at=now() where id=p_id;
 insert into public.audits(action,actor,detail)
 values('센터 삭제',auth.uid()::text,v_center.id||' · '||v_center.name);
end $$;

create or replace function private.admin_center_stats() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_admin();
 return coalesce((select jsonb_agg(jsonb_build_object('center_id',c.id,'sales_pv',coalesce(s.total,0),'today_pv',coalesce(s.today,0)))
 from public.centers c left join (
 select center_id,sum(pv) total,sum(pv) filter(where day=(now() at time zone 'Asia/Seoul')::date) today
 from private.center_sales group by center_id
 ) s on s.center_id=c.id where c.deleted_at is null),'[]'::jsonb);
end $$;

create or replace function private.my_grade() returns text
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); v_level integer;
begin
 if me is null then raise exception '로그인이 필요합니다.' using errcode='42501'; end if;
 if exists(select 1 from public.centers where owner_id=me and deleted_at is null) then return '센터'; end if;
 select level into v_level from private.rank_levels((now() at time zone 'Asia/Seoul')::date)
 where member_id=me;
 return case v_level when 5 then '디렉터' when 4 then '멘토' when 3 then '큐레이터'
   when 2 then '컨설턴트' when 1 then '어드바이저' else '일반회원' end;
end $$;
