do $$
declare original text:=replace(encode(convert_to(repeat('a',34984),'UTF8'),'base64'),chr(10),'');
wrong text:=replace(encode(convert_to(repeat('b',34984),'UTF8'),'base64'),chr(10),'');
result jsonb;
begin
 if has_schema_privilege('anon','she_edu_form_private','USAGE') or has_schema_privilege('authenticated','she_edu_form_private','USAGE') or has_function_privilege('anon','public.she_v24_special_form_v1(text,text)','EXECUTE') or has_function_privilege('authenticated','public.she_v24_special_form_v1(text,text)','EXECUTE') then raise exception 'client access leak';end if;
 if public.she_v24_special_form_v1(null)->>'code'<>'401' or public.she_v24_special_form_v1(repeat('0',64))->>'code'<>'401' then raise exception 'unauthenticated';end if;
 if public.she_v24_special_form_v1(repeat('c',64),original)->>'code'<>'403' or public.she_v24_special_form_v1(repeat('d',64),original)->>'code'<>'403' then raise exception 'scope denial';end if;
 if public.she_v24_special_form_v1(repeat('e',64),original)->>'code'<>'503' or public.she_v24_special_form_v1(repeat('f',64),original)->>'code'<>'403' then raise exception 'maintenance/blocked';end if;
 result:=public.she_v24_special_form_v1(repeat('a',64));
 if result->>'code'<>'200' or result->'template' is distinct from 'null'::jsonb then raise exception 'empty state';end if;
 if public.she_v24_special_form_v1(repeat('a',64),wrong)->>'code'<>'400' or public.she_v24_special_form_v1(repeat('a',64),'AAAA')->>'code'<>'400' then raise exception 'wrong hash/length';end if;
 if (select count(*) from she_edu_form_private.special_form)<>0 then raise exception 'invalid upload saved';end if;
end $$;
set role service_role;
do $$
declare original text:=replace(encode(convert_to(repeat('a',34984),'UTF8'),'base64'),chr(10),'');result jsonb;
begin
 result:=public.she_v24_special_form_v1(repeat('a',64),original);
 if result->>'code'<>'200' or result->>'template' is distinct from original then raise exception 'seed failed';end if;
 result:=public.she_v24_special_form_v1(repeat('b',64));
 if result->>'code'<>'200' or result->>'template' is distinct from original then raise exception 'second PC read failed';end if;
 if public.she_v24_special_form_v1(repeat('c',64))->>'code'<>'403' then raise exception 'unauthorized shared read';end if;
 result:=public.she_v24_special_form_v1(repeat('a',64),'AAAA');
 if result->>'template' is distinct from original then raise exception 'immutable replacement';end if;
 if (select count(*) from she_edu_form_private.special_form)<>1 then raise exception 'duplicate template';end if;
end $$;
reset role;
\echo PASS private shared blank form: access, SHA pin, one-time seed, second PC, no overwrite
