-- TGSL livestream music preferences (staged; does not start/play audio).
-- Install only when no livestream is in progress. Existing bookings and RPCs are preserved.
-- The feature stays disabled until the simulator PC has passed the audio tests.
begin;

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

do $check$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid='public.simulator_bookings'::regclass
      and conname='simulator_bookings_music_genre_valid'
  ) then
    alter table public.simulator_bookings add constraint simulator_bookings_music_genre_valid
      check (music_genre is null or music_genre in ('mix','country','rock','pop','hiphop','blues','instrumental','none'));
  end if;
end
$check$;

-- Keep the feature off until the PC integration is installed and verified.
create or replace function public.simulator_livestream_music_enabled()
returns boolean language sql stable set search_path to ''
as $fn$ select false $fn$;

create or replace function public.book_simulator_calendar_music(
  p_player_name text, p_booking_type text, p_start_time timestamptz,
  p_duration_minutes integer, p_booking_code text, p_music_genre text
) returns uuid language plpgsql security definer set search_path to ''
as $fn$
declare v_id uuid;
begin
  if not public.simulator_livestream_music_enabled() then
    raise exception 'Livestream music is not available yet. Refresh the booking page.';
  end if;
  if p_booking_type is null or p_booking_type not in ('livestream','livestream_practice') then
    raise exception 'Music can only be selected for livestreams.';
  end if;
  if p_music_genre is null or p_music_genre not in ('mix','country','rock','pop','hiphop','blues','instrumental','none') then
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
  p_booking_id uuid, p_booking_code text, p_music_genre text
) returns boolean language plpgsql security definer set search_path to ''
as $fn$
begin
  if not public.simulator_livestream_music_enabled() then
    raise exception 'Livestream music is not available yet. Refresh the booking page.';
  end if;
  if p_music_genre is null or p_music_genre not in ('mix','country','rock','pop','hiphop','blues','instrumental','none') then
    raise exception 'Invalid music genre.';
  end if;
  -- Existing RPC validates the code, locks the row, and refuses started bookings.
  if public.enable_simulator_livestream(p_booking_id,p_booking_code) is distinct from true then
    raise exception 'Livestream was not confirmed.';
  end if;
  update public.simulator_bookings set music_genre=p_music_genre
    where id=p_booking_id and booking_type in ('livestream','livestream_practice');
  if not found then raise exception 'Livestream was not confirmed.'; end if;
  return true;
end
$fn$;

revoke all on function public.simulator_livestream_music_enabled() from public, anon, authenticated;
revoke all on function public.book_simulator_calendar_music(text,text,timestamptz,integer,text,text) from public, anon, authenticated;
revoke all on function public.enable_simulator_livestream_music(uuid,text,text) from public, anon, authenticated;
grant execute on function public.simulator_livestream_music_enabled() to anon, authenticated;
grant execute on function public.book_simulator_calendar_music(text,text,timestamptz,integer,text,text) to anon, authenticated;
grant execute on function public.enable_simulator_livestream_music(uuid,text,text) to anon, authenticated;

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
