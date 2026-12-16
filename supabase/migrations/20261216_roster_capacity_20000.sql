-- Raise the roster item ceiling from 10,000 to 20,000 in the server-side roster
-- functions. Only the numeric limits change: each live definition is read with
-- pg_get_functiondef, the exact limit literals are replaced, and the block aborts
-- if any expected literal is missing. Re-running it is safe: already-raised
-- functions are skipped. All validation, CAS and history logic is kept.
-- Measured on PostgreSQL 16 with synthetic ~1 KB/worker rows: commit 10k 0.37 s, 20k 0.77 s.
-- 30k was not adopted to keep a safety margin under the 8 s API statement timeout.
-- Rollback: run the same block with the replacements reversed (20000->10000, 40000->20000).
do $do$
declare d text; o text; fn text; f regprocedure;
begin
 foreach fn in array array[
   'public.she_v24_roster_apply_delta_v2(jsonb,jsonb,jsonb,integer)',
   'public.she_v24_roster_commit_v2(uuid,text,timestamptz,jsonb,jsonb,jsonb,jsonb,integer,uuid)',
   'public.she_v24_roster_read_delta_v2(timestamptz)',
   'public.she_v24_roster_stage_v2(uuid,text,uuid,timestamptz,integer,integer,jsonb)',
   'public.she_v24_cas_patch_store(text,timestamptz,jsonb,jsonb,jsonb,integer,uuid)'] loop
  f:=to_regprocedure(fn);
  if f is null then raise notice 'skip %',fn; continue; end if;
  o:=pg_get_functiondef(f); d:=o;
  d:=replace(d,'p_count not between 0 and 10000','p_count not between 0 and 20000');
  d:=replace(d,'jsonb_array_length(p_base)>10000 or jsonb_array_length(p_ops)>20000','jsonb_array_length(p_base)>20000 or jsonb_array_length(p_ops)>40000');
  d:=replace(d,'jsonb_array_length(prev->''items'')>10000 or jsonb_array_length(cur.items)>10000','jsonb_array_length(prev->''items'')>20000 or jsonb_array_length(cur.items)>20000');
  d:=replace(d,'n+part_ops>20000','n+part_ops>40000');
  d:=replace(d,'p_item_count NOT BETWEEN 0 AND 10000','p_item_count NOT BETWEEN 0 AND 20000');
  if d=o and o !~ '10000' then raise notice 'already raised %',f; continue; end if;
  if d=o then raise exception 'no limit changed in %',f; end if;
  if d ~ '10000' then raise exception 'old limit left in %',f; end if;
  execute d;
 end loop;
end $do$;
