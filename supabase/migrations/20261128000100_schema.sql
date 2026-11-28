create schema if not exists private;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
revoke all on schema private from public, anon, authenticated;

create type private.member_role as enum ('student','moderator','admin');
create type private.prayer as enum ('fajr','dhuhr','asr','maghrib','isha');
create type private.lifecycle as enum ('DRAFT','SCHEDULED','GATHERING','STARTED','COMPLETED','CANCELLED','EXPIRED','UNCLOSED');
create type private.attendance_state as enum ('INTENDING','ON_THE_WAY','PRESENT','LEFT','WITHDRAWN');

create table private.residences (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  room text not null check (char_length(room) between 2 and 120),
  timezone text not null default 'Africa/Algiers' check (timezone = 'Africa/Algiers'),
  registration boolean not null default true,
  invitation_required boolean not null default true,
  display_enabled boolean not null default false,
  way_before int not null default 15 check (way_before between 1 and 120),
  arrival_before int not null default 30 check (arrival_before between 1 and 180),
  way_timeout int not null default 20 check (way_timeout between 1 and 180),
  presence_timeout int not null default 45 check (presence_timeout between 1 and 240),
  grace int not null default 30 check (grace between 5 and 180),
  retention int not null default 24 check (retention between 1 and 24),
  gathering_threshold int not null default 2 check (gathering_threshold between 1 and 20),
  created_at timestamptz not null default now()
);
create table private.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 100),
  username text not null unique check (username ~ '^[a-z][a-z0-9_]{2,23}$'),
  privacy_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table private.memberships (
  user_id uuid not null references private.profiles on delete cascade,
  residence_id uuid not null references private.residences on delete cascade,
  role private.member_role not null default 'student',
  suspended boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id,residence_id)
);
create index membership_residence on private.memberships(residence_id,user_id);
create table private.invitations (
  id uuid primary key default gen_random_uuid(),
  residence_id uuid not null references private.residences on delete cascade,
  digest bytea not null unique,
  expires_at timestamptz not null,
  max_uses int check (max_uses > 0),
  uses int not null default 0,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);
create table private.weeks (
  id uuid primary key default gen_random_uuid(),
  residence_id uuid not null references private.residences on delete cascade,
  start_date date not null,
  published_at timestamptz,
  revision int not null default 0,
  created_by uuid references private.profiles on delete set null,
  unique (residence_id,start_date),
  unique (id,residence_id)
);
create table private.sessions (
  id uuid primary key default gen_random_uuid(),
  residence_id uuid not null references private.residences on delete cascade,
  week_id uuid not null,
  prayer private.prayer not null,
  prayer_date date not null,
  at timestamptz not null,
  adhan timestamptz check (adhan <= at),
  state private.lifecycle not null default 'DRAFT',
  booking_open boolean not null default true,
  reason text check (char_length(reason) <= 300),
  started_at timestamptz,
  closed_at timestamptz,
  recorded_present int check (recorded_present >= 3),
  revision int not null default 0,
  notification_revision int not null default 0,
  updated_at timestamptz not null default now(),
  foreign key (week_id,residence_id) references private.weeks(id,residence_id) on delete cascade,
  unique (residence_id,prayer_date,prayer),
  check ((at at time zone 'Africa/Algiers')::date = prayer_date)
);
create index session_timeline on private.sessions(residence_id,at);
create index session_jobs on private.sessions(state,at) where state in ('SCHEDULED','GATHERING','STARTED');
create table private.attendance (
  session_id uuid not null references private.sessions on delete cascade,
  user_id uuid not null references private.profiles on delete cascade,
  state private.attendance_state not null,
  updated_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (session_id,user_id)
);
create index attendance_expiry on private.attendance(expires_at) where expires_at is not null;
create table private.announcements (
  id uuid primary key default gen_random_uuid(),
  residence_id uuid not null references private.residences on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 100),
  content text not null check (char_length(btrim(content)) between 2 and 3000),
  category text not null check (category in ('general','schedule','alert','activity','maintenance')),
  status text not null check (status in ('draft','published','archived')),
  pinned boolean not null default false,
  urgent boolean not null default false,
  notify boolean not null default false,
  notice_sent_at timestamptz,
  starts_at timestamptz not null default now(),
  ends_at timestamptz check (ends_at > starts_at),
  created_at timestamptz not null default now()
);
create index announcements_residence on private.announcements(residence_id,starts_at);
create table private.preferences (
  user_id uuid not null,
  residence_id uuid not null,
  reminders private.prayer[] not null default '{}',
  openings boolean not null default false,
  gathering boolean not null default false,
  changes boolean not null default true,
  announcements boolean not null default true,
  primary key (user_id,residence_id),
  foreign key (user_id,residence_id) references private.memberships on delete cascade
);
create table private.notifications (
  id uuid primary key default gen_random_uuid(),
  residence_id uuid not null,
  user_id uuid not null,
  session_id uuid references private.sessions on delete set null,
  kind text not null,
  title text not null,
  message text not null,
  dedup_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  foreign key (user_id,residence_id) references private.memberships on delete cascade,
  unique (user_id,dedup_key)
);
create index notification_inbox on private.notifications(user_id,residence_id,created_at desc);
create table private.reports (
  id uuid primary key default gen_random_uuid(),
  residence_id uuid not null references private.residences on delete cascade,
  user_id uuid references private.profiles on delete set null,
  category text not null check (category in ('problem','suggestion','deletion')),
  message text not null check (char_length(btrim(message)) between 3 and 2000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index one_pending_deletion on private.reports(user_id) where category = 'deletion' and resolved_at is null;
create table private.audit (
  id bigint generated always as identity primary key,
  residence_id uuid not null references private.residences on delete cascade,
  actor_id uuid references private.profiles on delete set null,
  action text not null,
  resource text not null,
  resource_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index recent_audit on private.audit(residence_id,id desc);
create table private.auth_limits (
  key text primary key,
  attempts int not null,
  resets_at timestamptz not null
);
create table private.recovery (
  digest bytea primary key,
  user_id uuid not null unique references private.profiles on delete cascade,
  expires_at timestamptz not null
);

do $$
declare table_name text;
begin
  for table_name in select tablename from pg_tables where schemaname = 'private' loop
    execute format('alter table private.%I enable row level security', table_name);
  end loop;
end $$;

create function private.require_role(r uuid, minimum private.member_role default 'student')
returns void language plpgsql volatile security definer set search_path = pg_catalog, private as $$
declare actual private.member_role;
begin
  if not private.session_live() then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  select m.role into actual from private.memberships m
  where m.residence_id = r and m.user_id = auth.uid() and not m.suspended for share;
  if actual is null or actual < minimum then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
end $$;

create function private.session_live()
returns boolean language sql stable security definer set search_path=pg_catalog,private as $$
  select exists(select 1 from auth.sessions s where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id');
$$;

create function private.log_action(r uuid, event text, kind text, target uuid, info jsonb default '{}')
returns void language sql security definer set search_path = pg_catalog, private as $$
  insert into private.audit(residence_id,actor_id,action,resource,resource_id,details)
  values (r,auth.uid(),event,kind,target,info);
$$;

create function private.invalidate(r uuid, kind text default 'coordination')
returns void language sql security definer set search_path = pg_catalog, private as $$
  select realtime.send('{}'::jsonb, kind, 'residence:' || r::text, true);
$$;
alter table realtime.messages enable row level security;
create function public.jamaa_can_receive(topic text)
returns boolean language sql stable security definer set search_path = pg_catalog, private as $$
  select private.session_live() and exists(select 1 from private.memberships m where m.user_id=auth.uid()
    and not m.suspended and topic = 'residence:' || m.residence_id::text);
$$;
create policy jamaa_private_broadcast on realtime.messages for select to authenticated
using (extension = 'broadcast' and public.jamaa_can_receive(realtime.topic()));

create function public.jamaa_me()
returns jsonb language sql stable security definer set search_path = pg_catalog, private as $$
  select jsonb_build_object('id',p.id,'full_name',p.full_name,'username',p.username,
    'memberships',coalesce((select jsonb_agg(jsonb_build_object(
      'residence_id',r.id,'name',r.name,'room',r.room,'slug',r.slug,
      'role',m.role,'suspended',m.suspended) order by m.created_at)
      from private.memberships m join private.residences r on r.id=m.residence_id where m.user_id=p.id),'[]'))
  from private.profiles p where p.id=auth.uid() and private.session_live();
$$;

create function public.jamaa_auth_gate(k text, max_attempts int, window_seconds int)
returns boolean language sql volatile security definer set search_path = pg_catalog, private as $$
  insert into private.auth_limits as l (key,attempts,resets_at)
  values (k,1,statement_timestamp() + make_interval(secs => window_seconds))
  on conflict (key) do update set
    attempts=case when l.resets_at <= statement_timestamp() then 1 else least(l.attempts + 1, 100000) end,
    resets_at=case when l.resets_at <= statement_timestamp() then excluded.resets_at else l.resets_at end
  returning attempts <= max_attempts;
$$;

create function private.register_profile()
returns trigger language plpgsql security definer set search_path = pg_catalog, private as $$
declare info jsonb := new.raw_app_meta_data->'jamaa';
declare invitation private.invitations;
declare residence private.residences;
begin
  if info is null then return new; end if;
  if info->>'accepted' is distinct from 'true'
    or coalesce(info->>'username','') !~ '^[a-z][a-z0-9_]{2,23}$'
    or (info->>'username') ~ '^(admin|moderator|support|root|jamaa|supabase|system|staff)'
  then raise exception 'INVALID_REGISTRATION'; end if;
  if length(coalesce(info->>'code_hash','')) > 0 then
    select * into invitation from private.invitations where digest=decode(info->>'code_hash','hex') for update;
    if not found or invitation.revoked or invitation.expires_at <= now()
      or invitation.max_uses <= invitation.uses then raise exception 'INVALID_INVITATION'; end if;
    select * into residence from private.residences where id=invitation.residence_id for share;
    if nullif(info->>'slug','') is not null and info->>'slug' <> residence.slug then
      raise exception 'INVALID_INVITATION';
    end if;
  else
    select * into residence from private.residences where slug = info->>'slug' for share;
    if not found or residence.invitation_required then raise exception 'INVALID_INVITATION'; end if;
  end if;
  if residence.registration is not true then raise exception 'INVALID_INVITATION'; end if;
  insert into private.profiles(id,full_name,username) values (new.id,btrim(info->>'name'),info->>'username');
  insert into private.memberships(user_id,residence_id) values (new.id,residence.id);
  update private.invitations set uses=uses+1 where id=invitation.id;
  return new;
end $$;

create function private.scrub_registration()
returns trigger language plpgsql security definer set search_path = pg_catalog, private as $$
begin
  if new.raw_app_meta_data ? 'jamaa' then
    update auth.users set raw_app_meta_data = raw_app_meta_data - 'jamaa' where id=new.id;
  end if;
  return null;
end $$;
create trigger jamaa_register after insert on auth.users for each row execute function private.register_profile();
create trigger jamaa_scrub after insert on auth.users for each row execute function private.scrub_registration();

create function public.jamaa_identity(login_name text)
returns table(id uuid, email text, email_verified boolean, active boolean)
language sql stable security definer set search_path = pg_catalog, private as $$
  select u.id,u.email::text,u.email_confirmed_at is not null and u.email not like '%@identity.invalid',
    exists(select 1 from private.memberships m where m.user_id=p.id and not m.suspended)
  from private.profiles p join auth.users u on u.id=p.id where p.username=login_name;
$$;

create function public.jamaa_issue_invite(r uuid, until_at timestamptz, allowed int)
returns text language plpgsql security definer set search_path = pg_catalog, private as $$
declare token text := upper(encode(extensions.gen_random_bytes(12),'hex'));
declare entry uuid;
begin
  perform private.require_role(r,'admin');
  if until_at is null or until_at <= now() or until_at > now()+interval '1 year' or allowed not between 1 and 10000 then
    raise exception 'INVALID_INPUT'; end if;
  insert into private.invitations(residence_id,digest,expires_at,max_uses)
    values (r,extensions.digest(token,'sha256'),until_at,allowed) returning id into entry;
  perform private.log_action(r,'invite_created','invitation',entry);
  return token;
end $$;

create function public.jamaa_invites(r uuid, revoke_id uuid default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, private as $$
begin
  perform private.require_role(r,'admin');
  if revoke_id is not null then
    update private.invitations set revoked=true where id=revoke_id and residence_id=r and not revoked;
    if found then perform private.log_action(r,'invite_revoked','invitation',revoke_id); end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(i)-'digest'-'residence_id' order by i.created_at desc),'[]')
    from (select * from private.invitations where residence_id=r order by created_at desc limit 100) i);
end $$;

create function public.jamaa_issue_recovery(r uuid, student uuid)
returns text language plpgsql security definer set search_path = pg_catalog, private as $$
declare token text := encode(extensions.gen_random_bytes(24),'hex');
begin
  perform private.require_role(r,'admin');
  if not exists(select 1 from private.memberships m where m.residence_id=r and m.user_id=student and m.role <> 'admin' and not m.suspended)
    or (select count(*) from private.memberships m where m.user_id=student) <> 1 then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  insert into private.recovery(digest,user_id,expires_at) values(extensions.digest(token,'sha256'),student,now()+interval '20 minutes')
    on conflict (user_id) do update set digest=excluded.digest,expires_at=excluded.expires_at;
  perform private.log_action(r,'assisted_recovery','account',student);
  return token;
end $$;

create function public.jamaa_consume_recovery(token text)
returns uuid language sql volatile security definer set search_path = pg_catalog, private as $$
  delete from private.recovery t where t.digest=extensions.digest(token,'sha256') and t.expires_at > now()
    and exists(select 1 from private.memberships m where m.user_id=t.user_id and not m.suspended)
    returning t.user_id;
$$;

create function public.jamaa_revoke_sessions(target uuid)
returns void language sql volatile security definer set search_path=pg_catalog,private as $$
  delete from auth.sessions where user_id=target;
$$;
