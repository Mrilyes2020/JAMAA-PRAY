-- Telegram bot for residence staff (moderators and admins).
-- The bot never gets its own business logic: jamaa_bot_call runs the existing jamaa_* functions
-- on behalf of the linked account, so role checks, validation and the audit log stay identical.

create table private.telegram_links (
  chat_id bigint primary key,
  user_id uuid not null,
  residence_id uuid not null,
  state jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (user_id,residence_id),
  foreign key (user_id,residence_id) references private.memberships on delete cascade
);
create table private.telegram_codes (
  digest bytea primary key,
  user_id uuid not null,
  residence_id uuid not null,
  expires_at timestamptz not null,
  unique (user_id,residence_id),
  foreign key (user_id,residence_id) references private.memberships on delete cascade
);
alter table private.telegram_links enable row level security;
alter table private.telegram_codes enable row level security;

-- A bot call is live only inside jamaa_bot_call: service-role JWT, bot marker and a matching linked account.
create or replace function private.session_live()
returns boolean language sql stable security definer set search_path=pg_catalog,private as $$
  select exists(select 1 from auth.sessions s where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id')
    or (auth.jwt()->>'role'='service_role' and auth.jwt()->>'jamaa_bot'='true'
      and nullif(current_setting('jamaa.bot_user',true),'')=auth.uid()::text
      and exists(select 1 from private.telegram_links l where l.user_id=auth.uid()));
$$;

-- App side (authenticated): issue a 10-minute link code, read status, unlink.
create function public.jamaa_telegram_code(r uuid)
returns text language plpgsql security definer set search_path=pg_catalog,private as $$
declare token text := upper(encode(extensions.gen_random_bytes(8),'hex'));
begin
  perform private.require_role(r,'moderator');
  insert into private.telegram_codes(digest,user_id,residence_id,expires_at)
  values(extensions.digest(token,'sha256'),auth.uid(),r,now()+interval '10 minutes')
  on conflict (user_id,residence_id) do update set digest=excluded.digest,expires_at=excluded.expires_at;
  perform private.log_action(r,'telegram_code','account',auth.uid());
  return token;
end $$;

create function public.jamaa_telegram_status(r uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  return jsonb_build_object('linked',exists(select 1 from private.telegram_links l
    where l.user_id=auth.uid() and l.residence_id=r));
end $$;

create function public.jamaa_telegram_unlink(r uuid)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  delete from private.telegram_links where user_id=auth.uid() and residence_id=r;
  delete from private.telegram_codes where user_id=auth.uid() and residence_id=r;
end $$;

-- Bot side (service role only).
create function public.jamaa_telegram_whoami(chat bigint)
returns jsonb language sql stable security definer set search_path=pg_catalog,private as $$
  select jsonb_build_object('user_id',l.user_id,'residence_id',l.residence_id,'name',p.full_name,'role',m.role,
    'residence',r.name,'room',r.room,'slug',r.slug,'state',l.state)
  from private.telegram_links l
  join private.memberships m on m.user_id=l.user_id and m.residence_id=l.residence_id
  join private.profiles p on p.id=l.user_id
  join private.residences r on r.id=l.residence_id
  where l.chat_id=chat and not m.suspended and m.role in ('moderator','admin');
$$;

create function public.jamaa_telegram_link(code text, chat bigint)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,private as $$
declare c private.telegram_codes;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  delete from private.telegram_codes where expires_at<=now();
  if coalesce(code,'') !~* '^[0-9a-f]{16}$' then return null; end if;
  delete from private.telegram_codes where digest=extensions.digest(upper(code),'sha256') returning * into c;
  if c.user_id is null or not exists(select 1 from private.memberships m where m.user_id=c.user_id
    and m.residence_id=c.residence_id and m.role in ('moderator','admin') and not m.suspended) then return null; end if;
  delete from private.telegram_links where chat_id=chat or (user_id=c.user_id and residence_id=c.residence_id);
  insert into private.telegram_links(chat_id,user_id,residence_id) values(chat,c.user_id,c.residence_id);
  insert into private.audit(residence_id,actor_id,action,resource,resource_id)
    values(c.residence_id,c.user_id,'telegram_linked','account',c.user_id);
  return public.jamaa_telegram_whoami(chat);
end $$;

create function public.jamaa_telegram_state(chat bigint, next_state jsonb default '{}')
returns void language sql volatile security definer set search_path=pg_catalog,private as $$
  update private.telegram_links set state=coalesce(next_state,'{}') where chat_id=chat;
$$;

create function public.jamaa_telegram_unlink_chat(chat bigint)
returns void language sql volatile security definer set search_path=pg_catalog,private as $$
  delete from private.telegram_links where chat_id=chat;
$$;

create function public.jamaa_bot_call(chat bigint, fn text, args jsonb default '{}')
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,private as $$
declare link private.telegram_links;
declare original text := current_setting('request.jwt.claims',true);
declare parts text[] := '{}';
declare arg record;
declare returns_void boolean;
declare result jsonb;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  args := coalesce(args,'{}');
  if jsonb_typeof(args)<>'object' or fn <> all(array['jamaa_schedule','jamaa_prayer','jamaa_control','jamaa_week_save',
    'jamaa_residence_settings','jamaa_announcements','jamaa_announcement_save','jamaa_overview','jamaa_analytics',
    'jamaa_notification_health','jamaa_users','jamaa_member_control','jamaa_issue_invite','jamaa_invites',
    'jamaa_reports','jamaa_duties','jamaa_lessons','jamaa_lesson_cancel'])
    or (fn='jamaa_residence_settings' and args ? 'data') then raise exception 'INVALID_INPUT'; end if;
  select * into link from private.telegram_links where chat_id=chat;
  if not found or not exists(select 1 from private.memberships m where m.user_id=link.user_id
    and m.residence_id=link.residence_id and m.role in ('moderator','admin') and not m.suspended)
  then raise exception 'NOT_LINKED'; end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname=fn)<>1 then raise exception 'INVALID_INPUT'; end if;
  for arg in
    select a.arg_name, format_type(t.typ,null) as typ
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    cross join lateral unnest(p.proargnames) with ordinality a(arg_name,arg_pos)
    join lateral unnest(p.proargtypes::oid[]) with ordinality t(typ,type_pos) on t.type_pos=a.arg_pos
    where n.nspname='public' and p.proname=fn order by a.arg_pos
  loop
    if arg.arg_name='r' then parts := parts || format('r => %L::uuid',link.residence_id);
    elsif args ? arg.arg_name then
      parts := parts || format('%I => %L::%s',arg.arg_name,
        case when arg.typ='jsonb' then (args->arg.arg_name)::text else args->>arg.arg_name end,arg.typ);
    end if;
  end loop;
  select p.prorettype='void'::regtype into returns_void from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname=fn;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',link.user_id,'role','service_role','jamaa_bot',true)::text,true);
  perform set_config('request.jwt.claim.sub',link.user_id::text,true);
  perform set_config('jamaa.bot_user',link.user_id::text,true);
  if returns_void then
    execute format('select public.%I(%s)',fn,array_to_string(parts,', '));
    result := 'null';
  else
    execute format('select to_jsonb(public.%I(%s))',fn,array_to_string(parts,', ')) into result;
  end if;
  perform set_config('jamaa.bot_user','',true);
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims',coalesce(original,''),true);
  return result;
end $$;

revoke execute on function public.jamaa_telegram_code(uuid), public.jamaa_telegram_status(uuid), public.jamaa_telegram_unlink(uuid),
  public.jamaa_telegram_whoami(bigint), public.jamaa_telegram_link(text,bigint), public.jamaa_telegram_state(bigint,jsonb),
  public.jamaa_telegram_unlink_chat(bigint), public.jamaa_bot_call(bigint,text,jsonb) from public, anon, authenticated;
grant execute on function public.jamaa_telegram_code(uuid), public.jamaa_telegram_status(uuid), public.jamaa_telegram_unlink(uuid)
  to authenticated;
grant execute on function public.jamaa_telegram_whoami(bigint), public.jamaa_telegram_link(text,bigint), public.jamaa_telegram_state(bigint,jsonb),
  public.jamaa_telegram_unlink_chat(bigint), public.jamaa_bot_call(bigint,text,jsonb) to service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
