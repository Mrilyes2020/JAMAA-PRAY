create function private.maintain_extras() returns void
language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  with due as (
    update private.duties d set reminded=true from private.sessions p
    where p.id=d.session_id and not d.reminded and p.state in ('SCHEDULED','GATHERING')
      and p.at > now() and p.at <= now()+interval '30 minutes'
    returning d.*, p.residence_id, p.prayer, p.at
  )
  insert into private.notifications(residence_id,user_id,session_id,kind,title,message,dedup_key)
  select residence_id,user_id,session_id,'duty_reminder','تذكير بالتكليف',
    'أنت مكلّف ب'||private.duty_name(duty)||' في صلاة '||private.prayer_name(prayer)||' على الساعة '||
    to_char(at at time zone 'Africa/Algiers','HH24:MI')||'.','duty-reminder:'||session_id||':'||duty||':'||user_id
  from due on conflict (user_id,dedup_key) do nothing;

  delete from private.attendance_log where prayer_date < (now() at time zone 'Africa/Algiers')::date - 365;
  delete from private.lesson_intents i using private.lessons l where i.lesson_id=l.id and l.starts_at < now()-interval '1 day';
  delete from private.lessons where starts_at < now()-interval '90 days';
end $$;
revoke execute on function private.maintain_extras() from public, anon, authenticated;
select cron.schedule('jamaa-extras','* * * * *','select private.maintain_extras()');
