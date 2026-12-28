-- Keep the PV ledger intact while allowing a new start for admin deposit reporting.
create table public.admin_reporting_settings (
  id integer primary key check (id = 1),
  topup_report_from timestamptz not null
);

alter table public.admin_reporting_settings enable row level security;
revoke all on public.admin_reporting_settings from public, anon, authenticated;
grant select on public.admin_reporting_settings to authenticated;
create policy admin_reporting_settings_read on public.admin_reporting_settings
  for select to authenticated using ((select private.is_admin()));
