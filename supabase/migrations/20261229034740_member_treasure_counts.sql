alter table public.members
  add column lucky_bag_count integer not null default 0
    check (lucky_bag_count between 0 and 1000000000),
  add column treasure_box_count integer not null default 0
    check (treasure_box_count between 0 and 1000000000);

create function private.update_member_with_collectibles(
  p_member uuid, p_name text, p_phone text, p_postcode text,
  p_address text, p_detail text, p_status text, p_referrer uuid,
  p_sponsor uuid, p_position text, p_center uuid, p_bank text,
  p_account text, p_holder text, p_lucky_bags integer, p_treasure_boxes integer
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if p_lucky_bags is null or p_treasure_boxes is null
     or p_lucky_bags not between 0 and 1000000000
     or p_treasure_boxes not between 0 and 1000000000 then
    raise exception '보유 개수는 0 이상 10억 이하의 정수여야 합니다.';
  end if;

  perform private.update_member_with_bank(
    p_member, p_name, p_phone, p_postcode, p_address, p_detail,
    p_status, p_referrer, p_sponsor, p_position, p_center,
    p_bank, p_account, p_holder
  );

  update public.members
     set lucky_bag_count = p_lucky_bags,
         treasure_box_count = p_treasure_boxes
   where id = p_member
     and (lucky_bag_count is distinct from p_lucky_bags
       or treasure_box_count is distinct from p_treasure_boxes);
  if found then
    insert into public.audits(action, actor, detail)
    values ('회원 보유품 변경', auth.uid()::text,
      p_member::text || ' · 복주머니 ' || p_lucky_bags || '개 · 보물상자 ' || p_treasure_boxes || '개');
  end if;
end $$;

create function public.update_member_with_collectibles(
  p_member uuid, p_name text, p_phone text, p_postcode text,
  p_address text, p_detail text, p_status text, p_referrer uuid,
  p_sponsor uuid, p_position text, p_center uuid, p_bank text,
  p_account text, p_holder text, p_lucky_bags integer, p_treasure_boxes integer
) returns void language sql security invoker set search_path = '' as $$
  select private.update_member_with_collectibles(
    p_member, p_name, p_phone, p_postcode, p_address, p_detail,
    p_status, p_referrer, p_sponsor, p_position, p_center,
    p_bank, p_account, p_holder, p_lucky_bags, p_treasure_boxes
  )
$$;

revoke all on function
  private.update_member_with_collectibles(uuid,text,text,text,text,text,text,uuid,uuid,text,uuid,text,text,text,integer,integer),
  public.update_member_with_collectibles(uuid,text,text,text,text,text,text,uuid,uuid,text,uuid,text,text,text,integer,integer)
  from public, anon, authenticated;
grant execute on function
  private.update_member_with_collectibles(uuid,text,text,text,text,text,text,uuid,uuid,text,uuid,text,text,text,integer,integer),
  public.update_member_with_collectibles(uuid,text,text,text,text,text,text,uuid,uuid,text,uuid,text,text,text,integer,integer)
  to authenticated;
