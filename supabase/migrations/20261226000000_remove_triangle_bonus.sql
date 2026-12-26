-- Stop all future left/right matching payouts while retaining the historical
-- bonus ledger and matching records for reconciliation.
-- Older purchase functions still invoke these private helpers, so keep their
-- signatures and replace their behavior with no-ops.
create or replace function private.record_triangle_purchase(p_purchase uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  return;
end $$;

create or replace function private.match_triangles(p_pay boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  return;
end $$;

create or replace function private.check_triangles()
returns void language plpgsql security definer set search_path='' as $$
begin
  return;
end $$;

revoke all on function private.record_triangle_purchase(uuid) from public,anon,authenticated;
revoke all on function private.match_triangles(boolean) from public,anon,authenticated;
revoke all on function private.check_triangles() from public,anon,authenticated;
