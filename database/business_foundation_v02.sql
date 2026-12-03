create table public.accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 enabled boolean not null default false,
 role text not null default 'member' check(role in ('owner','member')),
 daily_sync_limit integer not null default 1 check(daily_sync_limit between 0 and 100),
 daily_ai_limit integer not null default 3 check(daily_ai_limit between 0 and 100),
 created_at timestamptz not null default now()
);
create table public.members (
 owner_id uuid not null references public.accounts(user_id) on delete cascade,
 member_id text not null, display_name text, member_type text not null check(member_type in ('preferred','non_supervisor','supervisor')),
 generation smallint not null check(generation between 1 and 6), rank_label text, sponsor_id text,
 joined_on date, expires_on date, renewal_status text, favorite boolean not null default false,
 updated_at timestamptz not null default now(), primary key(owner_id,member_id)
);
create table public.import_batches (
 owner_id uuid not null references public.accounts(user_id) on delete cascade,
 id uuid not null default gen_random_uuid(), source text not null check(source in ('preferred','non_supervisor','supervisor','trend')),
 content_hash text not null, status text not null default 'pending' check(status in ('pending','validated','applied','failed')),
 captured_at timestamptz not null, created_at timestamptz not null default now(), row_count integer check(row_count>=0),
 primary key(owner_id,id), unique(owner_id,source,content_hash)
);
create table public.monthly_points (
 owner_id uuid not null, member_id text not null, month date not null check(extract(day from month)=1),
 source text not null check(source in ('preferred','non_supervisor','supervisor')),
 ppv numeric(14,2), pv numeric(14,2), gv numeric(14,2), tv numeric(14,2), qpv numeric(14,2), qdv numeric(14,2),
 generation smallint check(generation between 1 and 6), rank_label text, renewal_status text,
 batch_id uuid not null, primary key(owner_id,member_id,month,source),
 foreign key(owner_id,member_id) references public.members(owner_id,member_id) on delete cascade,
 foreign key(owner_id,batch_id) references public.import_batches(owner_id,id)
);
create index monthly_points_owner_month on public.monthly_points(owner_id,month,generation);
create index monthly_points_batch on public.monthly_points(owner_id,batch_id);
create table public.org_trends (
 owner_id uuid not null references public.accounts(user_id) on delete cascade, month date not null check(extract(day from month)=1),
 scope text not null check(scope in ('personal','g1','g2','g3','g4','g5','g6','within3','within6')),
 metric text not null, value numeric(18,4) not null, unit text not null, captured_at timestamptz not null, batch_id uuid not null,
 primary key(owner_id,month,scope,metric), foreign key(owner_id,batch_id) references public.import_batches(owner_id,id)
);
create index org_trends_batch on public.org_trends(owner_id,batch_id);
create table public.events (
 owner_id uuid not null references public.accounts(user_id) on delete cascade, id uuid not null default gen_random_uuid(),
 event_type text not null, title text not null, event_date date not null, primary key(owner_id,id)
);
create table public.attendance (
 owner_id uuid not null, event_id uuid not null, member_id text not null, status text not null check(status in ('invited','confirmed','attended','absent')),
 primary key(owner_id,event_id,member_id), foreign key(owner_id,event_id) references public.events(owner_id,id) on delete cascade,
 foreign key(owner_id,member_id) references public.members(owner_id,member_id) on delete cascade
);
create index attendance_member on public.attendance(owner_id,member_id);
create table public.care_tasks (
 owner_id uuid not null, id uuid not null default gen_random_uuid(), member_id text not null, title text not null, due_on date, completed_at timestamptz,
 created_at timestamptz not null default now(), primary key(owner_id,id),
 foreign key(owner_id,member_id) references public.members(owner_id,member_id) on delete cascade
);
create index care_tasks_member on public.care_tasks(owner_id,member_id);
create table public.usage_daily (
 owner_id uuid not null references public.accounts(user_id) on delete cascade, usage_date date not null, sync_count integer not null default 0 check(sync_count>=0),
 ai_count integer not null default 0 check(ai_count>=0), browser_seconds integer not null default 0 check(browser_seconds>=0), primary key(owner_id,usage_date)
);
alter table public.accounts enable row level security;
revoke all on public.accounts from public,anon,authenticated;
grant select on public.accounts to authenticated;
grant all on public.accounts to service_role;
create policy account_self on public.accounts for select to authenticated using ((select auth.uid())=user_id);
alter table public.members enable row level security;
revoke all on public.members from public,anon,authenticated;
grant select on public.members to authenticated;
grant all on public.members to service_role;
create policy own_read on public.members for select to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));

alter table public.import_batches enable row level security;
revoke all on public.import_batches from public,anon,authenticated;
grant select on public.import_batches to authenticated;
grant all on public.import_batches to service_role;
create policy own_read on public.import_batches for select to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));

alter table public.monthly_points enable row level security;
revoke all on public.monthly_points from public,anon,authenticated;
grant select on public.monthly_points to authenticated;
grant all on public.monthly_points to service_role;
create policy own_read on public.monthly_points for select to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));

alter table public.org_trends enable row level security;
revoke all on public.org_trends from public,anon,authenticated;
grant select on public.org_trends to authenticated;
grant all on public.org_trends to service_role;
create policy own_read on public.org_trends for select to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));

alter table public.events enable row level security;
revoke all on public.events from public,anon,authenticated;
grant select,insert,update,delete on public.events to authenticated;
grant all on public.events to service_role;
create policy own_read on public.events for select to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_insert on public.events for insert to authenticated with check (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_update on public.events for update to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled)) with check (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_delete on public.events for delete to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
alter table public.attendance enable row level security;
revoke all on public.attendance from public,anon,authenticated;
grant select,insert,update,delete on public.attendance to authenticated;
grant all on public.attendance to service_role;
create policy own_read on public.attendance for select to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_insert on public.attendance for insert to authenticated with check (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_update on public.attendance for update to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled)) with check (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_delete on public.attendance for delete to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
alter table public.care_tasks enable row level security;
revoke all on public.care_tasks from public,anon,authenticated;
grant select,insert,update,delete on public.care_tasks to authenticated;
grant all on public.care_tasks to service_role;
create policy own_read on public.care_tasks for select to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_insert on public.care_tasks for insert to authenticated with check (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_update on public.care_tasks for update to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled)) with check (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
create policy own_delete on public.care_tasks for delete to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));
alter table public.usage_daily enable row level security;
revoke all on public.usage_daily from public,anon,authenticated;
grant select on public.usage_daily to authenticated;
grant all on public.usage_daily to service_role;
create policy own_read on public.usage_daily for select to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));

grant update(favorite) on public.members to authenticated;
create policy own_favorite on public.members for update to authenticated using (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled)) with check (owner_id=(select auth.uid()) and exists (select 1 from public.accounts a where a.user_id=(select auth.uid()) and a.enabled));