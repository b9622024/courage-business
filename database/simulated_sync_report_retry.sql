alter table public.sync_job_reports
  add column retry_count integer not null default 0 check (retry_count >= 0);

create function business_private.simulate_sync_failure(
  p_generations smallint, p_months smallint, p_failed_source text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  job uuid;
begin
  if p_failed_source is null or p_failed_source not in ('preferred', 'non_supervisor', 'supervisor', 'trend') then
    raise exception 'invalid report source' using errcode = '22023';
  end if;

  job := business_private.simulate_sync(p_generations, p_months);

  update public.sync_job_reports
     set status = 'failed'
   where owner_id = auth.uid() and job_id = job and source = p_failed_source;

  update public.sync_jobs
     set status = 'failed'
   where owner_id = auth.uid() and id = job and mode = 'simulation';

  return job;
end;
$$;

create function business_private.retry_simulated_report(p_job_id uuid, p_source text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not exists (
    select 1 from public.accounts
     where user_id = uid and enabled and role = 'owner'
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  perform 1 from public.sync_jobs
   where owner_id = uid and id = p_job_id and mode = 'simulation' and status = 'failed'
   for update;
  if not found then
    return false;
  end if;

  update public.sync_job_reports
     set status = 'simulated', retry_count = retry_count + 1
   where owner_id = uid and job_id = p_job_id and source = p_source and status = 'failed';
  if not found then
    return false;
  end if;

  update public.sync_jobs
     set status = 'succeeded', finished_at = clock_timestamp()
   where owner_id = uid and id = p_job_id and mode = 'simulation'
     and not exists (
       select 1 from public.sync_job_reports
        where owner_id = uid and job_id = p_job_id and status <> 'simulated'
     );

  return true;
end;
$$;

create function public.simulate_sync_failure(
  p_generations smallint, p_months smallint, p_failed_source text
)
returns uuid language sql security invoker set search_path = ''
as $$ select business_private.simulate_sync_failure(p_generations, p_months, p_failed_source) $$;

create function public.retry_simulated_report(p_job_id uuid, p_source text)
returns boolean language sql security invoker set search_path = ''
as $$ select business_private.retry_simulated_report(p_job_id, p_source) $$;

revoke all on function business_private.simulate_sync_failure(smallint, smallint, text),
  business_private.retry_simulated_report(uuid, text),
  public.simulate_sync_failure(smallint, smallint, text),
  public.retry_simulated_report(uuid, text)
from public, anon, authenticated;

grant execute on function business_private.simulate_sync_failure(smallint, smallint, text),
  business_private.retry_simulated_report(uuid, text),
  public.simulate_sync_failure(smallint, smallint, text),
  public.retry_simulated_report(uuid, text)
to authenticated;

notify pgrst, 'reload schema';
