-- Taylorville SGL: five-minute tee times, livestream upgrades and organizer titles.
-- Paste the entire file into the Supabase SQL editor and Run once.
-- It is transactional. If an existing password check cannot be verified, it rolls back
-- rather than granting calendar-title permissions using a guessed setting.
begin;

-- Validate the existing shared booking-code authentication and locate the exact
-- organizer password setting used by the existing cancellation RPC.
do $guard$
declare
  booking_def text;
  cancellation_def text;
  admin_setting text;
  candidate_count integer;
  password_hash text;
begin
  select pg_catalog.pg_get_functiondef('public.book_simulator(text,text,timestamp with time zone,integer,text)'::regprocedure) into booking_def;
  select pg_catalog.pg_get_functiondef('public.cancel_simulator_booking(uuid,text)'::regprocedure) into cancellation_def;
  if position('extensions.crypt' in lower(booking_def)) = 0
    or position('booking_code' in lower(booking_def)) = 0
    or position('extensions.crypt' in lower(cancellation_def)) = 0 then
    raise exception 'Existing booking/admin password verification differs from the expected crypt-based implementation. No changes applied; inspect both existing functions first.';
  end if;
  select count(distinct m[1]), min(m[1])
    into candidate_count, admin_setting
    from pg_catalog.regexp_matches(cancellation_def, 'setting_name[[:space:]]*=[[:space:]]*''([^'']+)''', 'gi') as m
    where lower(m[1]) <> 'booking_code' and lower(m[1]) ~ '(admin|cancel|organizer)';
  if candidate_count <> 1 then
    raise exception 'Could not uniquely identify the existing organizer password setting. No changes applied; inspect cancel_simulator_booking first.';
  end if;
  select setting_hash into password_hash
    from public.league_settings where setting_name = admin_setting;
  if password_hash is null or length(password_hash) < 20 then
    raise exception 'Organizer password hash is missing. No changes applied.';
  end if;
  select setting_hash into password_hash from public.league_settings where setting_name='booking_code';
  if password_hash is null or length(password_hash) < 20 then
    raise exception 'League booking code hash is missing. No changes applied.';
  end if;
  -- Build a private helper tied to the existing organizer setting. Its only callers
  -- will be the two security-definer event mutation functions below.
  execute format($definition$
    create or replace function public.simulator_calendar_require_admin(p_password text)
    returns void language plpgsql security definer set search_path to ''
    as $fn$
    declare v_hash text;
    begin
      select setting_hash into v_hash from public.league_settings where setting_name = %L;
      if v_hash is null or p_password is null or extensions.crypt(p_password, v_hash) is distinct from v_hash then
        raise exception 'Incorrect organizer admin password.';
      end if;
    end
    $fn$
  $definition$, admin_setting);
end
$guard$;

revoke all on function public.simulator_calendar_require_admin(text) from public, anon, authenticated;

-- Preserve the existing exclusion constraint no_overlapping_bookings, all current
-- reservations, existing cancellation procedures and the old booking RPC.
alter table public.simulator_bookings
  drop constraint if exists valid_booking_duration;
alter table public.simulator_bookings
  add constraint valid_booking_duration check (
    end_time - start_time >= interval '5 minutes'
    and end_time - start_time <= interval '6 hours'
    and mod(extract(epoch from end_time - start_time), 300) = 0
  );

-- Separate RPC allows the new calendar to use 5-minute slots without breaking old
-- app clients. The database's exclusion constraint remains the overlap authority.
create or replace function public.book_simulator_calendar(
  p_player_name text, p_booking_type text, p_start_time timestamptz,
  p_duration_minutes integer, p_booking_code text
) returns uuid
language plpgsql security definer set search_path to ''
as $fn$
declare
  v_hash text;
  v_booking_id uuid;
begin
  select setting_hash into v_hash from public.league_settings where setting_name = 'booking_code';
  if v_hash is null or p_booking_code is null or extensions.crypt(p_booking_code, v_hash) is distinct from v_hash then
    raise exception 'Incorrect league booking code.';
  end if;
  if p_player_name is null or length(btrim(p_player_name)) = 0 or length(btrim(p_player_name)) > 80 then
    raise exception 'Enter a valid player name (1–80 characters).';
  end if;
  if p_booking_type is null or p_booking_type not in ('league','livestream','practice','livestream_practice','warmup') then
    raise exception 'Invalid booking type.';
  end if;
  if p_start_time is null or not isfinite(p_start_time) or p_start_time <= now() or mod(extract(epoch from p_start_time),300) <> 0 then
    raise exception 'Choose a future start time on a five-minute interval.';
  end if;
  if p_duration_minutes is null or p_duration_minutes < 5 or p_duration_minutes > 360 or mod(p_duration_minutes,5) <> 0 then
    raise exception 'Duration must be 5 minutes to 6 hours, in five-minute increments.';
  end if;
  insert into public.simulator_bookings(player_name,booking_type,start_time,end_time)
  values(btrim(p_player_name),p_booking_type,p_start_time,p_start_time + make_interval(mins => p_duration_minutes))
  returning id into v_booking_id;
  return v_booking_id;
end
$fn$;

-- Livestream add-on: preserve the original booking ID, player and time range.
-- The existing livestream automation already recognizes these booking_type values.
create or replace function public.enable_simulator_livestream(p_booking_id uuid,p_booking_code text)
returns boolean language plpgsql security definer set search_path to ''
as $fn$
declare
  v_hash text;
  v_type text;
  v_start timestamptz;
begin
  select setting_hash into v_hash from public.league_settings where setting_name='booking_code';
  if v_hash is null or p_booking_code is null or extensions.crypt(p_booking_code, v_hash) is distinct from v_hash then
    raise exception 'Incorrect league booking code.';
  end if;
  select booking_type,start_time into v_type,v_start from public.simulator_bookings where id=p_booking_id for update;
  if not found then raise exception 'Reservation not found.'; end if;
  if v_start <= now() then raise exception 'Livestreams must be enabled before a reservation starts.'; end if;
  if v_type in ('livestream','livestream_practice') then return true; end if;
  if v_type not in ('league','practice','warmup') or v_type is null then
    raise exception 'This reservation is not eligible for a livestream.';
  end if;
  update public.simulator_bookings
     set booking_type = case when v_type='practice' then 'livestream_practice' else 'livestream' end
   where id=p_booking_id;
  return found;
end
$fn$;

-- Calendar titles are public, informational all-day events. They never create
-- physical simulator reservations or modify weekly standings.
create table if not exists public.simulator_calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  start_date date not null,
  end_date date not null,
  created_at timestamptz not null default now(),
  constraint simulator_calendar_event_range check (
    isfinite(start_date) and isfinite(end_date) and end_date >= start_date and end_date - start_date <= 365
  )
);
alter table public.simulator_calendar_events enable row level security;
revoke all on table public.simulator_calendar_events from public, anon, authenticated;
grant select on table public.simulator_calendar_events to anon, authenticated;
drop policy if exists calendar_events_public_read on public.simulator_calendar_events;
create policy calendar_events_public_read on public.simulator_calendar_events for select to anon, authenticated using (true);

create or replace function public.save_simulator_calendar_event(
  p_event_id uuid, p_title text, p_start_date date, p_end_date date, p_admin_password text
) returns uuid language plpgsql security definer set search_path to ''
as $fn$
declare v_id uuid;
begin
  perform public.simulator_calendar_require_admin(p_admin_password);
  if p_title is null or char_length(btrim(p_title)) not between 1 and 80 then
    raise exception 'Enter an event title (1–80 characters).';
  end if;
  if p_start_date is null or p_end_date is null or not isfinite(p_start_date) or not isfinite(p_end_date)
    or p_end_date < p_start_date or p_end_date - p_start_date > 365 then
    raise exception 'Choose a valid date range of up to 366 days.';
  end if;
  if p_event_id is null then
    insert into public.simulator_calendar_events(title,start_date,end_date)
    values(btrim(p_title),p_start_date,p_end_date) returning id into v_id;
  else
    update public.simulator_calendar_events set title=btrim(p_title),start_date=p_start_date,end_date=p_end_date
    where id=p_event_id returning id into v_id;
    if not found then raise exception 'Calendar title not found.'; end if;
  end if;
  return v_id;
end
$fn$;

create or replace function public.delete_simulator_calendar_event(p_event_id uuid,p_admin_password text)
returns boolean language plpgsql security definer set search_path to ''
as $fn$
begin
  perform public.simulator_calendar_require_admin(p_admin_password);
  delete from public.simulator_calendar_events where id=p_event_id;
  return found;
end
$fn$;

create or replace function public.simulator_calendar_capabilities()
returns jsonb language sql stable set search_path to ''
as $fn$ select jsonb_build_object('interval_minutes',5,'livestream_upgrade',true,'calendar_titles',true) $fn$;

revoke all on function public.book_simulator_calendar(text,text,timestamptz,integer,text) from public, anon, authenticated;
revoke all on function public.enable_simulator_livestream(uuid,text) from public, anon, authenticated;
revoke all on function public.save_simulator_calendar_event(uuid,text,date,date,text) from public, anon, authenticated;
revoke all on function public.delete_simulator_calendar_event(uuid,text) from public, anon, authenticated;
revoke all on function public.simulator_calendar_capabilities() from public, anon, authenticated;
grant execute on function public.book_simulator_calendar(text,text,timestamptz,integer,text) to anon, authenticated;
grant execute on function public.enable_simulator_livestream(uuid,text) to anon, authenticated;
grant execute on function public.save_simulator_calendar_event(uuid,text,date,date,text) to anon, authenticated;
grant execute on function public.delete_simulator_calendar_event(uuid,text) to anon, authenticated;
grant execute on function public.simulator_calendar_capabilities() to anon, authenticated;

-- Prevent accidental installation on a database lacking the original exclusion
-- constraint. The migration must not introduce literal overlapping tee times.
do $guard$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid='public.simulator_bookings'::regclass and conname='no_overlapping_bookings' and contype='x'
  ) then raise exception 'Required no_overlapping_bookings exclusion constraint not found. No changes applied.'; end if;
end
$guard$;
notify pgrst, 'reload schema';
commit;

-- After successful completion the last query should return the three enabled features.
select public.simulator_calendar_capabilities() as calendar_features;
