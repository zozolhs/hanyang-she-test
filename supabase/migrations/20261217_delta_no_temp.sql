-- Round 2 (perf-lab 2026-12-17): roster/education delta reads without temp-file spills.
-- jsonb_array_elements() over a multi-MB items array builds a set larger than work_mem (3.5MB on
-- Micro), so every delta read wrote 20-155MB of temp files. Both functions now address items by
-- position in an in-memory copy. Checks, null fallbacks and output are unchanged (ops with equal
-- position keys may come in another order, which the original sort left unspecified and the client
-- applies by uid). Requires 20261217_history_base_lookup.sql. Grants are kept by CREATE OR REPLACE.

create or replace function public.she_v24_roster_read_delta_v2(p_base timestamp with time zone)
 returns jsonb language plpgsql stable set search_path to ''
as $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; ops jsonb; natural_order jsonb; target_order jsonb; result jsonb;
 pi jsonb; ci jsonb; pu jsonb[]; cu jsonb[]; bad boolean;
begin
 select * into cur from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found or p_base is null or cur.updated_at<=p_base then return null;end if;
 prev:=public.she_v24_history_base('main_v1_roster_master',p_base);
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array' then return null;end if;
 if jsonb_array_length(prev->'items')>20000 or jsonb_array_length(cur.items)>20000 then return null;end if;
 -- Address items by position in in-memory copies instead of expanding them with jsonb_array_elements():
 -- that set holds the whole multi-MB array and spills to temp files above work_mem. Same checks and output.
 pi:=prev->'items'; ci:=cur.items||'[]'::jsonb;
 pu:=array(select pi->i->'uid' from generate_series(0,jsonb_array_length(pi)-1) i order by i);
 cu:=array(select ci->i->'uid' from generate_series(0,jsonb_array_length(ci)-1) i order by i);
 select coalesce(bool_or(jsonb_typeof(u) is distinct from 'string' or length(u#>>'{}') not between 1 and 100) or count(distinct u#>>'{}')<>cardinality(pu),false) into bad from unnest(pu) u;
 if bad then return null;end if;
 select coalesce(bool_or(jsonb_typeof(u) is distinct from 'string' or length(u#>>'{}') not between 1 and 100) or count(distinct u#>>'{}')<>cardinality(cu),false) into bad from unnest(cu) u;
 if bad then return null;end if;
 with b as (select u#>>'{}' uid,ord from unnest(pu) with ordinality e(u,ord)),
 a as (select u#>>'{}' uid,ord from unnest(cu) with ordinality e(u,ord)),
 diff as (select coalesce(a.uid,b.uid) uid,a.ord ao,b.ord bo from a full join b using(uid)),
 d as (select uid,ao,bo,case when ao is not null then ci->(ao::int-1) end ai,case when bo is not null then pi->(bo::int-1) end bi from diff offset 0)
 select coalesce(jsonb_agg(case when ai is null then jsonb_build_object('kind','delete','uid',uid)
  else jsonb_build_object('kind',case when bi is null then 'add' else 'replace' end,'uid',uid,'item',ai) end order by coalesce(ao,bo))
  filter(where ai is distinct from bi),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by case when bo is null then 1 else 0 end,coalesce(bo,ao)) filter(where ao is not null),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by ao) filter(where ao is not null),'[]'::jsonb)
 into ops,natural_order,target_order from d;
 result:=jsonb_build_object('protocol',2,'id','main_v1_roster_master','base_updated_at',p_base,'updated_at',cur.updated_at,
 'base_count',jsonb_array_length(pi),'item_count',jsonb_array_length(ci),'ops',ops);
 if natural_order<>target_order then result:=result||jsonb_build_object('order',target_order);end if;
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 return result;
end $function$;

create or replace function public.she_v24_read_store_delta(p_id text, p_base timestamp with time zone)
 returns jsonb language plpgsql stable set search_path to ''
as $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; keyname text; changes jsonb; n integer; invalid integer; result jsonb;
 pi jsonb; ci jsonb; len integer;
begin
 keyname:=case p_id when 'main_v1_roster_master' then 'uid' when 'main_v1_edu_schedule' then 'id' else null end;
 if keyname is null then return null; end if;
 select * into cur from public.hanyang_safety_store where id=p_id;
 if not found or cur.updated_at<=p_base then return null; end if;
 prev:=public.she_v24_history_base(p_id,p_base);
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
 or jsonb_array_length(prev->'items')<>jsonb_array_length(cur.items) or jsonb_array_length(cur.items)>10000 then return null; end if;
 -- Compare by position in in-memory copies instead of joining two jsonb_array_elements() sets, which hold
 -- every item and spill to temp files above work_mem. Same checks and output.
 pi:=prev->'items'; ci:=cur.items||'[]'::jsonb; len:=jsonb_array_length(ci);
 select count(*) filter(where b->>keyname is null or b->>keyname='' or b->>keyname is distinct from a->>keyname),
 count(*) filter(where a is distinct from b),
 coalesce(jsonb_agg(jsonb_build_object('index',i,'key',a->>keyname,'item',a) order by i) filter(where a is distinct from b),'[]'::jsonb)
 into invalid,n,changes
 from (select i,ci->i a,pi->i b from generate_series(0,len-1) i offset 0) s;
 if invalid>0 or n>100 or (select count(distinct ci->i->>keyname) from generate_series(0,len-1) i)<>len then return null; end if;
 result:=jsonb_build_object('id',p_id,'base_updated_at',p_base,'updated_at',cur.updated_at,'item_count',len,'changes',changes);
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 if pg_column_size(result)>pg_column_size(to_jsonb(cur))*0.7 then return null;end if;
 return result;
end
$function$;
