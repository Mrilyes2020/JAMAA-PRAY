create extension if not exists pg_cron;

create function private.maintain()
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
declare p private.sessions;
declare r uuid;
begin
  for p in
    select s.* from private.sessions s join private.residences c on c.id=s.residence_id
    where (s.state in ('SCHEDULED','GATHERING') and s.at+make_interval(mins=>c.grace)<=now())
      or (s.state='STARTED' and s.started_at+interval '4 hours'<=now())
    for update of s skip locked
  loop
    update private.sessions set state=case when p.state='STARTED' then 'UNCLOSED' else 'EXPIRED' end::private.lifecycle,
      closed_at=now(),revision=revision+1,updated_at=now() where id=p.id;
    perform private.invalidate(p.residence_id);
  end loop;

  for r in
    with expired as (
      update private.attendance set state='WITHDRAWN',expires_at=null,updated_at=now()
      where expires_at<=now() returning session_id
    )
    select distinct s.residence_id from expired e join private.sessions s on s.id=e.session_id
  loop
    perform private.invalidate(r);
  end loop;

  for p in select * from private.sessions where state in ('SCHEDULED','GATHERING')
    and at>now() and at<=now()+interval '48 hours' for update skip locked
  loop
    if p.booking_open and p.at>=now()+interval '47 hours 55 minutes' then
      perform private.notify_session(p,'opening','أصبح بإمكانك تأكيد حضور صلاة '||private.prayer_name(p.prayer)||'.','opening');
    end if;
    if p.at<=now()+interval '15 minutes' then
      perform private.notify_session(p,'reminder','اقترب موعد إقامة صلاة '||private.prayer_name(p.prayer)||' في المصلى.','reminder');
    end if;
  end loop;

  with candidates as (
    select a.id from private.announcements a
    where a.status='published' and a.notify and a.notice_sent_at is null and a.starts_at<=now()
      and (a.ends_at is null or a.ends_at>now())
    order by a.starts_at limit 100 for update skip locked
  ), announced as (
    update private.announcements a set notice_sent_at=now() from candidates c where a.id=c.id returning a.*
  )
  insert into private.notifications(residence_id,user_id,kind,title,message,dedup_key)
  select a.residence_id,m.user_id,'announcement','إعلان من إدارة المصلى',a.title,'announcement:'||a.id
  from announced a join private.memberships m on m.residence_id=a.residence_id and not m.suspended
  left join private.preferences f on f.residence_id=m.residence_id and f.user_id=m.user_id
  where coalesce(f.announcements,true)
  on conflict (user_id,dedup_key) do nothing;

  delete from private.attendance a using private.sessions p,private.residences c
  where a.session_id=p.id and c.id=p.residence_id and p.closed_at+make_interval(hours=>c.retention)<=now();
  delete from private.notifications where created_at<now()-interval '30 days';
  delete from private.auth_limits where resets_at<now();
  delete from private.recovery where expires_at<now();
end $$;

select cron.schedule('jamaa-maintain','* * * * *','select private.maintain()');

create function public.jamaa_notification_health(r uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,'admin');
  return jsonb_build_object(
    'today',(select count(*) from private.notifications where residence_id=r and created_at>=
      date_trunc('day',now() at time zone 'Africa/Algiers') at time zone 'Africa/Algiers'),
    'unread',(select count(*) from private.notifications where residence_id=r and read_at is null),
    'last_tick',(select max(d.end_time) from cron.job_run_details d join cron.job j on j.jobid=d.jobid
      where j.jobname='jamaa-maintain' and d.status='succeeded'));
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
do $$
declare fn record;
begin
  for fn in select p.proname,pg_get_function_identity_arguments(p.oid) as args from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and starts_with(p.proname,'jamaa_')
  loop
    execute format('revoke execute on function public.%I(%s) from public, anon, authenticated',fn.proname,fn.args);
    if fn.proname in ('jamaa_auth_gate','jamaa_identity','jamaa_consume_recovery','jamaa_revoke_sessions') then
      execute format('grant execute on function public.%I(%s) to service_role',fn.proname,fn.args);
    elsif fn.proname='jamaa_display' then
      execute format('grant execute on function public.%I(%s) to anon, authenticated',fn.proname,fn.args);
    else
      execute format('grant execute on function public.%I(%s) to authenticated',fn.proname,fn.args);
    end if;
  end loop;
end $$;
