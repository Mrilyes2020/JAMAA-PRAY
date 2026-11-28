create function public.jamaa_announcements(r uuid, manage boolean default false)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,case when manage then 'admin' else 'student' end::private.member_role);
  return (select coalesce(jsonb_agg(to_jsonb(a)-'residence_id'-'notice_sent_at' order by a.pinned desc,a.urgent desc,a.starts_at desc),'[]')
  from (select * from private.announcements where residence_id=r and (manage or
    (status='published' and starts_at<=now() and (ends_at is null or ends_at>now())))
  order by pinned desc,urgent desc,starts_at desc limit 100) a);
end $$;

create function public.jamaa_announcement_save(r uuid, entry uuid, data jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
declare target uuid;
begin
  perform private.require_role(r,'admin');
  if entry is null then
    insert into private.announcements(residence_id,title,content,category,status,pinned,urgent,notify,starts_at,ends_at)
    values(r,btrim(data->>'title'),btrim(data->>'content'),data->>'category',data->>'status',
      (data->>'pinned')::boolean,(data->>'urgent')::boolean,(data->>'notify')::boolean,coalesce((data->>'starts_at')::timestamptz,now()),
      (data->>'ends_at')::timestamptz) returning id into target;
  else
    update private.announcements a set title=btrim(data->>'title'),content=btrim(data->>'content'),
      category=data->>'category',status=data->>'status',pinned=(data->>'pinned')::boolean,
      urgent=(data->>'urgent')::boolean,notify=(data->>'notify')::boolean,
      starts_at=coalesce((data->>'starts_at')::timestamptz,a.starts_at),ends_at=(data->>'ends_at')::timestamptz
    where a.id=entry and a.residence_id=r returning a.id into target;
  end if;
  if target is null then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  perform private.log_action(r,'announcement_saved','announcement',target);
  perform private.invalidate(r);
end $$;

create function public.jamaa_inbox(r uuid, mark_id uuid default null, mark_all boolean default false)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  if mark_all or mark_id is not null then
    update private.notifications set read_at=now() where user_id=auth.uid() and residence_id=r
      and read_at is null and (mark_all or id=mark_id);
  end if;
  return jsonb_build_object('unread',(select count(*) from private.notifications where user_id=auth.uid()
    and residence_id=r and read_at is null),'items',(select coalesce(
    jsonb_agg(to_jsonb(n)-'user_id'-'residence_id'-'dedup_key' order by n.created_at desc),'[]')
    from (select * from private.notifications where user_id=auth.uid() and residence_id=r order by created_at desc limit 100) n));
end $$;

create function public.jamaa_preferences(r uuid, options jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  insert into private.preferences(user_id,residence_id) values(auth.uid(),r) on conflict do nothing;
  if options is not null then
    update private.preferences set reminders=array(select distinct x::private.prayer from jsonb_array_elements_text(options->'reminders') x),
      openings=(options->>'openings')::boolean,gathering=(options->>'gathering')::boolean,
      changes=(options->>'changes')::boolean,announcements=(options->>'announcements')::boolean
    where user_id=auth.uid() and residence_id=r;
  end if;
  return (select to_jsonb(p)-'residence_id'-'user_id' from private.preferences p where p.user_id=auth.uid() and p.residence_id=r);
end $$;

create function public.jamaa_profile_save(r uuid, name text)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  update private.profiles set full_name=btrim(name) where id=auth.uid();
end $$;

create function public.jamaa_report(r uuid, kind text, body text)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  if (select count(*) from private.reports where user_id=auth.uid() and created_at>now()-interval '1 day')>=8
    then raise exception 'RATE_LIMIT'; end if;
  insert into private.reports(residence_id,user_id,category,message) values(r,auth.uid(),kind,btrim(body));
end $$;

create function public.jamaa_reports(r uuid, resolved uuid default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,'admin');
  if resolved is not null then
    update private.reports set resolved_at=now() where id=resolved and residence_id=r and resolved_at is null;
    if found then perform private.log_action(r,'report_resolved','report',resolved); end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(x)-'residence_id' order by x.created_at desc),'[]')
    from (select * from private.reports where residence_id=r order by created_at desc limit 100) x);
end $$;

create function public.jamaa_users(r uuid, search text default '', filter_role text default '', filter_status text default '',
  page int default 0)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,'admin');
  if page not between 0 and 10000 or length(search)>100 then raise exception 'INVALID_INPUT'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(u) order by created_at desc,id),'[]') from (
    select p.id,p.username,p.full_name,m.role,m.suspended,m.created_at
    from private.memberships m join private.profiles p on p.id=m.user_id
    where m.residence_id=r and (search='' or strpos(lower(p.username||' '||p.full_name),lower(search))>0)
      and (filter_role='' or m.role::text=filter_role) and (filter_status='' or
        (filter_status='suspended' and m.suspended) or (filter_status='active' and not m.suspended))
    order by m.created_at desc,p.id limit 20 offset (page*20)) u);
end $$;

create function public.jamaa_member_control(r uuid, student uuid, action text)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
declare target private.memberships;
begin
  perform private.require_role(r,'admin');
  select * into target from private.memberships m where m.residence_id=r and m.user_id=student for update;
  if not found or target.role='admin' or student=auth.uid() then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  if action in ('promote','demote') then
    update private.memberships set role=case when action='promote' then 'moderator' else 'student' end::private.member_role
    where residence_id=r and user_id=student;
  elsif action in ('suspend','reactivate') then
    update private.memberships set suspended=action='suspend' where residence_id=r and user_id=student;
    if action='suspend' then
      delete from private.recovery where user_id=student;
      delete from private.attendance a using private.sessions p where a.session_id=p.id and p.residence_id=r and a.user_id=student;
      if not exists(select 1 from private.memberships m where m.user_id=student and not m.suspended) then
        delete from auth.sessions where user_id=student;
      end if;
    end if;
  else raise exception 'INVALID_INPUT'; end if;
  perform private.log_action(r,action,'account',student);
  perform private.invalidate(r);
end $$;

create function public.jamaa_residence_settings(r uuid, data jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,'admin');
  if data is not null then
    update private.residences set name=btrim(data->>'name'),room=btrim(data->>'room'),
      registration=(data->>'registration')::boolean,invitation_required=(data->>'invitation_required')::boolean,
      display_enabled=(data->>'display_enabled')::boolean,way_before=(data->>'way_before')::int,
      arrival_before=(data->>'arrival_before')::int,way_timeout=(data->>'way_timeout')::int,
      presence_timeout=(data->>'presence_timeout')::int,grace=(data->>'grace')::int,retention=(data->>'retention')::int,
      gathering_threshold=(data->>'gathering_threshold')::int where id=r;
    perform private.log_action(r,'settings_updated','residence',r);
    perform private.invalidate(r);
  end if;
  return (select to_jsonb(x)-'created_at' from private.residences x where id=r);
end $$;

create function public.jamaa_overview(r uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,'admin');
  return jsonb_build_object('accounts',(select count(*) from private.memberships where residence_id=r),
    'active',(select count(*) from private.memberships where residence_id=r and not suspended),
    'reports',(select count(*) from private.reports where residence_id=r and resolved_at is null),
    'published',(select count(*) from private.sessions where residence_id=r and state<>'DRAFT'
      and prayer_date between (now() at time zone 'Africa/Algiers')::date and (now() at time zone 'Africa/Algiers')::date+6),
    'cancelled',(select count(*) from private.sessions where residence_id=r and state='CANCELLED'
      and prayer_date between (now() at time zone 'Africa/Algiers')::date and (now() at time zone 'Africa/Algiers')::date+6));
end $$;

create function public.jamaa_audit(r uuid, before_id bigint default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,'admin');
  return (select coalesce(jsonb_agg((to_jsonb(a)-'residence_id') || jsonb_build_object('id',a.id::text) order by a.id desc),'[]')
  from (select * from private.audit where residence_id=r and (before_id is null or id<before_id) order by id desc limit 30) a);
end $$;

create function public.jamaa_analytics(r uuid, first_day date, last_day date)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,'admin');
  if first_day is null or last_day is null or last_day-first_day not between 0 and 366 then raise exception 'INVALID_RANGE'; end if;
  return (select jsonb_build_object('scheduled',count(*),'completed',count(*) filter(where state='COMPLETED'),
    'cancelled',count(*) filter(where state='CANCELLED'),'expired',count(*) filter(where state='EXPIRED'
      or (state in ('SCHEDULED','GATHERING') and at+make_interval(mins=>c.grace)<=now())),
    'unclosed',count(*) filter(where state='UNCLOSED' or (state='STARTED' and started_at+interval '4 hours'<=now())),
    'participation',(select coalesce(jsonb_agg(jsonb_build_object('day',d.prayer_date,'reported',d.reported)
      order by d.prayer_date),'[]') from (
      select s.prayer_date,sum(s.recorded_present) as reported from private.sessions s where s.residence_id=r
      and s.prayer_date between first_day and last_day and s.recorded_present is not null group by s.prayer_date) d),
    'reported',sum(recorded_present), 'new_accounts',(select count(*) from private.memberships m where m.residence_id=r
      and (m.created_at at time zone 'Africa/Algiers')::date between first_day and last_day))
    from private.sessions p join private.residences c on c.id=p.residence_id where p.residence_id=r and p.state<>'DRAFT'
      and p.prayer_date between first_day and last_day);
end $$;

create function public.jamaa_display(residence_slug text)
returns jsonb language sql stable security definer set search_path=pg_catalog,private as $$
  select jsonb_build_object('room',r.room,'now',statement_timestamp(),
    'sessions',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'prayer',p.prayer,'at',p.at,
      'state',case when p.state in ('SCHEDULED','GATHERING') and p.at+make_interval(mins=>r.grace)<=now() then 'EXPIRED'
      when p.state='STARTED' and p.started_at+interval '4 hours'<=now() then 'UNCLOSED'
      else p.state::text end) order by p.at),'[]') from private.sessions p
      where p.residence_id=r.id and p.state<>'DRAFT' and p.prayer_date=(now() at time zone 'Africa/Algiers')::date),
    'announcements',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'title',a.title,'content',a.content)),'[]')
      from (select * from private.announcements where residence_id=r.id and status='published' and pinned and starts_at<=now()
        and (ends_at is null or ends_at>now()) order by starts_at desc limit 3) a))
  from private.residences r where r.slug=residence_slug and r.display_enabled;
$$;
