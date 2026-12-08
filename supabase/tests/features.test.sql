begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public,extensions,pg_catalog;
select plan(23);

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

select ok((select relrowsecurity from pg_class where oid='private.duties'::regclass),'Duties have RLS enabled');
select ok((select relrowsecurity from pg_class where oid='private.attendance_log'::regclass),'Attendance history has RLS enabled');
select ok((select relrowsecurity from pg_class where oid='private.lessons'::regclass),'Lessons have RLS enabled');
select ok((select relrowsecurity from pg_class where oid='private.lesson_intents'::regclass),'Lesson intents have RLS enabled');
select ok(not has_function_privilege('anon','public.jamaa_duties(uuid,date,date)','EXECUTE'),'Anonymous duty lookup is denied');
select ok(not has_function_privilege('anon','public.jamaa_my_history(uuid,date,date)','EXECUTE'),'Anonymous history lookup is denied');
select ok(not has_function_privilege('anon','public.jamaa_lessons(uuid,boolean)','EXECUTE'),'Anonymous lesson lookup is denied');

set local role authenticated;
set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000001","session_id":"30000000-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$select public.jamaa_duty_assign('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000002','imam','20000000-0000-0000-0000-000000000001')$$,
  '42501','ACCESS_DENIED','A student cannot assign a duty');
select lives_ok($$select public.jamaa_attend('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','PRESENT')$$,'A student can confirm arrival');
select is(jsonb_array_length(public.jamaa_my_history('10000000-0000-0000-0000-000000000001',current_date-1,current_date+1)),1,'Arrival is logged for its owner');

set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000003","session_id":"30000000-0000-0000-0000-000000000003","role":"authenticated"}';
select lives_ok($$select public.jamaa_duty_assign('10000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000002','imam','20000000-0000-0000-0000-000000000001')$$,'A moderator can assign an imam');

set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000002","session_id":"30000000-0000-0000-0000-000000000002","role":"authenticated"}';
select is(public.jamaa_my_history('10000000-0000-0000-0000-000000000001',current_date-1,current_date+1),'[]'::jsonb,'A residence admin sees only their own history');
select lives_ok($$
  select set_config('jamaa.test_lesson_id', public.jamaa_lesson_save('10000000-0000-0000-0000-000000000001',null,
    jsonb_build_object('title','حلقة اختبار','starts_at',now()+interval '1 day'))::text, true)
$$,'A residence admin can create a lesson');
select lives_ok($$
  select public.jamaa_week_save('10000000-0000-0000-0000-000000000001',current_date+10,jsonb_agg(jsonb_build_object(
    'day',current_date+10+d,'prayer',p,'time','19:15')),true)
  from generate_series(0,6) d
  cross join unnest(array['fajr','dhuhr','asr','maghrib','isha','taraweeh','qiyam']) p
$$,'An admin can publish all 49 slots in a Ramadan week');

set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000001","session_id":"30000000-0000-0000-0000-000000000001","role":"authenticated"}';
select is(public.jamaa_duties('10000000-0000-0000-0000-000000000001',current_date-1,current_date+3)#>>'{0,user_id}','20000000-0000-0000-0000-000000000001','A student can see the assigned imam');
select lives_ok($$select public.jamaa_lesson_intend('10000000-0000-0000-0000-000000000001',current_setting('jamaa.test_lesson_id')::uuid,true)$$,'A student can set their lesson intention');
select is((public.jamaa_lessons('10000000-0000-0000-0000-000000000001')#>>'{0,count}')::int,1,'Lesson interest is counted once');
select is(public.jamaa_lessons('10000000-0000-0000-0000-000000000001')#>'{0,mine}','true'::jsonb,'A student sees their own intention');
select lives_ok($$select public.jamaa_my_history_clear('10000000-0000-0000-0000-000000000001')$$,'A student can clear their personal history');
select is(public.jamaa_my_history('10000000-0000-0000-0000-000000000001',current_date-1,current_date+1),'[]'::jsonb,'Clearing removes the owner history');
select is(jsonb_array_length(public.jamaa_schedule('10000000-0000-0000-0000-000000000001',current_date+10,current_date+16)->'sessions'),49,
  'Published Ramadan sessions are visible in the student schedule');

set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000002","session_id":"30000000-0000-0000-0000-000000000002","role":"authenticated"}';
select lives_ok($$select public.jamaa_lesson_cancel('10000000-0000-0000-0000-000000000001',current_setting('jamaa.test_lesson_id')::uuid)$$,'An admin can cancel the lesson');

set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000001","session_id":"30000000-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$select public.jamaa_lesson_intend('10000000-0000-0000-0000-000000000001',current_setting('jamaa.test_lesson_id')::uuid,true)$$,
  'P0001','LESSON_CLOSED','Cancelled lessons reject new intentions');

reset role;
select * from finish();
rollback;
