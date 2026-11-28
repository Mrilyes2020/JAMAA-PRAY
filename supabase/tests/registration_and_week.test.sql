begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public,extensions,pg_catalog;
select plan(14);

insert into private.residences(id,name,slug,room) values
('11000000-0000-0000-0000-000000000001','إقامة اختبار','registration-test','مصلى اختبار');
insert into private.invitations(residence_id,digest,expires_at,max_uses) values (
  '11000000-0000-0000-0000-000000000001',digest('valid invitation fixture','sha256'),now()+interval '1 hour',1
);
select throws_ok($$
  insert into auth.users(id,email,raw_app_meta_data) values(
    '21000000-0000-0000-0000-000000000001','invalid-registration@identity.invalid',
    jsonb_build_object('jamaa',jsonb_build_object('username','test_ilyes','accepted',true,'name','حساب جديد',
      'code_hash',encode(digest('invalid invitation','sha256'),'hex')))
  )
$$,'P0001','INVALID_INVITATION','Invalid invitation is rejected atomically');
select lives_ok($$
  insert into auth.users(id,email,raw_app_meta_data) values(
    '21000000-0000-0000-0000-000000000001','valid-registration@identity.invalid',
    jsonb_build_object('jamaa',jsonb_build_object('username','test_ilyes','accepted',true,'name','حساب جديد',
      'code_hash',encode(digest('valid invitation fixture','sha256'),'hex')))
  )
$$,'Valid invitation registers the profile and membership');
select is((select role::text from private.memberships where user_id='21000000-0000-0000-0000-000000000001'),
  'student','New registrations always receive student permissions');
select ok(not (select raw_app_meta_data ? 'jamaa' from auth.users where id='21000000-0000-0000-0000-000000000001'),
  'Registration material is removed from Auth metadata');
select is((select uses from private.invitations where digest=digest('valid invitation fixture','sha256')),1,'Invitation is used once');
select throws_ok($$
  insert into auth.users(id,email,raw_app_meta_data) values(
    '21000000-0000-0000-0000-000000000002','reused-registration@identity.invalid',
    jsonb_build_object('jamaa',jsonb_build_object('username','test_other','accepted',true,'name','حساب آخر',
      'code_hash',encode(digest('valid invitation fixture','sha256'),'hex')))
  )
$$,'P0001','INVALID_INVITATION','Used up invitation cannot be redeemed');
insert into private.invitations(residence_id,digest,expires_at,max_uses) values (
  '11000000-0000-0000-0000-000000000001',digest('second invitation fixture','sha256'),now()+interval '1 hour',1
);
select throws_ok($$
  insert into auth.users(id,email,raw_app_meta_data) values(
    '21000000-0000-0000-0000-000000000002','duplicate-registration@identity.invalid',
    jsonb_build_object('jamaa',jsonb_build_object('username','test_ilyes','accepted',true,'name','حساب آخر',
      'code_hash',encode(digest('second invitation fixture','sha256'),'hex')))
  )
$$,'23505',null,'Database rejects duplicate usernames');
select is((select uses from private.invitations where digest=digest('second invitation fixture','sha256')),0,
  'Failed registration does not consume the invitation');

update private.memberships set role='admin' where user_id='21000000-0000-0000-0000-000000000001';
insert into auth.sessions(id,user_id,created_at,updated_at)
values('31000000-0000-0000-0000-000000000001','21000000-0000-0000-0000-000000000001',now(),now());
set local role authenticated;
set local request.jwt.claims = '{"sub":"21000000-0000-0000-0000-000000000001","session_id":"31000000-0000-0000-0000-000000000001","role":"authenticated"}';
select is(public.jamaa_week_save('11000000-0000-0000-0000-000000000001','2032-01-03',
  '[{"day":"2032-01-03","prayer":"fajr","time":"00:10","adhan":"00:00"}]',false),1,'A valid draft is saved');
select is(jsonb_array_length(public.jamaa_schedule('11000000-0000-0000-0000-000000000001','2032-01-03','2032-01-09')->'sessions'),
  0,'Ordinary schedule excludes drafts');
select throws_ok($$
  select public.jamaa_week_save('11000000-0000-0000-0000-000000000001','2032-01-03','[]',false)
$$,'P0001','STALE_SCHEDULE','Stale editor cannot overwrite a draft');
select is(public.jamaa_week_save(
  '11000000-0000-0000-0000-000000000001','2032-01-03',
  (select jsonb_agg(jsonb_build_object('day',date '2032-01-03'+n,'prayer',p,'time','00:10','adhan','00:00'))
    from generate_series(0,6) n cross join unnest(array['fajr','dhuhr','asr','maghrib','isha']) p),true,1
),2,'Admin can publish all 35 slots');
select is(jsonb_array_length(public.jamaa_schedule('11000000-0000-0000-0000-000000000001','2032-01-03','2032-01-09')->'sessions'),
  35,'All 35 published slots are present');
select is((public.jamaa_schedule('11000000-0000-0000-0000-000000000001','2032-01-03','2032-01-09')#>>'{sessions,0,at}')::timestamptz,
  '2032-01-02T23:10:00Z'::timestamptz,'Local prayer date can follow the UTC date');
reset role;
select * from finish();
rollback;
