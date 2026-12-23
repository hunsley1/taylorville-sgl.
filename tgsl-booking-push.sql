-- TGSL optional Web Push. Apply once in Supabase SQL Editor.
-- Existing bookings, policies, booking RPCs and livestream/score jobs remain unchanged.
begin;
set local lock_timeout='3s';
create schema if not exists tgsl_private;
revoke all on schema tgsl_private from public, anon, authenticated;
create table if not exists tgsl_private.push_keys (
  singleton boolean primary key default true check(singleton),
  public_key text not null, private_key text not null
);
create table if not exists tgsl_private.push_devices (
  token uuid primary key, endpoint text unique not null,
  subscription jsonb not null, booked boolean not null, canceled boolean not null,
  last_test timestamptz, check(booked or canceled)
);
create table if not exists tgsl_private.push_queue (
  id bigint generated always as identity primary key,
  token uuid not null references tgsl_private.push_devices(token) on delete cascade,
  kind text not null check(kind in ('booked','canceled','test')),
  booking_id uuid, start_time timestamptz, end_time timestamptz,
  created_at timestamptz not null default now(), next_attempt timestamptz not null default now(),
  attempts integer not null default 0
);
alter table tgsl_private.push_keys enable row level security;
alter table tgsl_private.push_devices enable row level security;
alter table tgsl_private.push_queue enable row level security;
create index if not exists push_queue_due on tgsl_private.push_queue(next_attempt);
revoke all on tgsl_private.push_keys,tgsl_private.push_devices,tgsl_private.push_queue from public,anon,authenticated;

create or replace function public.tgsl_push_public_key()
returns text language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select public_key from tgsl_private.push_keys where singleton;
$$;
create or replace function public.tgsl_push_status(p_token uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
  select jsonb_build_object('booked',booked,'canceled',canceled) from tgsl_private.push_devices where token=p_token;
$$;
create or replace function public.tgsl_push_save(p_token uuid,p_subscription jsonb,p_booked boolean,p_canceled boolean,p_code text)
returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare ep text:=p_subscription->>'endpoint'; h text;
begin
  if p_token is null or not coalesce(p_booked or p_canceled,false) or
    p_booked is null or p_canceled is null or length(coalesce(ep,'')) not between 20 and 2048
    or ep !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com|[a-z0-9-]+[.]push[.]apple[.]com|[a-z0-9-]+[.]notify[.]windows[.]com)/'
    or coalesce(p_subscription#>>'{keys,p256dh}','') !~ '^[A-Za-z0-9_-]{87}$'
    or coalesce(p_subscription#>>'{keys,auth}','') !~ '^[A-Za-z0-9_-]{22}$'
    or length(p_subscription::text)>4096 then raise exception 'Invalid subscription'; end if;
  if not exists(select 1 from tgsl_private.push_devices where token=p_token) then
    select setting_hash into h from public.league_settings where setting_name='booking_code';
    if h is null or p_code is null or length(p_code)>256 or extensions.crypt(p_code,h) is distinct from h then
      raise exception 'Invalid league code';
    end if;
    delete from tgsl_private.push_devices where endpoint=ep and token<>p_token;
  end if;
  insert into tgsl_private.push_devices(token,endpoint,subscription,booked,canceled)
  values(p_token,ep,p_subscription,p_booked,p_canceled)
  on conflict(token) do update set endpoint=excluded.endpoint,subscription=excluded.subscription,booked=excluded.booked,canceled=excluded.canceled;
  delete from tgsl_private.push_queue where token=p_token and ((kind='booked' and not p_booked) or (kind='canceled' and not p_canceled));
  return true;
end;
$$;
create or replace function public.tgsl_push_disable(p_token uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  delete from tgsl_private.push_devices where token=p_token;
  return true;
end;
$$;
create or replace function public.tgsl_push_test(p_token uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  update tgsl_private.push_devices set last_test=now() where token=p_token and (last_test is null or last_test<now()-interval '1 minute');
  if not found then raise exception 'Test unavailable; wait one minute'; end if;
  insert into tgsl_private.push_queue(token,kind) values(p_token,'test');
  return true;
end;
$$;
create or replace function public.tgsl_push_server_keys(p_public text,p_private text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if coalesce(p_public,'') !~ '^[A-Za-z0-9_-]{87}$' or coalesce(p_private,'') !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Invalid VAPID key'; end if;
  insert into tgsl_private.push_keys(singleton,public_key,private_key)
  values(true,p_public,p_private) on conflict(singleton) do nothing;
  return (select jsonb_build_object('publicKey',public_key,'privateKey',private_key) from tgsl_private.push_keys where singleton);
end;
$$;
create or replace function public.tgsl_push_claim()
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare claimed jsonb;
begin
  delete from tgsl_private.push_queue where created_at<now()-interval '20 minutes' or attempts>=4 or (end_time is not null and end_time<=now());
  with picked as (
    select q.id from tgsl_private.push_queue q where q.next_attempt<=now() order by q.id limit 20 for update skip locked
  ), leased as (
    update tgsl_private.push_queue q set attempts=q.attempts+1,next_attempt=now()+interval '3 minutes'
    from picked where q.id=picked.id returning q.*
  ) select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'kind',l.kind,'booking_id',l.booking_id,
    'start_time',l.start_time,'end_time',l.end_time,'subscription',d.subscription)),'[]'::jsonb)
    into claimed from leased l join tgsl_private.push_devices d on d.token=l.token
    where l.kind='test' or (l.kind='booked' and d.booked) or (l.kind='canceled' and d.canceled);
  return claimed;
end;
$$;
create or replace function public.tgsl_push_finish(p_job bigint,p_result text)
returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if p_result='sent' then delete from tgsl_private.push_queue where id=p_job;
  elsif p_result='expired' then delete from tgsl_private.push_devices where token=(select token from tgsl_private.push_queue where id=p_job);
  elsif p_result='retry' then update tgsl_private.push_queue set next_attempt=now()+interval '1 minute' where id=p_job;
  else raise exception 'Invalid delivery result'; end if;
  return true;
end;
$$;
revoke all on function public.tgsl_push_public_key(),public.tgsl_push_status(uuid),public.tgsl_push_save(uuid,jsonb,boolean,boolean,text),public.tgsl_push_disable(uuid),public.tgsl_push_test(uuid),public.tgsl_push_server_keys(text,text),public.tgsl_push_claim(),public.tgsl_push_finish(bigint,text) from public,anon,authenticated;
grant execute on function public.tgsl_push_public_key(),public.tgsl_push_status(uuid),public.tgsl_push_save(uuid,jsonb,boolean,boolean,text),public.tgsl_push_disable(uuid),public.tgsl_push_test(uuid) to anon,authenticated;
grant execute on function public.tgsl_push_server_keys(text,text),public.tgsl_push_claim(),public.tgsl_push_finish(bigint,text) to service_role;

create or replace function tgsl_private.queue_booking_alert()
returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare b public.simulator_bookings%rowtype; k text;
begin
  if tg_op='INSERT' then b:=new; k:='booked'; else b:=old; k:='canceled'; end if;
  if b.end_time>now() and b.booking_type<>'blocked' then
    insert into tgsl_private.push_queue(token,kind,booking_id,start_time,end_time)
    select token,k,b.id,b.start_time,b.end_time from tgsl_private.push_devices
    where (k='booked' and booked) or (k='canceled' and canceled);
  end if;
  return null;
exception when others then
  -- Failure of an optional alert must never prevent a successful reservation.
  raise warning 'TGSL notification queue failed; booking remains unaffected';
  return null;
end;
$$;
revoke all on function tgsl_private.queue_booking_alert() from public,anon,authenticated;
drop trigger if exists tgsl_booking_push on public.simulator_bookings;
create trigger tgsl_booking_push after insert or delete on public.simulator_bookings for each row execute function tgsl_private.queue_booking_alert();
create or replace function tgsl_private.push_tick()
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare t text;
begin
  delete from tgsl_private.push_queue where created_at<now()-interval '20 minutes' or attempts>=4 or (end_time is not null and end_time<=now());
  if exists(select 1 from tgsl_private.push_keys) and not exists(select 1 from tgsl_private.push_queue where next_attempt<=now()) then return; end if;
  select decrypted_secret into t from vault.decrypted_secrets where name='tgsl_github_dispatch_token';
  if t is null then return; end if;
  perform net.http_post(url:='https://api.github.com/repos/hunsley1/taylorville-sgl./actions/workflows/tgsl-booking-push.yml/dispatches',
   headers:=jsonb_build_object('Authorization','Bearer '||t,'Accept','application/vnd.github+json','Content-Type','application/json','X-GitHub-Api-Version','2022-11-28'),
   body:=jsonb_build_object('ref','main'),timeout_milliseconds:=10000);
end;
$$;
revoke all on function tgsl_private.push_tick() from public,anon,authenticated;
commit;

-- Activate separately after the workflow is deployed:
-- select cron.schedule('tgsl-booking-push','* * * * *','select tgsl_private.push_tick()');
-- Rollback: select cron.unschedule('tgsl-booking-push'); drop trigger tgsl_booking_push on public.simulator_bookings;
