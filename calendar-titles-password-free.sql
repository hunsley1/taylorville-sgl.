-- Applied to production 2026-12-21 at the organizer's request.
-- Calendar titles are public-editable; booking cancellation remains protected.
-- Keep the legacy password parameter for compatibility with existing clients.
begin;

create or replace function public.save_simulator_calendar_event(
  p_event_id uuid, p_title text, p_start_date date, p_end_date date, p_admin_password text
) returns uuid language plpgsql security definer set search_path to ''
as $fn$
declare v_id uuid;
begin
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
  delete from public.simulator_calendar_events where id=p_event_id;
  return found;
end
$fn$;

commit;
