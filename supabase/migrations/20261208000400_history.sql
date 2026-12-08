create table private.attendance_log (
  user_id uuid not null,
  residence_id uuid not null,
  session_id uuid not null references private.sessions on delete cascade,
  prayer private.prayer not null,
  prayer_date date not null,
  recorded_at timestamptz not null default now(),
  primary key (user_id,session_id),
  foreign key (user_id,residence_id) references private.memberships on delete cascade
);
create index attendance_log_owner on private.attendance_log(user_id,residence_id,prayer_date);
create index attendance_log_expiry on private.attendance_log(prayer_date);
alter table private.attendance_log enable row level security;

create function private.log_presence() returns trigger
language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  if new.state='PRESENT' then
    insert into private.attendance_log(user_id,residence_id,session_id,prayer,prayer_date)
    select new.user_id,s.residence_id,s.id,s.prayer,s.prayer_date from private.sessions s where s.id=new.session_id
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger jamaa_log_presence after insert or update of state on private.attendance
  for each row execute function private.log_presence();

-- صاحب الحساب فقط: لا توجد دالة تُظهر هذا السجل للإدارة
create function public.jamaa_my_history(r uuid, from_day date, to_day date) returns jsonb
language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  if from_day is null or to_day is null or to_day-from_day not between 0 and 366 then raise exception 'INVALID_RANGE'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('prayer',l.prayer,'prayer_date',l.prayer_date) order by l.prayer_date,l.prayer),'[]')
    from private.attendance_log l where l.user_id=auth.uid() and l.residence_id=r and l.prayer_date between from_day and to_day);
end $$;

create function public.jamaa_my_history_clear(r uuid) returns void
language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  delete from private.attendance_log where user_id=auth.uid() and residence_id=r;
end $$;

revoke execute on function public.jamaa_my_history(uuid,date,date), public.jamaa_my_history_clear(uuid) from public, anon, authenticated;
grant execute on function public.jamaa_my_history(uuid,date,date), public.jamaa_my_history_clear(uuid) to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
