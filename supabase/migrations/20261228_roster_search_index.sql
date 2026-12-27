-- 20261228: 명단 검색을 색인으로 찾는다 (5만 명에서도 전체를 읽지 않음).
-- pg_trgm은 한글 두 글자 검색에 쓸 수 없어, 두 글자씩 나눈 조각(bigram)으로 후보를 찾고 기존 strpos()로 확정한다.
-- 검색 결과·순서·번호는 바뀌지 않는다 (qa/roster-list-parity.mjs, qa/roster-split-lab.sh).
-- 되돌리기: supabase/rollback/20261228_roster_search_index_rollback.sql (20261227 되돌리기보다 먼저).
create or replace function she_v24_internal.bigrams(v text) returns text[] language sql immutable parallel safe strict set search_path to ''
as $f$ select array(select substr(v,i,2) collate "C" from generate_series(1,length(v)-1) i) $f$;
create index if not exists she_v24_roster_list_search_idx on public.she_v24_roster_list using gin (she_v24_internal.bigrams(search));
create index if not exists she_v24_roster_list_smart_idx on public.she_v24_roster_list using gin (she_v24_internal.bigrams(smart));

create or replace function she_v24_internal.roster_query(p jsonb) returns jsonb
language plpgsql stable set search_path to '' as $f$
declare cur public.hanyang_safety_store_base%rowtype; v_day date; items jsonb; gone text[]; plain boolean; src text; cond text:=''; ordr text:='m.ord'; q text;
 v_search text; v_edu integer[]; v_hours numeric; v_due text; v_resign text; v_quick text; v_sort text; v_desc text; v_off integer; v_lim integer; v_uids text[]; v_sel text[];
 smart boolean; res record; facets jsonb; known boolean; fresh boolean:=false; out_ jsonb; res_expr text; n_total bigint;
begin
 select id,documents,users,updated_at into cur.id,cur.documents,cur.users,cur.updated_at from public.hanyang_safety_store_base where id='main_v1_roster_master';
 if not found then return jsonb_build_object('status','not_found');end if;
 v_day:=she_v24_internal.js_date(p->>'today');
 if v_day is null then return jsonb_build_object('status','invalid');end if;
 items:=case when jsonb_typeof(p->'edits')='array' then p->'edits' else '[]'::jsonb end;
 select coalesce(array_agg(x),'{}') into gone from (select jsonb_array_elements_text(case when jsonb_typeof(p->'deleted')='array' then p->'deleted' else '[]'::jsonb end) x
  union select e->>'uid' from jsonb_array_elements(items) e) g;
 if p ? 'if_updated_at' and (p->>'if_updated_at')::timestamptz=cur.updated_at then return jsonb_build_object('status','unchanged','updated_at',cur.updated_at);end if;
 plain:=cardinality(gone)=0;
 smart:=coalesce(p->>'view'='smart',false);
 v_off:=greatest(0,coalesce((p->>'offset')::integer,0));v_lim:=least(500,greatest(0,coalesce((p->>'limit')::integer,50)));
 -- drop-down values and counts, only when the screen does not hold them for this version and day
 known:=coalesce(plain and p->>'facets_for'=(cur.updated_at::text||'|'||v_day::text),false);
 if not known then
  if plain then select f.facets into facets from public.she_v24_roster_facets f where f.rev=cur.updated_at and f.day=v_day;end if;
  if facets is null then facets:=she_v24_internal.roster_facets(v_day,items,gone);fresh:=plain;end if;
 end if;

 src:=case when plain then 'public.she_v24_roster_list' else '(select * from public.she_v24_roster_list where uid<>all($1) union all select * from she_v24_internal.roster_overlay($2))' end;
 res_expr:='(l.resigned_always or coalesce(l.rehire_after>$3,false))';
 v_search:=p->>'search';
 if coalesce(v_search,'')<>'' then cond:=cond||case when smart then ' and strpos(l.smart,$4)>0' else ' and strpos(l.search,$4)>0' end;
  -- two letters or more: the index finds the candidates, strpos() above decides
  if length(v_search)>1 then cond:=cond||case when smart then ' and she_v24_internal.bigrams(l.smart)' else ' and she_v24_internal.bigrams(l.search)' end||' @> she_v24_internal.bigrams($4)';end if;
 end if;
 if coalesce(p->>'company','')<>'' then cond:=cond||' and l.company=$5';end if;
 if smart then
  v_quick:=coalesce(p->>'quick','');
  cond:=cond||case v_quick when 'active' then ' and not '||res_expr when 'resigned' then ' and '||res_expr when 'iris' then ' and l.no_iris'
   when 'health' then ' and l.uid=any($9)'
   when 'expired' then ' and not '||res_expr||' and l.due_min<=$3'
   when 'soon' then ' and not '||res_expr||' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=$3+7)'
   when 'month1' then ' and not '||res_expr||' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=($3+interval ''1 month'')::date)'
   when 'month2' then ' and not '||res_expr||' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=($3+interval ''2 months'')::date)'
   when 'incomplete' then ' and not '||res_expr||' and not l.five_done' else '' end;
 else
  if coalesce(p->>'job','')<>'' then cond:=cond||' and l.job=$6';end if;
  if coalesce(p->>'process','')<>'' then cond:=cond||' and l.process=$7';end if;
  if p->>'batch'='__empty' then cond:=cond||' and coalesce(l.batch,'''')=''''';
  elsif coalesce(p->>'batch','')<>'' then cond:=cond||' and l.batch=$8';end if;
  v_hours:=coalesce((p->>'hours')::numeric,0);
  select coalesce(array_agg(i),'{}') into v_edu from (select array_position(she_v24_internal.edu_hour_keys(),jsonb_array_elements_text(case when jsonb_typeof(p->'edu')='array' then p->'edu' else '[]'::jsonb end)) i) k where i is not null;
  if cardinality(v_edu)>0 then
   cond:=cond||' and not exists(select 1 from unnest($10::integer[]) k where (k=8 and l.welder) or l.hours[k] is null or ($11<>0 and l.hours[k]<>$11))';
  elsif v_hours<>0 then cond:=cond||' and exists(select 1 from generate_subscripts(l.hours,1) k where not (k=8 and l.welder) and l.hours[k]=$11)';end if;
  v_resign:=coalesce(p->>'resign','');
  cond:=cond||case v_resign when 'active' then ' and not '||res_expr when 'resigned' then ' and '||res_expr else '' end;
  v_due:=coalesce(p->>'due','');
  cond:=cond||case v_due when 'expired' then ' and l.due_min<=$3'
   when 'soon' then ' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=$3+7)'
   when 'month1' then ' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=($3+interval ''1 month'')::date)'
   when 'month2' then ' and exists(select 1 from unnest(l.dues) d where d>$3 and d<=($3+interval ''2 months'')::date)'
   when 'active' then ' and not coalesce(l.due_min<=$3,false)' else '' end;
  v_sort:=coalesce(p->>'sort','');v_desc:=case when p->>'dir'='-1' then ' desc' else '' end;
  ordr:=case v_sort when '__no' then 'm.ord'||v_desc when 'educationBatch' then 'm.sv'||v_desc||' nulls last,m.ord' when 'eduCommonSupervisor' then 'm.sv'||v_desc||' nulls last,m.ord'
   when 'eduCommonOther' then 'm.sv'||v_desc||' nulls last,m.ord' when 'samsungStartDate' then 'm.sv'||v_desc||' nulls last,m.ord'
   else case when v_due in ('expired','soon','month1','month2') then 'm.sv,m.ord' else 'm.ord' end end;
 end if;
 q:=case when smart then 'null::integer' else case v_sort when 'educationBatch' then 'l.batch_sort' when 'eduCommonSupervisor' then 'l.sort_supervisor' when 'eduCommonOther' then 'l.sort_other' when 'samsungStartDate' then 'l.sort_iris'
   when '__no' then 'null::integer' else case when v_due in ('expired','soon') then 'l.due_min' when v_due in ('month1','month2') then '(select min(d) from unnest(l.dues) d where d>$3)' else 'null::integer' end end end;
 select coalesce(array_agg(x),'{}') into v_uids from jsonb_array_elements_text(case when jsonb_typeof(p->'health_uids')='array' then p->'health_uids' else '[]'::jsonb end) x;
 select array_agg(x) into v_sel from jsonb_array_elements_text(case when jsonb_typeof(p->'selected')='array' then p->'selected' else 'null'::jsonb end) x where jsonb_typeof(p->'selected')='array';

 if cond='' and ordr in ('m.ord','m.ord desc') and plain and v_sel is null and p->'want_uids' is distinct from 'true'::jsonb and not smart then
  -- whole roster in its own order: read only the requested rows
  n_total:=coalesce((facets->>'total')::bigint,(p->>'total_hint')::bigint);
  if n_total is null then select count(*) into n_total from public.she_v24_roster_list;end if;
  execute 'select coalesce(jsonb_agg(jsonb_build_object(''no'',x.no,''item'',w.item) order by x.k),''[]''::jsonb) r from (select uid,'
   ||case when ordr='m.ord' then '$2+row_number() over (order by ord)' else '$3-$2-row_number() over (order by ord desc)+1' end
   ||' no,row_number() over (order by '||replace(ordr,'m.','')||') k from (select uid,ord from public.she_v24_roster_list order by '||replace(ordr,'m.','')||' offset $2 limit $1) z) x join public.she_v24_roster_workers w on w.uid=x.uid'
   into facets using v_lim,v_off,n_total;
  out_:=jsonb_build_object('status','ok','updated_at',cur.updated_at,'total',n_total,'matched',n_total,'rows',facets);
  facets:=null;
  if not known then select f.facets into facets from public.she_v24_roster_facets f where f.rev=cur.updated_at and f.day=v_day;
   if facets is null then facets:=she_v24_internal.roster_facets(v_day,items,gone);end if;end if;
 else
  execute 'with m as materialized (select l.uid,l.ord,'||q||' sv,'||case when smart then res_expr else 'false' end||' res from '||src||' l where true'||cond||'),'
   ||' pg as (select uid,ord,row_number() over (order by '||ordr||') k from m order by '||ordr||' offset $12 limit $13),'
   ||' pos as (select l.uid,row_number() over (order by l.ord) no from '||src||' l'||case when plain then ' where l.ord<=(select max(ord) from pg)' else '' end||')'
   ||' select (select count(*) from m) matched,(select count(*) from m where not res) selectable,'
   ||' (select coalesce(jsonb_agg(jsonb_build_object(''no'',pos.no,''item'',coalesce('||case when plain then '' else '(select e from jsonb_array_elements($2) e where e->>''uid''=pg.uid),' end||'(select w.item from public.she_v24_roster_workers w where w.uid=pg.uid))) order by pg.k),''[]''::jsonb) from pg join pos on pos.uid=pg.uid) rows,'
   ||' case when $14 then (select coalesce(jsonb_agg(m.uid order by '||ordr||') filter(where not res),''[]''::jsonb) from m) end uids,'
   ||' case when $15::text[] is not null then (select count(*) from m where m.uid=any($15)) end selected'
   into res using gone,items,v_day,v_search,p->>'company',p->>'job',p->>'process',p->>'batch',v_uids,v_edu,v_hours,v_off,v_lim,coalesce((p->>'want_uids')::boolean,false),v_sel;
  out_:=jsonb_build_object('status','ok','updated_at',cur.updated_at,'matched',res.matched,'selectable',res.selectable,'rows',res.rows);
  if res.uids is not null then out_:=out_||jsonb_build_object('uids',res.uids);end if;
  if v_sel is not null then
   execute 'select coalesce(jsonb_agg(s order by o),''[]''::jsonb) from unnest($4::text[]) with ordinality g(s,o) where not exists(select 1 from '||src||' l where l.uid=s'||case when smart then ' and not '||res_expr else '' end||')'
    into q using gone,items,v_day,v_sel;
   out_:=out_||jsonb_build_object('selected',res.selected,'selected_gone',q::jsonb);
  end if;
 end if;
 if facets is not null then out_:=out_||jsonb_build_object('facets',facets,'total',facets->'total');end if;
 if plain then out_:=out_||jsonb_build_object('facets_for',cur.updated_at::text||'|'||v_day::text);end if;
 if p->'want_documents'='true'::jsonb then out_:=out_||jsonb_build_object('documents',cur.documents);end if;
 if fresh then out_:=out_||jsonb_build_object('facets_fresh',true);end if;
 return out_;
end $f$;
revoke all on function she_v24_internal.bigrams(text),she_v24_internal.roster_query(jsonb) from public,anon,authenticated;
grant execute on function she_v24_internal.bigrams(text),she_v24_internal.roster_query(jsonb) to service_role;
analyze public.she_v24_roster_list;
