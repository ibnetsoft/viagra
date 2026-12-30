-- One private snapshot for instant member navigation. Existing section-specific reads remain available.
create or replace function public.member_page_data(p_section text) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare profile public.members;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다.' using errcode = '42501'; end if;
  if p_section is null or p_section not in
    ('home','bonuses','orders','profile','products','organization','notifications','all') then
    raise exception '화면을 확인하세요.';
  end if;
  select * into profile from public.members where id = auth.uid();
  if not found then return null; end if;
  if profile.role <> 'member' or profile.status <> 'active' then
    return jsonb_build_object('member',to_jsonb(profile));
  end if;
  return jsonb_build_object(
    'member', to_jsonb(profile) || jsonb_build_object('grade',
      case when p_section in ('home','profile','all') then public.my_grade() else null end),
    'purchases', case
      when p_section = 'home' then coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id)
        from (select * from public.purchases where member_id = profile.id and payment_method = 'pv'
          order by created_at desc, id limit 1) p), '[]'::jsonb)
      when p_section in ('orders','all') then coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id)
        from public.purchases p where p.member_id = profile.id and p.payment_method = 'pv'), '[]'::jsonb)
      else '[]'::jsonb end,
    'purchaseCount', case when p_section in ('home','products','all') then
      (select count(*) from public.purchases p where p.member_id = profile.id and p.payment_method = 'pv')
      else null end,
    'bonuses', case when p_section in ('bonuses','all') then coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id)
      from public.bonuses b where b.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'withdrawals', case when p_section in ('bonuses','profile','all') then coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at desc, w.id)
      from public.withdrawals w where w.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'depositRequests', case when p_section in ('bonuses','all') then coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc, d.id)
      from public.deposit_requests d where d.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'memberTransfers', case when p_section in ('bonuses','all') then coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id)
      from public.member_transfers t where t.sender_id = profile.id or t.recipient_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'memberSwaps', case when p_section in ('bonuses','all') then coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc, s.id)
      from public.member_swaps s where s.member_id = profile.id), '[]'::jsonb) else '[]'::jsonb end,
    'products', case when p_section in ('products','all') then coalesce((select jsonb_agg(to_jsonb(p) order by p.pv_price)
      from public.products p where p.active), '[]'::jsonb) else '[]'::jsonb end,
    'totalPaid', case when p_section in ('home','all') then
      (select coalesce(sum(b.paid),0) from public.bonuses b where b.member_id = profile.id)
      else null end,
    'centerName', case when p_section in ('profile','all') then
      (select c.name from public.centers c where c.id = profile.center_id)
      else null end,
    'referrerName', case when p_section in ('profile','all') then public.my_referrer_name()
      else null end
  );
end $$;
