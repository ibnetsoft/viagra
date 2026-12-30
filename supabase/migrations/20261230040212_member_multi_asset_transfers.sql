-- Reopen the four already supported asset ledgers through the guarded member RPC.
alter function private.transfer_member_pv(uuid,text,text,bigint)
  rename to transfer_member_assets;

create or replace function private.transfer_member_assets(
  p_request uuid,p_recipient_username text,p_asset text,p_amount bigint
) returns uuid language plpgsql security definer set search_path='' as $$
begin
  if p_asset is null or p_asset not in ('bonus','pv','lucky_bag','treasure_box') then
    raise exception '이체 자산을 확인하세요.';
  end if;
  return private.transfer_member_asset(p_request,p_recipient_username,p_asset,p_amount);
end $$;

revoke all on function private.transfer_member_assets(uuid,text,text,bigint)
  from public,anon,authenticated;
grant execute on function private.transfer_member_assets(uuid,text,text,bigint)
  to authenticated;

create or replace function public.transfer_member_asset(
  p_request uuid,p_recipient_username text,p_asset text,p_amount bigint
) returns uuid language sql security invoker set search_path='' as $$
  select private.transfer_member_assets(p_request,p_recipient_username,p_asset,p_amount)
$$;

revoke all on function public.transfer_member_asset(uuid,text,text,bigint)
  from public,anon,authenticated;
grant execute on function public.transfer_member_asset(uuid,text,text,bigint)
  to authenticated;
