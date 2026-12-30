-- Keep historical non-PV transfers readable while limiting new member transfers to PV.
revoke execute on function private.transfer_member_asset(uuid,text,text,bigint) from authenticated;

create or replace function public.transfer_member_asset(
  p_request uuid,p_recipient_username text,p_asset text,p_amount bigint
) returns uuid language plpgsql security definer set search_path='' as $$
begin
  if p_asset is distinct from 'pv' then
    raise exception '회원 간 이체는 PV만 가능합니다.';
  end if;
  return private.transfer_member_asset(p_request,p_recipient_username,p_asset,p_amount);
end $$;
