create function business_private.browser_probe_quota()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  taipei_day date := (now() at time zone 'Asia/Taipei')::date;
begin
  if uid is null or not exists (
    select 1 from public.accounts
     where user_id = uid and enabled and role = 'owner'
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'available', not exists (
      select 1 from business_private.browser_probe_limits
       where user_id = uid and day = taipei_day
    ),
    'resetsAt', (taipei_day + 1)::timestamp at time zone 'Asia/Taipei'
  );
end;
$$;

create function public.browser_probe_quota()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select business_private.browser_probe_quota() $$;

revoke all on function business_private.browser_probe_quota(), public.browser_probe_quota()
from public, anon, authenticated;

grant execute on function business_private.browser_probe_quota(), public.browser_probe_quota()
to authenticated;

notify pgrst, 'reload schema';
