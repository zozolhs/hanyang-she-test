-- Undo 20261228_theme_photo_limits.sql: back to 3 photos per side. Photos already stored above that stay and are still shown.
do $m$
declare src text:=pg_get_functiondef('public.she_theme_api(uuid,text,jsonb)'::regprocedure);
 old text:=$o$if n>=(case p_data->>'kind' when 'before' then 8 else 6 end) then return jsonb_build_object('code',409,'error','점검 사진은 8장, 조치 사진은 6장까지 넣을 수 있습니다.');end if;$o$;
 new text:=$n$if n>=3 then return jsonb_build_object('code',409,'error','사진은 칸마다 3장까지 넣을 수 있습니다.');end if;$n$;
begin
 if position(new in src)>0 and position(old in src)=0 then return;end if; -- already done
 if (length(src)-length(replace(src,old,'')))<>length(old) then raise exception 'she_theme_api is not the expected version';end if;
 execute replace(src,old,new);
end$m$;
