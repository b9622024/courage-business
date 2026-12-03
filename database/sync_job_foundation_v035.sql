create table public.sync_jobs (
 owner_id uuid not null references public.accounts(user_id) on delete cascade,
 id uuid not null default gen_random_uuid(),
 mode text not null default 'simulation' check(mode in ('simulation','live')),
 status text not null check(status in ('queued','running','succeeded','failed','cancelled')),
 requested_at timestamptz not null default now(), finished_at timestamptz,
 generations smallint not null default 6 check(generations between 1 and 6),
 months smallint not null default 12 check(months between 1 and 24),
 local_names boolean not null default true,
 primary key(owner_id,id)
);
create table public.sync_job_reports (
 owner_id uuid not null, job_id uuid not null,
 source text not null check(source in ('preferred','non_supervisor','supervisor','trend')),
 status text not null check(status in ('pending','simulated','succeeded','failed','cancelled')),
 primary key(owner_id,job_id,source),
 foreign key(owner_id,job_id) references public.sync_jobs(owner_id,id) on delete cascade
);
create index sync_jobs_recent on public.sync_jobs(owner_id,requested_at desc);
alter table public.sync_jobs enable row level security;
alter table public.sync_job_reports enable row level security;
revoke all on public.sync_jobs,public.sync_job_reports from public,anon,authenticated;
grant select on public.sync_jobs,public.sync_job_reports to authenticated;
grant all on public.sync_jobs,public.sync_job_reports to service_role;
create policy own_read on public.sync_jobs for select to authenticated using (owner_id=(select auth.uid()) and exists(select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_read on public.sync_job_reports for select to authenticated using (owner_id=(select auth.uid()) and exists(select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create or replace function business_private.simulate_sync(p_generations smallint,p_months smallint) returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); jid uuid; last_job timestamptz;
begin
 if uid is null or not exists(select 1 from public.accounts a where a.user_id=uid and a.enabled and a.role='owner') then raise exception 'not authorized' using errcode='42501'; end if;
 if p_generations is null or p_generations not between 1 and 6 or p_months is null or p_months not between 1 and 24 then raise exception 'invalid options'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,1));
 select max(requested_at) into last_job from public.sync_jobs where owner_id=uid and mode='simulation';
 if last_job>now()-interval '15 seconds' then raise exception 'simulation cooldown'; end if;
 insert into public.sync_jobs(owner_id,mode,status,finished_at,generations,months) values(uid,'simulation','succeeded',clock_timestamp(),p_generations,p_months) returning id into jid;
 insert into public.sync_job_reports(owner_id,job_id,source,status) select uid,jid,s,'simulated' from unnest(array['preferred','non_supervisor','supervisor','trend']) s;
 return jid;
end $$;
revoke all on function business_private.simulate_sync(smallint,smallint) from public,anon,authenticated;
grant execute on function business_private.simulate_sync(smallint,smallint) to authenticated;
create or replace function public.simulate_sync(p_generations smallint,p_months smallint) returns uuid language sql security invoker set search_path='' as $$ select business_private.simulate_sync(p_generations,p_months) $$;
revoke all on function public.simulate_sync(smallint,smallint) from public,anon,authenticated;
grant execute on function public.simulate_sync(smallint,smallint) to authenticated;