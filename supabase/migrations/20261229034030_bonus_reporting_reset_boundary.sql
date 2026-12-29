-- Restart admin bonus totals without changing payouts, caps, or historical bonus rows.
alter table public.admin_reporting_settings
  add column bonus_report_from timestamptz;

insert into public.admin_reporting_settings(id,topup_report_from,bonus_report_from)
values(1,now(),now())
on conflict (id) do update set bonus_report_from=excluded.bonus_report_from;

alter table public.admin_reporting_settings
  alter column bonus_report_from set not null;
