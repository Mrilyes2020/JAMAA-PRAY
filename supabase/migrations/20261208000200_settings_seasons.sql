alter table private.residences
  add column latitude numeric(8,5) check (latitude between -90 and 90),
  add column longitude numeric(8,5) check (longitude between -180 and 180),
  add column iqama_offsets jsonb not null default '{"fajr":20,"dhuhr":15,"asr":15,"maghrib":7,"isha":15}',
  add column adhan_adjust jsonb not null default '{"fajr":0,"dhuhr":0,"asr":0,"maghrib":0,"isha":0}';

create or replace function public.jamaa_residence_settings(r uuid, data jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare k text;
begin
  perform private.require_role(r,'admin');
  if data is not null then
    if data ? 'iqama_offsets' or data ? 'adhan_adjust' then
      foreach k in array array['fajr','dhuhr','asr','maghrib','isha'] loop
        if not (case when coalesce(data->'iqama_offsets'->>k,'') ~ '^[0-9]{1,2}$'
                    then (data->'iqama_offsets'->>k)::int <= 90 else false end)
           or not (case when coalesce(data->'adhan_adjust'->>k,'') ~ '^-?[0-9]{1,2}$'
                    then abs((data->'adhan_adjust'->>k)::int) <= 30 else false end)
        then raise exception 'INVALID_INPUT'; end if;
      end loop;
    end if;
    update private.residences set name=btrim(data->>'name'),room=btrim(data->>'room'),
      registration=(data->>'registration')::boolean,invitation_required=(data->>'invitation_required')::boolean,
      display_enabled=(data->>'display_enabled')::boolean,way_before=(data->>'way_before')::int,
      arrival_before=(data->>'arrival_before')::int,way_timeout=(data->>'way_timeout')::int,
      presence_timeout=(data->>'presence_timeout')::int,grace=(data->>'grace')::int,retention=(data->>'retention')::int,
      gathering_threshold=(data->>'gathering_threshold')::int,
      latitude=case when data ? 'latitude' then nullif(data->>'latitude','')::numeric else latitude end,
      longitude=case when data ? 'longitude' then nullif(data->>'longitude','')::numeric else longitude end,
      iqama_offsets=coalesce(data->'iqama_offsets',iqama_offsets),
      adhan_adjust=coalesce(data->'adhan_adjust',adhan_adjust)
    where id=r;
    perform private.log_action(r,'settings_updated','residence',r);
    perform private.invalidate(r);
  end if;
  return (select to_jsonb(x)-'created_at' from private.residences x where id=r);
end $$;

create or replace function private.prayer_name(p private.prayer)
returns text language sql immutable set search_path=pg_catalog,private as $$
  select case p when 'fajr' then 'الفجر' when 'dhuhr' then 'الظهر' when 'asr' then 'العصر'
    when 'maghrib' then 'المغرب' when 'isha' then 'العشاء'
    when 'taraweeh' then 'التراويح' when 'qiyam' then 'القيام' end;
$$;

create or replace function public.jamaa_week_save(r uuid, first_day date, entries jsonb, publish boolean, expected_revision int default null)
returns int language plpgsql security definer set search_path=pg_catalog,private as $$
declare w private.weeks;
declare item record;
begin
  perform private.require_role(r,'admin');
  if first_day is null or jsonb_typeof(entries) is distinct from 'array' then raise exception 'INVALID_SCHEDULE'; end if;
  if jsonb_array_length(entries)>49 or (publish and jsonb_array_length(entries)=0) then raise exception 'INVALID_SCHEDULE'; end if;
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

revoke execute on all functions in schema private from public, anon, authenticated;
