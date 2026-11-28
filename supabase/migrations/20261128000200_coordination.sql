create function private.prayer_name(p private.prayer)
returns text language sql immutable set search_path=pg_catalog,private as $$
  select case p when 'fajr' then 'الفجر' when 'dhuhr' then 'الظهر' when 'asr' then 'العصر'
    when 'maghrib' then 'المغرب' when 'isha' then 'العشاء' end;
$$;

create function private.counts(s uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,private as $$
  select jsonb_build_object('intending',count(*) filter(where a.state='INTENDING'),
    'way',count(*) filter(where a.state='ON_THE_WAY'),'present',count(*) filter(where a.state='PRESENT'))
  from private.attendance a join private.sessions p on p.id=a.session_id
  join private.memberships m on m.user_id=a.user_id and m.residence_id=p.residence_id and not m.suspended
  where a.session_id=s and (a.expires_at is null or a.expires_at > statement_timestamp());
$$;

create function private.notify_session(p private.sessions, event text, body text, out_scope text)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
declare event_key text := p.id || ':' || p.notification_revision || ':' || event;
begin
  insert into private.notifications(residence_id,user_id,session_id,kind,title,message,dedup_key)
  select p.residence_id,m.user_id,p.id,event,
    case event when 'cancelled' then 'إلغاء الجماعة' when 'changed' then 'تغيير الموعد'
      when 'restored' then 'استئناف الجماعة' when 'opening' then 'تأكيد الحضور'
      when 'gathering' then 'جاري التجمع' else 'تذكير بالصلاة' end,body,event_key
  from private.memberships m
  left join private.preferences f on f.user_id=m.user_id and f.residence_id=m.residence_id
  where m.residence_id=p.residence_id and not m.suspended and
    case out_scope
      when 'affected' then coalesce(f.changes,true) and exists(
        select 1 from private.attendance a where a.session_id=p.id and a.user_id=m.user_id
          and a.state in ('INTENDING','ON_THE_WAY','PRESENT') and (a.expires_at is null or a.expires_at>now()))
      when 'restored' then coalesce(f.changes,true) and exists(
        select 1 from private.notifications n where n.user_id=m.user_id and n.session_id=p.id
        and n.dedup_key=p.id || ':' || (p.notification_revision - 1) || ':cancelled')
      when 'opening' then coalesce(f.openings,false) and p.prayer=any(f.reminders)
      when 'reminder' then p.prayer=any(f.reminders)
      when 'gathering' then coalesce(f.gathering,false)
      else false end
  on conflict (user_id,dedup_key) do nothing;
end $$;

create function public.jamaa_schedule(r uuid, from_day date, to_day date, drafts boolean default false)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare config private.residences;
begin
  perform private.require_role(r, case when drafts then 'admin'::private.member_role else 'student'::private.member_role end);
  if from_day is null or to_day is null or to_day-from_day not between 0 and 31 then raise exception 'INVALID_RANGE'; end if;
  select * into config from private.residences where id=r;
  return jsonb_build_object('now',statement_timestamp(),'rules',jsonb_build_object(
    'way_before',config.way_before,'arrival_before',config.arrival_before,'grace',config.grace),
    'sessions',coalesce((select jsonb_agg(
      (to_jsonb(p)-'recorded_present'-'residence_id'-'notification_revision') || jsonb_build_object(
      'state',effective.state,
      'marked_state',p.state,
      'mine',coalesce((select a.state::text from private.attendance a where a.session_id=p.id
        and a.user_id=auth.uid() and (a.expires_at is null or a.expires_at>statement_timestamp())
        and effective.state not in ('DRAFT','CANCELLED','COMPLETED','EXPIRED','UNCLOSED')),'NONE'),
      'counts',case when effective.state in ('DRAFT','CANCELLED','COMPLETED','EXPIRED','UNCLOSED') then
        jsonb_build_object('intending',0,'way',0,'present',0) else totals.counts end)
      order by p.at)
    from private.sessions p
    cross join lateral (select private.counts(p.id) as counts) totals
    cross join lateral (select case
      when p.state in ('SCHEDULED','GATHERING') and statement_timestamp() >= p.at+make_interval(mins=>config.grace) then 'EXPIRED'
      when p.state='STARTED' and statement_timestamp() >= p.started_at+interval '4 hours' then 'UNCLOSED'
      when p.state='SCHEDULED' and (totals.counts->>'present')::int>0 then 'GATHERING'
      else p.state::text end as state) effective
    where p.residence_id=r and p.prayer_date between from_day and to_day and (drafts or p.state <> 'DRAFT')),'[]'),
    'published',exists(select 1 from private.weeks w where w.residence_id=r and
      w.start_date=from_day and w.published_at is not null),
    'week_revision',case when drafts then (select w.revision from private.weeks w where w.residence_id=r and w.start_date=from_day) end);
end $$;

create function public.jamaa_week_save(r uuid, first_day date, entries jsonb, publish boolean, expected_revision int default null)
returns int language plpgsql security definer set search_path=pg_catalog,private as $$
declare w private.weeks;
declare item record;
begin
  perform private.require_role(r,'admin');
  if first_day is null or jsonb_typeof(entries) is distinct from 'array' then raise exception 'INVALID_SCHEDULE'; end if;
  if jsonb_array_length(entries)>35 or (publish and jsonb_array_length(entries)=0) then raise exception 'INVALID_SCHEDULE'; end if;
  perform pg_advisory_xact_lock(hashtextextended(r::text,0));
  if exists(select 1 from private.weeks where residence_id=r and start_date between first_day-6 and first_day+6 and start_date<>first_day)
  then raise exception 'OVERLAPPING_WEEK'; end if;
  select * into w from private.weeks where residence_id=r and start_date=first_day for update;
  if w.published_at is not null then raise exception 'ALREADY_PUBLISHED'; end if;
  if w.revision is distinct from expected_revision then raise exception 'STALE_SCHEDULE'; end if;
  if w.id is null then
    insert into private.weeks(residence_id,start_date,created_by) values(r,first_day,auth.uid()) returning * into w;
  end if;
  delete from private.sessions where week_id=w.id and state='DRAFT';
  for item in select * from jsonb_to_recordset(entries) as x(day date, prayer private.prayer, time text, adhan text) loop
    if item.day is null or item.day not between first_day and first_day+6
      or coalesce(item.time,'') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or (nullif(item.adhan,'') is not null and item.adhan !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    then raise exception 'INVALID_SCHEDULE'; end if;
    insert into private.sessions(residence_id,week_id,prayer,prayer_date,at,adhan,state)
    values(r,w.id,item.prayer,item.day,(item.day+item.time::time) at time zone 'Africa/Algiers',
      (item.day+nullif(item.adhan,'')::time) at time zone 'Africa/Algiers',case when publish then 'SCHEDULED' else 'DRAFT' end::private.lifecycle);
  end loop;
  update private.weeks set revision=revision+1,published_at=case when publish then now() end where id=w.id;
  if publish then perform private.invalidate(r); end if;
  perform private.log_action(r,case when publish then 'week_published' else 'week_saved' end,'week',w.id);
  return w.revision+1;
end $$;

create function public.jamaa_prayer(r uuid, s uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare d date;
declare agenda jsonb;
begin
  perform private.require_role(r);
  select p.prayer_date into d from private.sessions p where p.id=s and p.residence_id=r and p.state<>'DRAFT';
  if d is null then return null; end if;
  agenda:=public.jamaa_schedule(r,d,d);
  return (agenda-'sessions') || jsonb_build_object('prayer',(select x from jsonb_array_elements(agenda->'sessions') x where x->>'id'=s::text));
end $$;

create function public.jamaa_attend(r uuid, s uuid, requested text)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
declare p private.sessions;
declare config private.residences;
declare existing private.attendance_state;
declare next_state private.attendance_state := requested::private.attendance_state;
declare t timestamptz;
declare expiry timestamptz;
begin
  perform private.require_role(r);
  select * into p from private.sessions where id=s and residence_id=r for update;
  if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  select * into config from private.residences where id=r;
  t := clock_timestamp();
  if p.state not in ('SCHEDULED','GATHERING') or t >= p.at+make_interval(mins=>config.grace)
  then raise exception 'SESSION_CLOSED'; end if;
  select a.state into existing from private.attendance a where a.session_id=s and a.user_id=auth.uid()
    and (a.expires_at is null or a.expires_at>t);
  if existing=next_state then return; end if;
  if next_state='INTENDING' and (not p.booking_open or t < p.at-interval '48 hours'
    or existing in ('PRESENT','ON_THE_WAY')) then raise exception 'ATTENDANCE_UNAVAILABLE';
  elsif next_state='ON_THE_WAY' then
    if t < p.at-make_interval(mins=>config.way_before) or existing='PRESENT' then raise exception 'ATTENDANCE_UNAVAILABLE'; end if;
    expiry := t+make_interval(mins=>config.way_timeout);
  elsif next_state='PRESENT' then
    if t < p.at-make_interval(mins=>config.arrival_before) then raise exception 'ATTENDANCE_UNAVAILABLE'; end if;
    expiry := t+make_interval(mins=>config.presence_timeout);
  elsif next_state='LEFT' and existing is distinct from 'PRESENT' then raise exception 'INVALID_TRANSITION';
  elsif next_state='WITHDRAWN' and (existing is null or existing not in ('INTENDING','ON_THE_WAY')) then
    raise exception 'INVALID_TRANSITION';
  end if;
  insert into private.attendance(session_id,user_id,state,updated_at,expires_at) values(s,auth.uid(),next_state,t,expiry)
  on conflict(session_id,user_id) do update set state=excluded.state,updated_at=excluded.updated_at,expires_at=excluded.expires_at;
  if next_state='PRESENT' and (private.counts(s)->>'present')::int>=config.gathering_threshold then
    perform private.notify_session(p,'gathering','بدأ الطلبة بالتجمع في مصلى الإقامة.','gathering');
  end if;
  perform private.invalidate(r);
end $$;

create function public.jamaa_control(r uuid, s uuid, action text, expected int, value text default null, adhan_time text default null)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
declare p private.sessions;
declare config private.residences;
declare t timestamptz;
declare new_at timestamptz;
declare new_adhan timestamptz;
declare correction text;
declare presence int;
begin
  perform private.require_role(r,case when action in ('gather','start','complete','correct') then 'moderator' else 'admin' end::private.member_role);
  select * into p from private.sessions where id=s and residence_id=r for update;
  if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  if p.revision<>expected then raise exception 'STALE_SESSION'; end if;
  select * into config from private.residences where id=r;
  t := clock_timestamp();
  if action in ('gather','start') then
    if p.state not in ('SCHEDULED','GATHERING') or t < p.at-make_interval(mins=>config.arrival_before)
      or t >= p.at+make_interval(mins=>config.grace) then raise exception 'INVALID_TRANSITION'; end if;
    if action='gather' and p.state='GATHERING' then return; end if;
    if action='gather' then
      update private.sessions set state='GATHERING' where id=s;
      if (private.counts(s)->>'present')::int>=config.gathering_threshold then
        perform private.notify_session(p,'gathering','بدأ الطلبة بالتجمع في مصلى الإقامة.','gathering');
      end if;
    else update private.sessions set state='STARTED',started_at=t where id=s; end if;
  elsif action='complete' then
    if p.state <> 'STARTED' then raise exception 'INVALID_TRANSITION'; end if;
    presence := (private.counts(s)->>'present')::int;
    update private.sessions set state='COMPLETED',closed_at=t,recorded_present=case when presence>=3 then presence end where id=s;
  elsif action='correct' then
    correction := btrim(coalesce(value,''));
    if length(correction) not between 3 and 300 or p.state not in ('GATHERING','STARTED','COMPLETED')
      or t >= p.at+make_interval(mins=>config.grace) then raise exception 'INVALID_TRANSITION'; end if;
    update private.sessions set state=case p.state when 'COMPLETED' then 'STARTED'::private.lifecycle else 'SCHEDULED' end,
      closed_at=null,started_at=case when p.state='COMPLETED' then p.started_at end,recorded_present=null where id=s;
  elsif action='cancel' then
    if p.state not in ('SCHEDULED','GATHERING') or t>=p.at+make_interval(mins=>config.grace)
      or length(coalesce(value,''))>300 then raise exception 'INVALID_TRANSITION'; end if;
    p.notification_revision := p.notification_revision+1;
    perform private.notify_session(p,'cancelled','تم إلغاء الجماعة المبرمجة لصلاة '||private.prayer_name(p.prayer)||'.','affected');
    update private.sessions set state='CANCELLED',closed_at=t,reason=nullif(btrim(value),'') where id=s;
    update private.attendance set state='WITHDRAWN',expires_at=null,updated_at=t where session_id=s;
  elsif action='restore' then
    if p.state <> 'CANCELLED' or p.at <= t then raise exception 'INVALID_TRANSITION'; end if;
    p.notification_revision := p.notification_revision+1;
    update private.sessions set state='SCHEDULED',closed_at=null,reason=null,booking_open=true where id=s;
    perform private.notify_session(p,'restored','أعيدت برمجة الجماعة لصلاة '||private.prayer_name(p.prayer)||'. يمكنك تأكيد حضورك مجددًا.','restored');
  elsif action='change' then
    if p.state not in ('SCHEDULED','GATHERING') or t>=p.at+make_interval(mins=>config.grace)
      or coalesce(value,'') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or (nullif(adhan_time,'') is not null and adhan_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
      raise exception 'INVALID_INPUT'; end if;
    new_at := (p.prayer_date+value::time) at time zone 'Africa/Algiers';
    new_adhan := (p.prayer_date+nullif(adhan_time,'')::time) at time zone 'Africa/Algiers';
    if new_at=p.at and new_adhan is not distinct from p.adhan then return; end if;
    if new_at<=t or new_adhan>new_at then raise exception 'INVALID_INPUT'; end if;
    if new_at<>p.at then
      p.notification_revision := p.notification_revision+1;
      perform private.notify_session(p,'changed','تغير موعد صلاة '||private.prayer_name(p.prayer)||' من '||
        to_char(p.at at time zone 'Africa/Algiers','HH24:MI')||' إلى '||value||'. يرجى تأكيد حضورك مجددًا.','affected');
      update private.attendance set state='WITHDRAWN',expires_at=null,updated_at=t where session_id=s;
    end if;
    update private.sessions set at=new_at,adhan=new_adhan,state=case when new_at=p.at then state else 'SCHEDULED' end where id=s;
  elsif action in ('close_booking','open_booking') then
    if p.state not in ('SCHEDULED','GATHERING') or t>=p.at+make_interval(mins=>config.grace)
      or (action='open_booking' and t<p.at-interval '48 hours') then raise exception 'INVALID_TRANSITION'; end if;
    update private.sessions set booking_open=action='open_booking' where id=s;
  else raise exception 'INVALID_INPUT';
  end if;
  update private.sessions set revision=revision+1,notification_revision=p.notification_revision,updated_at=t where id=s;
  perform private.log_action(r,action,'session',s,case when correction is null then '{}'::jsonb
    else jsonb_build_object('reason',correction) end);
  perform private.invalidate(r);
end $$;
