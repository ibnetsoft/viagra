-- Validate the selected sponsor seat again inside the Auth insert transaction.
-- The unique (sponsor_id, position) constraint resolves concurrent signups.
create or replace function private.on_signup() returns trigger
language plpgsql security definer set search_path='' as $$
declare b text:=new.raw_user_meta_data->>'bank_name';
        a text:=regexp_replace(coalesce(new.raw_user_meta_data->>'account_number',''),'[- ]','','g');
        h text:=trim(new.raw_user_meta_data->>'account_holder'); placement jsonb;
begin
 if coalesce(trim(b),'')='' and coalesce(a,'')='' and coalesce(h,'')='' then b:=null;a:=null;h:=null;
 elsif not private.valid_bank(b,a,h) then raise exception '은행, 계좌번호, 예금주를 모두 확인하세요.';end if;
 placement:=private.signup_placement(
   new.raw_user_meta_data->>'referrer_username',
   new.raw_user_meta_data->>'sponsor_username',
   new.raw_user_meta_data->>'sponsor_position',
   nullif(new.raw_user_meta_data->>'signup_center_id','')::uuid);
 insert into public.members(id,name,email,phone,postcode,address,address_detail,
   bank_name,account_number,account_holder,username,referrer_id,sponsor_id,position,center_id)
 values(new.id,trim(new.raw_user_meta_data->>'name'),new.email,new.raw_user_meta_data->>'phone',
   trim(coalesce(new.raw_user_meta_data->>'postcode','')),trim(coalesce(new.raw_user_meta_data->>'address','')),
   coalesce(new.raw_user_meta_data->>'address_detail',''),b,a,h,
   lower(trim(new.raw_user_meta_data->>'username')),(placement->>'referrer_id')::uuid,
   (placement->>'sponsor_id')::uuid,placement->>'position',(placement->>'center_id')::uuid);
 return new;
end $$;
