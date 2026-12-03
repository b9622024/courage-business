create table business_private.browser_probe_limits(user_id uuid not null references public.accounts(user_id) on delete cascade, day date not null, primary key(user_id,day));
alter table business_private.browser_probe_limits enable row level security;
revoke all on business_private.browser_probe_limits from public,anon,authenticated;
create function business_private.claim_browser_probe() returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.accounts where user_id=auth.uid() and enabled and role='owner') then raise exception 'not authorized' using errcode='42501'; end if;
 insert into business_private.browser_probe_limits values(auth.uid(),(now() at time zone 'Asia/Taipei')::date) on conflict do nothing;
 return found;
end $$;
revoke all on function business_private.claim_browser_probe() from public,anon,authenticated;
grant execute on function business_private.claim_browser_probe() to authenticated;
create function public.claim_browser_probe() returns boolean language sql security invoker set search_path='' as $$ select business_private.claim_browser_probe() $$;
revoke all on function public.claim_browser_probe() from public,anon,authenticated;
grant execute on function public.claim_browser_probe() to authenticated;