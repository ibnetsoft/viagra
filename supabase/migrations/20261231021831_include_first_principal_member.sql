-- The first intended participant had already joined before the initial
-- activation migration. Use her verified signup time as the cutoff, then
-- settle every repayment date already due. The unique bonus event key and
-- day-close ledger make this safe to retry.
do $$
declare first_joined timestamptz;
begin
  select created_at into first_joined from public.members
  where id='492a1b80-4fd5-41ac-b451-45212fe634d9'::uuid and name='고운정';
  if first_joined is not null and first_joined <
    (select effective_at from private.principal_repayment_policy where singleton) then
    update private.principal_repayment_policy set effective_at=first_joined where singleton;
    insert into public.audits(action,actor,detail)
      values('원금상환 적용시각 정정','system','고운정 회원 가입 시각부터 적용');
    perform private.close_due((now() at time zone 'Asia/Seoul')::date-1);
  end if;
end $$;
