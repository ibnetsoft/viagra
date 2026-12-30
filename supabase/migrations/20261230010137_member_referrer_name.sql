-- Return only the signed-in member's referrer name. The helper needs elevated
-- read access because members_read deliberately hides other members' rows.
create function public.my_referrer_name() returns text
language sql stable security definer set search_path = '' as $$
  select referrer.name
  from public.members me
  join public.members referrer on referrer.id = me.referrer_id
  where me.id = auth.uid() and me.role = 'member' and me.status = 'active';
$$;

revoke all on function public.my_referrer_name() from public, anon, authenticated;
grant execute on function public.my_referrer_name() to authenticated;

create or replace function public.member_page_data(p_section text) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare profile public.members;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.' using errcode = '42501';
  end if;
  if p_section is null or p_section not in
    ('home', 'bonuses', 'orders', 'profile', 'products', 'organization', 'notifications') then
    raise exception '화면을 확인하세요.';
  end if;
  select * into profile from public.members where id = auth.uid();
  if not found then return null; end if;
  if profile.role <> 'member' or profile.status <> 'active' then
    return jsonb_build_object('member', to_jsonb(profile));
  end if;

  return jsonb_build_object(
    'member', to_jsonb(profile) || jsonb_build_object('grade',
      case when p_section in ('home', 'profile') then public.my_grade() else null end),
    'purchases', case
      when p_section = 'home' then coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id)
        from (select * from public.purchases where member_id = profile.id and payment_method = 'pv'
          order by created_at desc, id limit 1) p), '[]'::jsonb)
      when p_section = 'orders' then coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id)
        from public.purchases p where p.member_id = profile.id and p.payment_method = 'pv'), '[]'::jsonb)
      else '[]'::jsonb end,
    'purchaseCount', case when p_section in ('home', 'products') then
      (select count(*) from public.purchases p where p.member_id = profile.id and p.payment_method = 'pv')
      else null end,
    'bonuses', case when p_section = 'bonuses' then coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id)
      from public.bonuses b where b.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'withdrawals', case when p_section in ('bonuses', 'profile') then coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at desc, w.id)
      from public.withdrawals w where w.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'products', case when p_section = 'products' then coalesce((select jsonb_agg(to_jsonb(p) order by p.pv_price)
      from public.products p where p.active), '[]'::jsonb) else '[]'::jsonb end,
    'totalPaid', case when p_section = 'home' then
      (select coalesce(sum(b.paid), 0) from public.bonuses b where b.member_id = profile.id)
      else null end,
    'centerName', case when p_section = 'profile' then
      (select c.name from public.centers c where c.id = profile.center_id)
      else null end,
    'referrerName', case when p_section = 'profile' then public.my_referrer_name()
      else null end
  );
end $$;
