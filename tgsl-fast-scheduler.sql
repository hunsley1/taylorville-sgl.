-- Stage 2: install the dispatcher after direct status is verified.
-- Requires Supabase Cron, pg_net and Vault. Never store a token in source code.
-- Create a Vault secret named tgsl_github_dispatch_token through the dashboard.
-- Fine-grained GitHub token: only hunsley1/taylorville-sgl., Actions: Read and write.
-- Activation is intentionally separate from this migration.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;
create schema if not exists tgsl_private;
revoke all on schema tgsl_private from public,anon,authenticated;

create or replace function tgsl_private.dispatch_workflow(p_workflow text, p_ref text)
returns bigint language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare token text; req bigint;
begin
  if not ((p_workflow='youtube-live.yml' and p_ref='cloudflare-test') or
    (p_ref='main' and p_workflow in ('sgt-import.yml','sgt-par3-import.yml','sgt-skins-import.yml','sgt-tournament-discovery.yml'))) then
    raise exception 'Unauthorized workflow/ref';
  end if;
  select decrypted_secret into token from vault.decrypted_secrets where name='tgsl_github_dispatch_token';
  if token is null or length(token)<10 then return null; end if;
  select net.http_post(
     url := 'https://api.github.com/repos/hunsley1/taylorville-sgl./actions/workflows/' || p_workflow || '/dispatches',
     headers := jsonb_build_object('Authorization','Bearer '||token,'Accept','application/vnd.github+json',
       'X-GitHub-Api-Version','2022-11-28','Content-Type','application/json'),
     body := jsonb_build_object('ref',p_ref),
     timeout_milliseconds := 10000
  ) into req;
  return req;
end;
$$;
revoke all on function tgsl_private.dispatch_workflow(text,text) from public,anon,authenticated;

create or replace function tgsl_private.dispatch_tick()
returns void language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  m bigint := floor(extract(epoch from clock_timestamp())/60)::bigint;
  active_sessions integer;
  has_open_week boolean;
  has_tournaments boolean;
  near_livestream_booking boolean;
  last_live boolean;
begin
  if not pg_try_advisory_xact_lock(942781339) then return; end if;
  select count(*) into active_sessions from public.sgl_sessions where status='active';
  select exists(
    select 1 from public.sgl_weeks w join public.sgl_sessions s on s.id=w.session_id
    where s.status='active' and not w.finalized
  ), exists(
    select 1 from public.sgl_weeks w join public.sgl_sessions s on s.id=w.session_id
    where s.status='active' and not w.finalized and w.tournament_1_id is not null and w.tournament_2_id is not null
  ) into has_open_week,has_tournaments;
  select exists(select 1 from public.simulator_bookings
    where booking_type ilike 'livestream%' and start_time <= now()+interval '15 minutes'
    and end_time >= now()-interval '15 minutes') into near_livestream_booking;
  select exists (select 1 from public.tgsl_live_status where live and confirmed
    and checked_at > now()-interval '5 minutes') into last_live;

  if near_livestream_booking or last_live or mod(m,5)=0 then
    perform tgsl_private.dispatch_workflow('youtube-live.yml','cloudflare-test');
  end if;
  if active_sessions=1 and has_open_week then
    if mod(m,10)=0 then
      perform tgsl_private.dispatch_workflow('sgt-tournament-discovery.yml','main');
    end if;
    if has_tournaments then
      if mod(m,2)=1 then
        perform tgsl_private.dispatch_workflow('sgt-import.yml','main');
      end if;
      if mod(m,5)=2 then
        perform tgsl_private.dispatch_workflow('sgt-par3-import.yml','main');
      end if;
      if mod(m,5)=4 then
        perform tgsl_private.dispatch_workflow('sgt-skins-import.yml','main');
      end if;
    end if;
  end if;
end;
$$;
revoke all on function tgsl_private.dispatch_tick() from public,anon,authenticated;
commit;

-- ACTIVATE only after a successful manual dispatch and YouTube quota review:
-- select cron.schedule('tgsl-fast-dispatch', '* * * * *', 'select tgsl_private.dispatch_tick()');
-- DISABLE if needed:
-- select cron.unschedule('tgsl-fast-dispatch');
