alter table public.members add column source_captured_at timestamptz;
alter table public.accounts add column cloud_import_enabled boolean not null default false;
create schema if not exists business_private;
revoke all on schema business_private from public,anon,authenticated;
grant usage on schema business_private to authenticated;
create or replace function business_private.apply_report(p_source text,p_hash text,p_captured_at timestamptz,p_members jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); bid uuid; m jsonb; pt record; n integer; existing uuid;
begin
 if uid is null or not exists(select 1 from public.accounts a where a.user_id=uid and a.enabled and a.cloud_import_enabled) then raise exception 'cloud import not enabled' using errcode='42501'; end if;
 if p_source is null or p_source not in ('preferred','non_supervisor','supervisor') or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_captured_at is null or p_captured_at>now()+interval '5 minutes' or p_captured_at<now()-interval '10 years' then raise exception 'invalid report metadata'; end if;
 if p_members is null or jsonb_typeof(p_members)<>'array' then raise exception 'invalid members'; end if;
 n:=jsonb_array_length(p_members);
 if n<1 or n>5000 or octet_length(p_members::text)>10000000 then raise exception 'invalid report size'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,0));
 select id into existing from public.import_batches where owner_id=uid and source=p_source and content_hash=p_hash;
 if found then return jsonb_build_object('status','duplicate','batch_id',existing); end if;
 if exists(select 1 from public.import_batches where owner_id=uid and source=p_source and status='applied' and captured_at>p_captured_at) then raise exception 'older report rejected'; end if;
 if (select count(distinct x->>'id') from jsonb_array_elements(p_members) x)<>n then raise exception 'duplicate or missing member id'; end if;
 insert into public.import_batches(owner_id,source,content_hash,status,captured_at,row_count) values(uid,p_source,p_hash,'pending',p_captured_at,n) returning id into bid;
 for m in select value from jsonb_array_elements(p_members) loop
 if coalesce(m->>'id','') !~ '^[A-Za-z0-9_-]{1,80}$' or coalesce(m->>'gen','') !~ '^[1-6]$' or length(coalesce(m->>'name',''))>200 or length(coalesce(m->>'rank',''))>100 or coalesce(jsonb_typeof(m->'data'),'')<>'object' then raise exception 'invalid member'; end if;
 if (select count(*) from jsonb_object_keys(m->'data')) not between 1 and 36 then raise exception 'invalid month count'; end if;
 insert into public.members(owner_id,member_id,display_name,member_type,generation,rank_label,source_captured_at)
 values(uid,m->>'id',nullif(m->>'name',''),p_source,(m->>'gen')::smallint,nullif(m->>'rank',''),p_captured_at)
 on conflict(owner_id,member_id) do update set display_name=coalesce(excluded.display_name,public.members.display_name),member_type=excluded.member_type,generation=excluded.generation,rank_label=excluded.rank_label,source_captured_at=excluded.source_captured_at,updated_at=now()
 where public.members.source_captured_at is null or public.members.source_captured_at<=excluded.source_captured_at;
 for pt in select key,value from jsonb_each(m->'data') loop
 if pt.key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or jsonb_typeof(pt.value)<>'object' or (pt.key||'-01')::date>date_trunc('month',p_captured_at at time zone 'Asia/Taipei')::date then raise exception 'invalid point month'; end if;
 if exists(select 1 from jsonb_each(pt.value) j where j.key not in ('ppv','pv','gv','tv','qpv','qdv') or jsonb_typeof(j.value) not in ('number','null')) then raise exception 'invalid points'; end if;
 insert into public.monthly_points(owner_id,member_id,month,source,ppv,pv,gv,tv,qpv,qdv,generation,rank_label,batch_id)
 values(uid,m->>'id',(pt.key||'-01')::date,p_source,case when p_source<>'preferred' then (pt.value->>'ppv')::numeric end,(pt.value->>'pv')::numeric,(pt.value->>'gv')::numeric,(pt.value->>'tv')::numeric,(pt.value->>'qpv')::numeric,(pt.value->>'qdv')::numeric,(m->>'gen')::smallint,m->>'rank',bid)
 on conflict(owner_id,member_id,month,source) do update set ppv=excluded.ppv,pv=excluded.pv,gv=excluded.gv,tv=excluded.tv,qpv=excluded.qpv,qdv=excluded.qdv,generation=excluded.generation,rank_label=excluded.rank_label,batch_id=excluded.batch_id
 where exists(select 1 from public.import_batches b where b.owner_id=uid and b.id=public.monthly_points.batch_id and b.captured_at<=p_captured_at);
 end loop;
 end loop;
 update public.import_batches set status='applied' where owner_id=uid and id=bid;
 return jsonb_build_object('status','applied','batch_id',bid,'members',n);
end $$;
revoke all on function business_private.apply_report(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function business_private.apply_report(text,text,timestamptz,jsonb) to authenticated;
create or replace function public.import_report(p_source text,p_hash text,p_captured_at timestamptz,p_members jsonb) returns jsonb language sql security invoker set search_path='' as $$ select business_private.apply_report(p_source,p_hash,p_captured_at,p_members) $$;
revoke all on function public.import_report(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.import_report(text,text,timestamptz,jsonb) to authenticated;