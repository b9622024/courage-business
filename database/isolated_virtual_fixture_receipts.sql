create table business_private.sync_fixture_receipts (
  owner_id uuid not null references public.accounts(user_id) on delete cascade,
  fixture_version text not null,
  saved_at timestamptz not null default clock_timestamp(),
  summary jsonb not null,
  primary key (owner_id, fixture_version)
);
alter table business_private.sync_fixture_receipts enable row level security;
revoke all on business_private.sync_fixture_receipts from public, anon, authenticated;

create function business_private.read_sync_fixture_receipt()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not exists (
    select 1 from public.accounts where user_id = uid and enabled and role = 'owner'
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('savedAt', saved_at, 'summary', summary)
    from business_private.sync_fixture_receipts
    where owner_id = uid and fixture_version = 'v1'
  );
end;
$$;

create function business_private.save_sync_fixture_receipt(p_summary jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  expected constant jsonb := '{"preferred":{"count":2,"months":{"2026-10":{"pv":110},"2026-11":{"pv":210}}},"non_supervisor":{"count":1,"months":{"2026-10":{"ppv":230},"2026-11":{"ppv":310,"qpv":25}}},"supervisor":{"count":1,"months":{"2026-10":{"tv":455},"2026-11":{"tv":500}}},"trend":{"count":2,"months":{"2026-10":{"pv":135,"gv":320,"tv":455,"ro":null},"2026-11":{"pv":150,"gv":350,"tv":500,"ro":20}}}}';
  inserted boolean;
begin
  if uid is null or not exists (
    select 1 from public.accounts where user_id = uid and enabled and role = 'owner'
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_summary is distinct from expected then
    raise exception 'fixture summary mismatch' using errcode = '22023';
  end if;
  insert into business_private.sync_fixture_receipts(owner_id, fixture_version, summary)
  values (uid, 'v1', expected)
  on conflict (owner_id, fixture_version) do nothing;
  inserted := found;
  return business_private.read_sync_fixture_receipt() || jsonb_build_object('inserted', inserted);
end;
$$;

create function public.read_sync_fixture_receipt()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select business_private.read_sync_fixture_receipt() $$;

create function public.save_sync_fixture_receipt(p_summary jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select business_private.save_sync_fixture_receipt(p_summary) $$;

revoke all on function business_private.read_sync_fixture_receipt(), business_private.save_sync_fixture_receipt(jsonb),
  public.read_sync_fixture_receipt(), public.save_sync_fixture_receipt(jsonb)
from public, anon, authenticated;

grant execute on function business_private.read_sync_fixture_receipt(), business_private.save_sync_fixture_receipt(jsonb),
  public.read_sync_fixture_receipt(), public.save_sync_fixture_receipt(jsonb)
to authenticated;

notify pgrst, 'reload schema';
