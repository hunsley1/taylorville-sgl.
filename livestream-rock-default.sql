-- Upgrade an existing installation in place without disabling music.
begin;
set local lock_timeout='3s';
do $defaults$
declare fn regprocedure; definition text;
begin
 foreach fn in array array[
  'public.book_simulator_calendar_music(text,text,timestamptz,integer,text,text)'::regprocedure,
  'public.enable_simulator_livestream_music(uuid,text,text)'::regprocedure
 ] loop
  definition:=pg_get_functiondef(fn);
  if position('p_music_genre text DEFAULT ''mix''::text' in definition)>0 then
   execute replace(definition,'p_music_genre text DEFAULT ''mix''::text','p_music_genre text DEFAULT ''rock''::text');
  elsif position('p_music_genre text DEFAULT ''rock''::text' in definition)=0 then
   raise exception 'Unexpected RPC definition: %',fn;
  end if;
 end loop;
end
$defaults$;
notify pgrst,'reload schema';
commit;
