-- Restores the round-1 definitions (history_base lookup, jsonb_array_elements diff).
CREATE OR REPLACE FUNCTION public.she_v24_roster_read_delta_v2(p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; ops jsonb; natural_order jsonb; target_order jsonb; result jsonb;
begin
 select * into cur from public.hanyang_safety_store where id='main_v1_roster_master';
 if not found or p_base is null or cur.updated_at<=p_base then return null;end if;
 prev:=public.she_v24_history_base('main_v1_roster_master',p_base);
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array' then return null;end if;
 if jsonb_array_length(prev->'items')>20000 or jsonb_array_length(cur.items)>20000 then return null;end if;
 if exists(select 1 from jsonb_array_elements(prev->'items')x where jsonb_typeof(x->'uid') is distinct from 'string' or length(x->>'uid') not between 1 and 100)
 or exists(select 1 from jsonb_array_elements(cur.items)x where jsonb_typeof(x->'uid') is distinct from 'string' or length(x->>'uid') not between 1 and 100)
 or (select count(distinct x->>'uid') from jsonb_array_elements(prev->'items')x)<>jsonb_array_length(prev->'items')
 or (select count(distinct x->>'uid') from jsonb_array_elements(cur.items)x)<>jsonb_array_length(cur.items) then return null;end if;
 with b as (select value item,value->>'uid' uid,ord from jsonb_array_elements(prev->'items') with ordinality e(value,ord)),
 a as (select value item,value->>'uid' uid,ord from jsonb_array_elements(cur.items) with ordinality e(value,ord)),
 diff as (select coalesce(a.uid,b.uid) uid,a.item ai,b.item bi,a.ord ao,b.ord bo from a full join b using(uid))
 select coalesce(jsonb_agg(case when ai is null then jsonb_build_object('kind','delete','uid',uid)
  else jsonb_build_object('kind',case when bi is null then 'add' else 'replace' end,'uid',uid,'item',ai) end order by coalesce(ao,bo))
  filter(where ai is distinct from bi),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by case when bi is null then 1 else 0 end,coalesce(bo,ao)) filter(where ai is not null),'[]'::jsonb),
 coalesce(jsonb_agg(to_jsonb(uid) order by ao) filter(where ai is not null),'[]'::jsonb)
 into ops,natural_order,target_order from diff;
 result:=jsonb_build_object('protocol',2,'id','main_v1_roster_master','base_updated_at',p_base,'updated_at',cur.updated_at,
 'base_count',jsonb_array_length(prev->'items'),'item_count',jsonb_array_length(cur.items),'ops',ops);
 if natural_order<>target_order then result:=result||jsonb_build_object('order',target_order);end if;
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 return result;
end $function$

;
CREATE OR REPLACE FUNCTION public.she_v24_read_store_delta(p_id text, p_base timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare cur public.hanyang_safety_store%rowtype; prev jsonb; keyname text; changes jsonb; n integer; invalid integer; result jsonb;
begin
 keyname:=case p_id when 'main_v1_roster_master' then 'uid' when 'main_v1_edu_schedule' then 'id' else null end;
 if keyname is null then return null; end if;
 select * into cur from public.hanyang_safety_store where id=p_id;
 if not found or cur.updated_at<=p_base then return null; end if;
 prev:=public.she_v24_history_base(p_id,p_base);
 if prev is null or jsonb_typeof(prev->'items') is distinct from 'array' or jsonb_typeof(cur.items) is distinct from 'array'
 or jsonb_array_length(prev->'items')<>jsonb_array_length(cur.items) or jsonb_array_length(cur.items)>10000 then return null; end if;
 select count(*) filter(where b.value->>keyname is null or b.value->>keyname='' or b.value->>keyname is distinct from a.value->>keyname),
 count(*) filter(where a.value is distinct from b.value),
 coalesce(jsonb_agg(jsonb_build_object('index',a.ord-1,'key',a.value->>keyname,'item',a.value) order by a.ord) filter(where a.value is distinct from b.value),'[]'::jsonb)
 into invalid,n,changes
 from jsonb_array_elements(cur.items) with ordinality a(value,ord)
 join jsonb_array_elements(prev->'items') with ordinality b(value,ord) using(ord);
 if invalid>0 or n>100 or (select count(distinct x->>keyname) from jsonb_array_elements(cur.items) x)<>jsonb_array_length(cur.items) then return null; end if;
 result:=jsonb_build_object('id',p_id,'base_updated_at',p_base,'updated_at',cur.updated_at,'item_count',jsonb_array_length(cur.items),'changes',changes);
 if cur.documents is distinct from prev->'documents' then result:=result||jsonb_build_object('documents',cur.documents);end if;
 if cur.users is distinct from prev->'users' then result:=result||jsonb_build_object('users',cur.users);end if;
 if pg_column_size(result)>pg_column_size(to_jsonb(cur))*0.7 then return null;end if;
 return result;
end
$function$

;
