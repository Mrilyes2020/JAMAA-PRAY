create table private.duties (
  session_id uuid not null references private.sessions on delete cascade,
  duty text not null check (duty in ('imam','muezzin')),
  user_id uuid not null references private.profiles on delete cascade,
  assigned_by uuid references private.profiles on delete set null,
  reminded boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (session_id,duty)
);
alter table private.duties enable row level security;

create function private.duty_name(d text) returns text language sql immutable set search_path=pg_catalog as $$
  select case d when 'imam' then 'الإمامة' else 'الأذان' end; $$;

-- قائمة الأعضاء النشطين لاختيار المكلَّف (مشرف فأعلى)
create function public.jamaa_duty_candidates(r uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,'moderator');
  return (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name) order by p.full_name),'[]')
    from private.memberships m join private.profiles p on p.id=m.user_id
    where m.residence_id=r and not m.suspended);
end $$;

-- member = null يعني إزالة التكليف
create function public.jamaa_duty_assign(r uuid, s uuid, duty text, member uuid default null) returns void
language plpgsql security definer set search_path=pg_catalog,private as $$
declare p private.sessions;
begin
  perform private.require_role(r,'moderator');
  if duty is null or duty not in ('imam','muezzin') then raise exception 'INVALID_INPUT'; end if;
  select * into p from private.sessions where id=s and residence_id=r for update;
  if not found then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  if p.state not in ('SCHEDULED','GATHERING') or p.at <= now() then raise exception 'DUTY_UNAVAILABLE'; end if;
  if member is null then
    delete from private.duties d where d.session_id=s and d.duty=jamaa_duty_assign.duty;
  else
    if not exists(select 1 from private.memberships m where m.residence_id=r and m.user_id=member and not m.suspended)
      then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
    insert into private.duties(session_id,duty,user_id,assigned_by) values(s,duty,member,auth.uid())
    on conflict on constraint duties_pkey do update
      set user_id=excluded.user_id,assigned_by=excluded.assigned_by,
          reminded=case when duties.user_id=excluded.user_id then duties.reminded else false end;
    insert into private.notifications(residence_id,user_id,session_id,kind,title,message,dedup_key)
    values(r,member,s,'duty','تكليف ب'||private.duty_name(duty),
      'تم تكليفك ب'||private.duty_name(duty)||' في صلاة '||private.prayer_name(p.prayer)||' يوم '||
      to_char(p.prayer_date,'YYYY-MM-DD')||' على الساعة '||to_char(p.at at time zone 'Africa/Algiers','HH24:MI')||'.',
      'duty:'||s||':'||duty||':'||member)
    on conflict (user_id,dedup_key) do nothing;
  end if;
  perform private.log_action(r,'duty_assigned','session',s,jsonb_build_object('duty',duty));
  perform private.invalidate(r);
end $$;

-- كل الأعضاء يرون التكليفات (قرار المالك)
create function public.jamaa_duties(r uuid, from_day date, to_day date) returns jsonb
language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  if from_day is null or to_day is null or to_day-from_day not between 0 and 31 then raise exception 'INVALID_RANGE'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('session_id',d.session_id,'duty',d.duty,'user_id',d.user_id,'full_name',pr.full_name)),'[]')
    from private.duties d join private.sessions p on p.id=d.session_id join private.profiles pr on pr.id=d.user_id
    where p.residence_id=r and p.state<>'DRAFT' and p.prayer_date between from_day and to_day);
end $$;

revoke execute on function public.jamaa_duty_candidates(uuid), public.jamaa_duty_assign(uuid,uuid,text,uuid),
  public.jamaa_duties(uuid,date,date) from public, anon, authenticated;
grant execute on function public.jamaa_duty_candidates(uuid), public.jamaa_duty_assign(uuid,uuid,text,uuid),
  public.jamaa_duties(uuid,date,date) to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
