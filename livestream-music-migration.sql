-- TGSL livestream music preferences (staged; does not start/play audio).
-- Install only when no livestream is in progress. Existing bookings and RPCs are preserved.
-- The feature stays disabled until the simulator PC has passed the audio tests.
begin;
set local lock_timeout = '3s';

-- Require the already deployed calendar RPCs; do not guess their auth or booking rules.
do $check$
begin
  if to_regprocedure('public.book_simulator_calendar(text,text,timestamp with time zone,integer,text)') is null
     or to_regprocedure('public.enable_simulator_livestream(uuid,text)') is null then
    raise exception 'Required calendar migration is missing. No changes applied.';
  end if;
end
$check$;

alter table public.simulator_bookings add column if not exists music_genre text;

-- Replace the earlier draft's shorter allowlist atomically. Leave old rows NULL.
alter table public.simulator_bookings
  drop constraint if exists simulator_bookings_music_genre_valid,
  add constraint simulator_bookings_music_genre_valid
  check (music_genre is null or music_genre in
    ('mix','country','rock','hiphop','pop','classic_rock','electronic','blues','instrumental','none'));

-- Keep the feature off until the PC integration is installed and verified.
create or replace function public.simulator_livestream_music_enabled()
returns boolean language sql stable set search_path to ''
as $fn$ select false $fn$;

create or replace function public.book_simulator_calendar_music(
  p_player_name text, p_booking_type text, p_start_time timestamptz,
  p_duration_minutes integer, p_booking_code text, p_music_genre text default 'rock'
) returns uuid language plpgsql security definer set search_path to ''
as $fn$
declare v_id uuid;
begin
  if public.simulator_livestream_music_enabled() is distinct from true then
    raise exception 'Livestream music is not available yet. Refresh the booking page.';
  end if;
  if p_booking_type is null or p_booking_type not in ('livestream','livestream_practice') then
    raise exception 'Music can only be selected for livestreams.';
  end if;
  if p_music_genre is null or p_music_genre not in ('mix','country','rock','pop','hiphop','classic_rock','electronic','blues','instrumental','none') then
    raise exception 'Invalid music genre.';
  end if;
  -- Existing RPC checks league booking code, time alignment, duration and overlaps.
  v_id := public.book_simulator_calendar(p_player_name,p_booking_type,p_start_time,p_duration_minutes,p_booking_code);
  update public.simulator_bookings set music_genre=p_music_genre where id=v_id;
  if not found then raise exception 'Reservation not confirmed.'; end if;
  return v_id;
end
$fn$;

create or replace function public.enable_simulator_livestream_music(
  p_booking_id uuid, p_booking_code text, p_music_genre text default 'rock'
) returns boolean language plpgsql security definer set search_path to ''
as $fn$
begin
  if public.simulator_livestream_music_enabled() is distinct from true then
    raise exception 'Livestream music is not available yet. Refresh the booking page.';
  end if;
  if p_music_genre is null or p_music_genre not in ('mix','country','rock','pop','hiphop','classic_rock','electronic','blues','instrumental','none') then
    raise exception 'Invalid music genre.';
  end if;
  -- Only upgrade a future reservation once. An idempotent legacy RPC must
  -- never turn into an edit endpoint for someone else's existing stream.
  perform 1 from public.simulator_bookings
    where id=p_booking_id and start_time>clock_timestamp()
      and booking_type::text not in ('livestream','livestream_practice')
    for update;
  if not found then raise exception 'Livestream was not confirmed.'; end if;
  if public.enable_simulator_livestream(p_booking_id,p_booking_code) is distinct from true then
    raise exception 'Livestream was not confirmed.';
  end if;
  update public.simulator_bookings set music_genre=p_music_genre
    where id=p_booking_id and start_time>clock_timestamp() and booking_type::text in ('livestream','livestream_practice');
  if not found then raise exception 'Livestream was not confirmed.'; end if;
  return true;
end
$fn$;

revoke all on function public.simulator_livestream_music_enabled() from public, anon, authenticated;
revoke all on function public.book_simulator_calendar_music(text,text,timestamptz,integer,text,text) from public, anon, authenticated;
revoke all on function public.enable_simulator_livestream_music(uuid,text,text) from public, anon, authenticated;
grant execute on function public.simulator_livestream_music_enabled() to anon, authenticated;
-- Do not expose either wrapper to a client role lacking its original RPC.
do $permissions$
declare client_role text;
begin
  foreach client_role in array array['anon','authenticated'] loop
    if has_function_privilege(client_role,'public.book_simulator_calendar(text,text,timestamptz,integer,text)','EXECUTE') then
      execute format('grant execute on function public.book_simulator_calendar_music(text,text,timestamptz,integer,text,text) to %I',client_role);
    end if;
    if has_function_privilege(client_role,'public.enable_simulator_livestream(uuid,text)','EXECUTE') then
      execute format('grant execute on function public.enable_simulator_livestream_music(uuid,text,text) to %I',client_role);
    end if;
  end loop;
end
$permissions$;

notify pgrst, 'reload schema';
commit;

-- Confirm the feature remains OFF:
select public.simulator_livestream_music_enabled() as music_enabled;

-- Only AFTER the PC tests pass, run the following separately:
-- create or replace function public.simulator_livestream_music_enabled()
-- returns boolean language sql stable set search_path to ''
-- as $fn$ select true $fn$;
-- notify pgrst, 'reload schema';
-- To disable again, replace true with false. Run no changes during a match.
