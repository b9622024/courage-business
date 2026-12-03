create or replace function business_private.demo_data(p_remove boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); src text; bid uuid; mid text; g integer; v numeric; total integer:=0;
begin
 if uid is null or not exists(select 1 from public.accounts a where a.user_id=uid and a.enabled and a.role='owner') then raise exception 'not authorized' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,0));
 if p_remove then
 delete from public.members where owner_id=uid and member_id in ('DEMO-CB-P1','DEMO-CB-P2','DEMO-CB-N1','DEMO-CB-S1','DEMO-CB-S2');
 delete from public.import_batches where owner_id=uid and content_hash in (repeat('e',64),repeat('f',64),repeat('d',64));
 return jsonb_build_object('status','removed');
 end if;
 if exists(select 1 from public.members where owner_id=uid and member_id not in ('DEMO-CB-P1','DEMO-CB-P2','DEMO-CB-N1','DEMO-CB-S1','DEMO-CB-S2')) then raise exception 'demo cannot mix with live data'; end if;
 for src in select unnest(array['preferred','non_supervisor','supervisor']) loop
 insert into public.import_batches(owner_id,source,content_hash,status,captured_at,row_count) values(uid,src,repeat(case src when 'preferred' then 'e' when 'non_supervisor' then 'f' else 'd' end,64),'applied',now(),case when src='non_supervisor' then 1 else 2 end) on conflict(owner_id,source,content_hash) do update set captured_at=excluded.captured_at returning id into bid;
 for mid,g,v in select * from (values ('DEMO-CB-P1',1,120::numeric,'preferred'),('DEMO-CB-P2',2,0::numeric,'preferred'),('DEMO-CB-N1',1,350::numeric,'non_supervisor'),('DEMO-CB-S1',1,500::numeric,'supervisor'),('DEMO-CB-S2',2,0::numeric,'supervisor')) as t(id,gen,points,kind) where kind=src loop
 insert into public.members(owner_id,member_id,display_name,member_type,generation,source_captured_at) values(uid,mid,'虛擬測試 '||mid,src,g,now()) on conflict(owner_id,member_id) do nothing;
 insert into public.monthly_points(owner_id,member_id,month,source,pv,ppv,tv,generation,batch_id) values(uid,mid,date_trunc('month',now() at time zone 'Asia/Taipei')::date,src,v,case when src<>'preferred' then v end,case when src='supervisor' then v end,g,bid) on conflict(owner_id,member_id,month,source) do nothing;
 total:=total+1;
 end loop;
 end loop;
 return jsonb_build_object('status','applied','members',total);
end $$;
revoke all on function business_private.demo_data(boolean) from public,anon,authenticated;
grant execute on function business_private.demo_data(boolean) to authenticated;
create or replace function public.demo_data(p_remove boolean default false) returns jsonb language sql security invoker set search_path='' as $$ select business_private.demo_data(p_remove) $$;
revoke all on function public.demo_data(boolean) from public,anon,authenticated;
grant execute on function public.demo_data(boolean) to authenticated;