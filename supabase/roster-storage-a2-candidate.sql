-- Candidate only; isolated QA. Do not deploy without separate approval.
-- All raw legacy writes retain the UID guard. V2 supplies only the result of
-- the existing validated apply function (unique base and ops, legal kinds,
-- unchanged replacement UID, validated membership/order and final count).
-- No client-controlled flag, SECURITY DEFINER, or new application RPC.
BEGIN;
CREATE SCHEMA IF NOT EXISTS she_v24_internal;
REVOKE ALL ON SCHEMA she_v24_internal FROM PUBLIC, anon, authenticated;
REVOKE CREATE ON SCHEMA she_v24_internal FROM service_role;
GRANT USAGE ON SCHEMA she_v24_internal TO service_role;
CREATE OR REPLACE FUNCTION she_v24_internal.cas_update_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_items jsonb, p_users jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  prior jsonb;
  previous_time timestamptz;
  new_time timestamptz;
BEGIN
  IF p_id IS NULL OR p_expected_updated_at IS NULL OR p_actor IS NULL
     OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_users) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  SELECT to_jsonb(r) INTO prior
  FROM public.hanyang_safety_store r
  WHERE r.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','not_found');
  END IF;
  previous_time := (prior->>'updated_at')::timestamptz;
  IF previous_time IS DISTINCT FROM p_expected_updated_at THEN
    RETURN jsonb_build_object('status','conflict');
  END IF;

  -- Preserve optimistic concurrency checks even for a no-op.
  -- A byte-equivalent logical state needs no new revision or recovery copy.
  IF prior->'documents' = p_documents AND prior->'items' = p_items AND prior->'users' = p_users THEN
    RETURN jsonb_build_object('status','ok','id',p_id,'updated_at',previous_time,'unchanged',true);
  END IF;

  INSERT INTO public.she_v24_store_history (store_id, actor_id, previous_row)
    VALUES (p_id, p_actor, prior);

  UPDATE public.hanyang_safety_store SET
    documents = p_documents,
    items = p_items,
    users = p_users,
    updated_at = greatest(clock_timestamp(), previous_time + interval '1 microsecond')
  WHERE id = p_id RETURNING updated_at INTO new_time;

  RETURN jsonb_build_object('status','ok','id',p_id,'updated_at',new_time);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.she_v24_cas_update_store(p_id text, p_expected_updated_at timestamp with time zone, p_documents jsonb, p_items jsonb, p_users jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF p_id IS NULL OR p_expected_updated_at IS NULL OR p_actor IS NULL
     OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_users) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  -- Roster-only defense in depth for legacy service callers.
  IF p_id='main_v1_roster_master' THEN
    IF jsonb_array_length(p_items)>10000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
    -- One expansion of the JSON array; group on UID to retain duplicate detection.
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_items) x
      GROUP BY x->>'uid'
      HAVING count(*)>1 OR bool_or(
        jsonb_typeof(x) IS DISTINCT FROM 'object'
        OR jsonb_typeof(x->'uid') IS DISTINCT FROM 'string'
        OR coalesce(x->>'uid','')='' OR length(x->>'uid')>100
      )
    ) THEN RETURN jsonb_build_object('status','invalid'); END IF;
  END IF;

  RETURN she_v24_internal.cas_update_store(p_id,p_expected_updated_at,p_documents,p_items,p_users,p_actor);
END;
$function$
;

create or replace function public.she_v24_roster_commit_v2(p_actor uuid,p_session text,p_expected timestamptz,p_documents jsonb,p_users jsonb,p_ops jsonb,p_order jsonb,p_count integer,p_batch uuid)
returns jsonb language plpgsql set search_path='' as $fn$
declare base_items jsonb; base_time timestamptz; next_items jsonb; result jsonb; n integer; total integer;
begin
 if p_actor is null or p_expected is null or p_session is null or p_session !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(p_documents) is distinct from 'array' or jsonb_typeof(p_users) is distinct from 'array'
 or p_count is null or p_count not between 0 and 10000 then return jsonb_build_object('status','invalid');end if;
 if jsonb_array_length(p_documents)>2000 or jsonb_array_length(p_users)>2000 then return jsonb_build_object('status','invalid');end if;
 if p_batch is not null then
  if p_ops is not null then return jsonb_build_object('status','invalid');end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,240912));
  -- Single locked snapshot: expiry cleanup cannot remove a checked chunk
  -- between completeness verification and aggregation.
  with parts as materialized (
    select part_index,part_count,ops from public.she_v24_roster_delta_parts
    where actor_id=p_actor and batch_id=p_batch and session_hash=p_session and expected_at=p_expected and expires_at>clock_timestamp()
    order by part_index for update
  )
  select (select count(*) from parts),(select max(part_count) from parts),
   (select coalesce(jsonb_agg(o.value order by p.part_index,o.ord),'[]'::jsonb)
    from parts p cross join lateral jsonb_array_elements(p.ops) with ordinality o(value,ord))
  into n,total,p_ops;
  if n=0 or n<>total then return jsonb_build_object('status','incomplete');end if;
 else
  if jsonb_typeof(p_ops) is distinct from 'array' then return jsonb_build_object('status','invalid');end if;
  if octet_length(p_ops::text)>1400000 then return jsonb_build_object('status','invalid');end if;
 end if;
 select items,updated_at into base_items,base_time from public.hanyang_safety_store where id='main_v1_roster_master' for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if base_time is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
 next_items:=public.she_v24_roster_apply_delta_v2(base_items,p_ops,p_order,p_count);
 if next_items is null then return jsonb_build_object('status','invalid');end if;
 result:=she_v24_internal.cas_update_store('main_v1_roster_master',p_expected,p_documents,next_items,p_users,p_actor);
 if result->>'status'='ok' and p_batch is not null then
  delete from public.she_v24_roster_delta_parts where actor_id=p_actor and batch_id=p_batch and session_hash=p_session;
 end if;
 return result;
end $fn$;

REVOKE ALL ON FUNCTION she_v24_internal.cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION she_v24_internal.cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.she_v24_cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid), public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.she_v24_cas_update_store(text,timestamptz,jsonb,jsonb,jsonb,uuid), public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid) TO service_role;
create or replace function public.she_v24_roster_apply_delta_v2(p_base jsonb,p_ops jsonb,p_order jsonb,p_count integer)
returns jsonb language plpgsql immutable set search_path='' as $fn$
declare n integer; result jsonb; replacements jsonb; matched integer; unique_base integer; base_valid boolean; replacement_index integer; replacement_uid text;
begin
 if jsonb_typeof(p_base) is distinct from 'array' or jsonb_typeof(p_ops) is distinct from 'array'
 or p_count is null or p_count not between 0 and 10000 then return null;end if;
 if jsonb_array_length(p_base)>10000 or jsonb_array_length(p_ops)>20000 then return null;end if;
 -- An ordered full replacement can compare input pairs directly. Unordered
 -- and mixed changes still go through the general membership/order checks.
 if p_count>1 and (p_order is null or p_order='null'::jsonb)
    and jsonb_array_length(p_base)=p_count and jsonb_array_length(p_ops)=p_count
    and p_base->0->'uid'=p_ops->0->'uid' and p_base->(-1)->'uid'=p_ops->(-1)->'uid' then
  select jsonb_agg(o->'item' order by ord),count(distinct (b->>'uid')),
         bool_and(coalesce(jsonb_typeof(b)='object' and jsonb_typeof(b->'uid')='string'
              and length(b->>'uid') between 1 and 100 and jsonb_typeof(o)='object'
              and o->>'kind'='replace' and b->'uid'=o->'uid'
              and jsonb_typeof(o->'item')='object' and o->'item'->'uid'=b->'uid',false))
    into result,unique_base,base_valid
    from rows from(jsonb_array_elements(p_base),jsonb_array_elements(p_ops)) with ordinality e(b,o,ord);
  if base_valid and unique_base=p_count then return result;end if;
  result:=null;
 end if;
 -- For same-size replacements, index operations once, then traverse the base
 -- in order once. Mixed changes and explicit ordering retain the original path.
 if (p_order is null or p_order='null'::jsonb) and jsonb_array_length(p_base)=p_count and jsonb_array_length(p_ops) between 1 and p_count then
  select jsonb_object_agg(o->>'uid',o->'item') into replacements
  from jsonb_array_elements(p_ops) o
  where jsonb_typeof(o)='object' and o->>'kind'='replace'
    and jsonb_typeof(o->'uid')='string' and length(o->>'uid') between 1 and 100
    and jsonb_typeof(o->'item')='object' and o->'item'->'uid'=o->'uid'
  having count(*)=jsonb_array_length(p_ops) and count(distinct (o->>'uid'))=count(*);
 end if;
 -- A single replacement only needs the matching ordinal. Preserve the full
 -- roster validation before changing an element at its existing position.
 if replacements is not null and jsonb_array_length(p_ops)=1 then
  replacement_uid:=p_ops->0->>'uid';
  select (min(ord) filter(where b->>'uid'=replacement_uid))::integer-1,
         count(distinct (b->>'uid')),
         bool_and(jsonb_typeof(b)='object' and jsonb_typeof(b->'uid') is not distinct from 'string'
                  and length(b->>'uid') between 1 and 100)
    into replacement_index,unique_base,base_valid
    from jsonb_array_elements(p_base) with ordinality e(b,ord);
  if replacement_index is null or base_valid is distinct from true or unique_base<>p_count then return null;end if;
  return jsonb_set(p_base,array[replacement_index::text],p_ops->0->'item',false);
 end if;
 if replacements is not null then
  select jsonb_agg(coalesce(replacements->(b->>'uid'),b) order by ord),
         count(*) filter (where replacements ? (b->>'uid')), count(distinct (b->>'uid')),
         bool_and(jsonb_typeof(b)='object' and jsonb_typeof(b->'uid') is not distinct from 'string'
                  and length(b->>'uid') between 1 and 100)
    into result,matched,unique_base,base_valid
    from jsonb_array_elements(p_base) with ordinality e(b,ord);
  if base_valid is distinct from true or unique_base<>p_count or matched<>jsonb_array_length(p_ops)
  then return null;end if;
  return result;
 end if;
 if exists(select 1 from jsonb_array_elements(p_base) b where jsonb_typeof(b) is distinct from 'object' or
    jsonb_typeof(b->'uid') is distinct from 'string' or length(b->>'uid') not between 1 and 100)
 or (select count(distinct b->>'uid') from jsonb_array_elements(p_base)b)<>jsonb_array_length(p_base) then return null;end if;
 if exists(select 1 from jsonb_array_elements(p_ops) o where jsonb_typeof(o) is distinct from 'object'
    or jsonb_typeof(o->'uid') is distinct from 'string' or length(o->>'uid') not between 1 and 100
    or coalesce(o->>'kind','') not in ('add','replace','delete')
    or (o->>'kind'='delete' and o ? 'item')
    or (o->>'kind' in ('add','replace') and (jsonb_typeof(o->'item') is distinct from 'object'
      or jsonb_typeof(o->'item'->'uid') is distinct from 'string' or o->'item'->>'uid' is distinct from o->>'uid')))
 or (select count(distinct o->>'uid') from jsonb_array_elements(p_ops)o)<>jsonb_array_length(p_ops) then return null;end if;
 if exists(with b as (select x->>'uid' uid from jsonb_array_elements(p_base)x)
   select 1 from jsonb_array_elements(p_ops)o left join b on b.uid=o->>'uid'
   where (o->>'kind'='add' and b.uid is not null) or (o->>'kind' in ('replace','delete') and b.uid is null))
 then return null;end if;
 -- Rebuild once in original relative order; additions append in operation order.
 with b as (select value item,ord,value->>'uid' uid from jsonb_array_elements(p_base) with ordinality as e(value,ord)),
 o as (select value op,ord,value->>'uid' uid from jsonb_array_elements(p_ops) with ordinality as e(value,ord)),
 merged as (
   select case when o.op->>'kind'='replace' then o.op->'item' else b.item end item,b.ord
   from b left join o using(uid) where o.op->>'kind' is distinct from 'delete'
   union all select o.op->'item',jsonb_array_length(p_base)+o.ord from o where o.op->>'kind'='add'
 )
 select count(*),coalesce(jsonb_agg(item order by ord),'[]'::jsonb) into n,result from merged;
 if n<>p_count then return null;end if;
 if p_order is not null and p_order<>'null'::jsonb then
  if jsonb_typeof(p_order) is distinct from 'array' then return null;end if;
  if jsonb_array_length(p_order)<>n or exists(select 1 from jsonb_array_elements(p_order)x where jsonb_typeof(x)<>'string')
  or (select count(distinct x) from jsonb_array_elements(p_order)x)<>n then return null;end if;
  with b as (select x item,x->>'uid' uid from jsonb_array_elements(result)x),
   o as (select value#>>'{}' uid,ord from jsonb_array_elements(p_order) with ordinality e(value,ord))
  select count(*),coalesce(jsonb_agg(b.item order by o.ord),'[]'::jsonb) into n,result from o join b using(uid);
  if n<>p_count then return null;end if;
 end if;
 return result;
end $fn$;
COMMIT;
