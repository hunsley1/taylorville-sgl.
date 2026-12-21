-- Stage 1: create a single read-only public status row and a service-only publisher.
-- No score, booking or league tables are changed. No jobs are started by this migration.
begin;
create table if not exists public.tgsl_live_status (
  channel_id text primary key check (channel_id = 'UC-WJOLQudbw8xO7WclLjd2Q'),
  live boolean not null,
  confirmed boolean not null,
  video_id text not null default '',
  checked_at timestamptz not null,
  last_search_at timestamptz,
  search_day date not null,
  search_count integer not null default 0 check (search_count between 0 and 60),
  check ((live and confirmed and video_id ~ '^[A-Za-z0-9_-]{11}$') or (not live and video_id = ''))
);
alter table public.tgsl_live_status enable row level security;
revoke all on public.tgsl_live_status from public, anon, authenticated;
grant select (channel_id, live, confirmed, video_id, checked_at) on public.tgsl_live_status to anon, authenticated;
grant select, insert, update on public.tgsl_live_status to service_role;
drop policy if exists tgsl_status_public_read on public.tgsl_live_status;
create policy tgsl_status_public_read on public.tgsl_live_status for select to anon, authenticated using (true);

create or replace function public.tgsl_publish_live_status(
  p_confirmed boolean, p_live boolean, p_video_id text, p_checked_at timestamptz,
  p_last_search_at timestamptz, p_search_day date, p_search_count integer
) returns boolean
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare n integer;
begin
  if p_checked_at is null or p_checked_at > clock_timestamp() + interval '1 minute'
      or p_checked_at < clock_timestamp() - interval '10 minutes' then
    raise exception 'Invalid status timestamp';
  end if;
  insert into public.tgsl_live_status (channel_id,live,confirmed,video_id,checked_at,last_search_at,search_day,search_count)
  values ('UC-WJOLQudbw8xO7WclLjd2Q',p_live,p_confirmed,p_video_id,p_checked_at,p_last_search_at,p_search_day,p_search_count)
  on conflict (channel_id) do update set
    live=excluded.live, confirmed=excluded.confirmed, video_id=excluded.video_id, checked_at=excluded.checked_at,
    last_search_at=excluded.last_search_at, search_day=excluded.search_day,search_count=excluded.search_count
  where tgsl_live_status.checked_at < excluded.checked_at;
  get diagnostics n = row_count;
  return n=1;
end;
$$;
revoke all on function public.tgsl_publish_live_status(boolean,boolean,text,timestamptz,timestamptz,date,integer) from public, anon, authenticated;
grant execute on function public.tgsl_publish_live_status(boolean,boolean,text,timestamptz,timestamptz,date,integer) to service_role;
commit;
