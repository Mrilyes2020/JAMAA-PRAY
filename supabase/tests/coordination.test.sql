begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public,extensions,pg_catalog;
select plan(24);

insert into private.residences(id,name,slug,room) values
('10000000-0000-0000-0000-000000000001','إقامة أولى','first-residence','مصلى أول'),
('10000000-0000-0000-0000-000000000002','إقامة ثانية','second-residence','مصلى ثان');
insert into auth.users(id,email) values
('20000000-0000-0000-0000-000000000001','student-fixture@identity.invalid'),
('20000000-0000-0000-0000-000000000002','admin-fixture@identity.invalid'),
('20000000-0000-0000-0000-000000000003','moderator-fixture@identity.invalid');
insert into private.profiles(id,username,full_name)
select id,replace(split_part(email,'-',1),'-','_'),'حساب اختباري' from auth.users where email like '%-fixture@identity.invalid';
insert into private.memberships(user_id,residence_id,role) values
('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','student'),
('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','admin'),
('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','moderator');
insert into auth.sessions(id,user_id,created_at,updated_at) values
('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now(),now()),
('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002',now(),now()),
('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003',now(),now());

insert into private.weeks(id,residence_id,start_date,published_at)
values('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',
  (now() at time zone 'Africa/Algiers')::date,now());
insert into private.sessions(id,residence_id,week_id,prayer,prayer_date,at,state)
select s.id::uuid,'10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',
  s.prayer::private.prayer,(s.at at time zone 'Africa/Algiers')::date,s.at,s.state::private.lifecycle
from (values
  ('50000000-0000-0000-0000-000000000001','fajr',now()+interval '5 minutes','SCHEDULED'),
  ('50000000-0000-0000-0000-000000000002','dhuhr',now()+interval '48 hours','SCHEDULED'),
  ('50000000-0000-0000-0000-000000000003','asr',now()+interval '49 hours','SCHEDULED'),
  ('50000000-0000-0000-0000-000000000004','maghrib',now()+interval '5 minutes','DRAFT'),
  ('50000000-0000-0000-0000-000000000005','isha',now()+interval '13 minutes','SCHEDULED')
) s(id,prayer,at,state);

select ok(not has_schema_privilege('authenticated','private','USAGE'),'No direct access to private rows');
select ok(not has_function_privilege('authenticated','public.jamaa_identity(text)','EXECUTE'),'Username mapping is service-only');
select ok(not has_function_privilege('anon','public.jamaa_schedule(uuid,date,date,boolean)','EXECUTE'),'Anonymous schedule access denied');
select ok((select relrowsecurity from pg_class where oid='private.attendance'::regclass),'Attendance has RLS enabled');

set local role authenticated;
set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000001","session_id":"30000000-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$select public.jamaa_schedule('10000000-0000-0000-0000-000000000002',current_date,current_date)$$,'42501','ACCESS_DENIED','Cross-residence access denied');
select throws_ok($$select public.jamaa_member_control('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','promote')$$,'42501','ACCESS_DENIED','Self-promotion denied');
select throws_ok($$select public.jamaa_week_save('10000000-0000-0000-0000-000000000001',current_date,'[]',false)$$,'42501','ACCESS_DENIED','Students cannot save a schedule');
select throws_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000003','INTENDING')$$,'P0001','ATTENDANCE_UNAVAILABLE','Confirmation more than 48 hours away denied');
select lives_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000002','INTENDING')$$,'Confirmation at or immediately after 48-hour boundary');
select throws_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000004','PRESENT')$$,'P0001','SESSION_CLOSED','Draft attendance denied');
select throws_ok($$select public.jamaa_control('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','start',0)$$,'42501','ACCESS_DENIED','Student cannot start congregation');
select lives_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','INTENDING')$$,'Intending accepted');
select lives_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','ON_THE_WAY')$$,'On the way accepted');
select is(public.jamaa_prayer('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001')#>'{prayer,counts}',
  '{"intending":0,"way":1,"present":0}'::jsonb,'Statuses counted exclusively');
select lives_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','PRESENT')$$,'Arrival accepted');
select lives_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','PRESENT')$$,'Repeated request succeeds');
select is(public.jamaa_prayer('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001')#>'{prayer,counts}',
  '{"intending":0,"way":0,"present":1}'::jsonb,'Repeated arrival stays counted once');
select lives_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','LEFT')$$,'Leaving accepted');
select lives_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000005','PRESENT')$$,'Walk-in accepted');
set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000003","session_id":"30000000-0000-0000-0000-000000000003","role":"authenticated"}';
select lives_ok($$select public.jamaa_control('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','start',0)$$,'Moderator can start');
select throws_ok($$select public.jamaa_control('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','complete',0)$$,'P0001','STALE_SESSION','Concurrent stale control denied');
select lives_ok($$select public.jamaa_control('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','complete',1)$$,'Moderator can complete');
set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000002","session_id":"30000000-0000-0000-0000-000000000002","role":"authenticated"}';
select lives_ok($$select public.jamaa_control('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000005','cancel',0,'المصلى غير متاح')$$,'Admin can cancel');
reset role;
select is((select count(*) from private.notifications where kind='cancelled'),1::bigint,'One cancellation notice for the affected member');
select * from finish();
rollback;
