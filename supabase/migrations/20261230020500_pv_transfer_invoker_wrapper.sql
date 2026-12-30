-- Keep the public RPC as an invoker function; the guarded private function owns the balance update.
create function private.transfer_member_pv(
  p_request uuid,p_recipient_username text,p_asset text,p_amount bigint
) returns uuid language plpgsql security definer set search_path='' as $$
begin
  if p_asset is distinct from 'pv' then
    raise exception '회원 간 이체는 PV만 가능합니다.';
  end if;
  return private.transfer_member_asset(p_request,p_recipient_username,p_asset,p_amount);
end $$;

revoke all on function private.transfer_member_pv(uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function private.transfer_member_pv(uuid,text,text,bigint) to authenticated;

create or replace function public.transfer_member_asset(
  p_request uuid,p_recipient_username text,p_asset text,p_amount bigint
) returns uuid language sql security invoker set search_path='' as $$
  select private.transfer_member_pv(p_request,p_recipient_username,p_asset,p_amount)
$$;
