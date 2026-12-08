begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public,extensions,pg_catalog;
select plan(20);

insert into private.residences(id,name,slug,room) values
('10000000-0000-0000-0000-000000000001','إقامة أولى','first-residence','مصلى أول');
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
('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003',now(),now());
insert into private.weeks(id,residence_id,start_date,published_at)
values('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',(now() at time zone 'Africa/Algiers')::date,now());
insert into private.sessions(id,residence_id,week_id,prayer,prayer_date,at,state)
values('50000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',
  'fajr',((now()+interval '5 minutes') at time zone 'Africa/Algiers')::date,now()+interval '5 minutes','SCHEDULED');

select ok((select relrowsecurity from pg_class where oid='private.telegram_links'::regclass),'Telegram links have RLS enabled');
select ok((select relrowsecurity from pg_class where oid='private.telegram_codes'::regclass),'Telegram codes have RLS enabled');
select ok(not has_function_privilege('authenticated','public.jamaa_bot_call(bigint,text,jsonb)','EXECUTE'),'Members cannot call the bot gateway');
select ok(not has_function_privilege('anon','public.jamaa_telegram_link(text,bigint)','EXECUTE'),'Anonymous linking denied');
select ok(has_function_privilege('authenticated','public.jamaa_telegram_code(uuid)','EXECUTE'),'Members can request a link code');

set local role authenticated;
set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000001","session_id":"30000000-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$select public.jamaa_telegram_code('10000000-0000-0000-0000-000000000001')$$,'42501','ACCESS_DENIED','Students cannot link the staff bot');
set local request.jwt.claims = '{"sub":"20000000-0000-0000-0000-000000000003","session_id":"30000000-0000-0000-0000-000000000003","role":"authenticated"}';
select is(length(public.jamaa_telegram_code('10000000-0000-0000-0000-000000000001')),16,'Moderator receives a 16-character code');
select throws_ok($$select public.jamaa_bot_call(1,'jamaa_overview','{}')$$,'42501',null,'Authenticated role cannot use the gateway');

reset role;
update private.telegram_codes set digest=extensions.digest('ABCDEF0123456789','sha256')
where user_id='20000000-0000-0000-0000-000000000003';

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select ok(public.jamaa_telegram_link('0000000000000000',111) is null,'Unknown code rejected');
select is(public.jamaa_telegram_link('abcdef0123456789',111)->>'role','moderator','Code links the moderator');
select ok(public.jamaa_telegram_link('abcdef0123456789',222) is null,'Link code is single use');
select lives_ok($$select public.jamaa_bot_call(111,'jamaa_control',
  '{"s":"50000000-0000-0000-0000-000000000001","action":"start","expected":0}')$$,'Moderator starts the congregation from Telegram');
select throws_ok($$select public.jamaa_bot_call(111,'jamaa_week_save','{"first_day":"2026-12-12","entries":[],"publish":false}')$$,
  '42501','ACCESS_DENIED','Existing role checks still apply to bot calls');
select throws_ok($$select public.jamaa_bot_call(111,'jamaa_identity','{"login_name":"x"}')$$,'P0001','INVALID_INPUT','Only listed functions are callable');
select throws_ok($$select public.jamaa_bot_call(111,'jamaa_residence_settings','{"data":{}}')$$,'P0001','INVALID_INPUT','Settings are read-only from the bot');
select throws_ok($$select public.jamaa_bot_call(999,'jamaa_overview','{}')$$,'P0001','NOT_LINKED','Unknown chats are rejected');
select is(auth.jwt()->>'sub',null,'Gateway restores the caller claims');

reset role;
select is((select state::text from private.sessions where id='50000000-0000-0000-0000-000000000001'),'STARTED','Bot change persisted');
select is((select actor_id from private.audit where action='start' order by id desc limit 1),
  '20000000-0000-0000-0000-000000000003'::uuid,'Bot actions are audited as the linked account');
update private.memberships set suspended=true where user_id='20000000-0000-0000-0000-000000000003';
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select throws_ok($$select public.jamaa_bot_call(111,'jamaa_overview','{}')$$,'P0001','NOT_LINKED','Suspended accounts lose bot access');

reset role;
select * from finish();
rollback;
