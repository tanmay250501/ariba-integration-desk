do $$
declare definition text:=pg_get_functiondef('public.ariba_chat_write(text,jsonb)'::regprocedure);
begin
 if strpos(definition,'v.message_id=ariba_chat_write.message_id')>0 then
  execute replace(definition,'v.message_id=ariba_chat_write.message_id','v.message_id=(params->>''message'')::bigint');
 end if;
end $$;
