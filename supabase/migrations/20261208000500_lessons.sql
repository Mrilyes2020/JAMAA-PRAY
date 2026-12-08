create table private.lessons (
  id uuid primary key default gen_random_uuid(),
  residence_id uuid not null references private.residences on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 100),
  teacher text check (char_length(teacher) <= 100),
  description text check (char_length(description) <= 1000),
  after_prayer private.prayer,
  starts_at timestamptz not null,
  cancelled boolean not null default false,
  created_at timestamptz not null default now()
);
create index lessons_timeline on private.lessons(residence_id,starts_at);
create index lessons_expiry on private.lessons(starts_at);
create table private.lesson_intents (
  lesson_id uuid not null references private.lessons on delete cascade,
  user_id uuid not null references private.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (lesson_id,user_id)
);
alter table private.lessons enable row level security;
alter table private.lesson_intents enable row level security;

create function public.jamaa_lessons(r uuid, manage boolean default false) returns jsonb
language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r,case when manage then 'admin' else 'student' end::private.member_role);
  return (select coalesce(jsonb_agg((to_jsonb(l)-'residence_id') || jsonb_build_object(
      'count',(select count(*) from private.lesson_intents i join private.memberships m
               on m.user_id=i.user_id and m.residence_id=r and not m.suspended where i.lesson_id=l.id),
      'mine',exists(select 1 from private.lesson_intents i where i.lesson_id=l.id and i.user_id=auth.uid()))
    order by l.starts_at),'[]')
    from (select * from private.lessons where residence_id=r
      and starts_at > now() - case when manage then interval '30 days' else interval '3 hours' end
      order by starts_at limit 100) l);
end $$;

create function public.jamaa_lesson_save(r uuid, entry uuid, data jsonb) returns uuid
language plpgsql security definer set search_path=pg_catalog,private as $$
declare target uuid;
declare starts timestamptz;
begin
  perform private.require_role(r,'admin');
  starts := (data->>'starts_at')::timestamptz;
  if starts is null or (entry is null and starts <= now()) then raise exception 'INVALID_INPUT'; end if;
  if entry is null then
    insert into private.lessons(residence_id,title,teacher,description,after_prayer,starts_at)
    values(r,btrim(data->>'title'),nullif(btrim(data->>'teacher'),''),nullif(btrim(data->>'description'),''),
      nullif(data->>'after_prayer','')::private.prayer,starts) returning id into target;
    if (data->>'notify')::boolean then
      insert into private.notifications(residence_id,user_id,kind,title,message,dedup_key)
      select r,m.user_id,'lesson','حلقة جديدة',btrim(data->>'title'),'lesson:'||target
      from private.memberships m left join private.preferences f on f.user_id=m.user_id and f.residence_id=r
      where m.residence_id=r and not m.suspended and coalesce(f.announcements,true)
      on conflict (user_id,dedup_key) do nothing;
    end if;
  else
    update private.lessons set title=btrim(data->>'title'),teacher=nullif(btrim(data->>'teacher'),''),
      description=nullif(btrim(data->>'description'),''),after_prayer=nullif(data->>'after_prayer','')::private.prayer,starts_at=starts
    where id=entry and residence_id=r and not cancelled returning id into target;
  end if;
  if target is null then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  perform private.log_action(r,'lesson_saved','lesson',target);
  perform private.invalidate(r);
  return target;
end $$;

create function public.jamaa_lesson_cancel(r uuid, l uuid) returns void
language plpgsql security definer set search_path=pg_catalog,private as $$
declare item private.lessons;
begin
  perform private.require_role(r,'admin');
  update private.lessons set cancelled=true where id=l and residence_id=r and not cancelled returning * into item;
  if item.id is null then raise exception 'ACCESS_DENIED' using errcode='42501'; end if;
  insert into private.notifications(residence_id,user_id,kind,title,message,dedup_key)
  select r,i.user_id,'lesson_cancelled','إلغاء حلقة','تم إلغاء: '||item.title,'lesson-cancel:'||l
  from private.lesson_intents i join private.memberships m on m.user_id=i.user_id and m.residence_id=r and not m.suspended
  where i.lesson_id=l on conflict (user_id,dedup_key) do nothing;
  perform private.log_action(r,'lesson_cancelled','lesson',l);
  perform private.invalidate(r);
end $$;

create function public.jamaa_lesson_intend(r uuid, l uuid, going boolean) returns void
language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  if going is null then raise exception 'INVALID_INPUT'; end if;
  perform 1 from private.lessons where id=l and residence_id=r and not cancelled and starts_at>now() for share;
  if not found then raise exception 'LESSON_CLOSED'; end if;
  if going then insert into private.lesson_intents(lesson_id,user_id) values(l,auth.uid()) on conflict do nothing;
  else delete from private.lesson_intents where lesson_id=l and user_id=auth.uid(); end if;
  perform private.invalidate(r);
end $$;

revoke execute on function public.jamaa_lessons(uuid,boolean), public.jamaa_lesson_save(uuid,uuid,jsonb),
  public.jamaa_lesson_cancel(uuid,uuid), public.jamaa_lesson_intend(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.jamaa_lessons(uuid,boolean), public.jamaa_lesson_save(uuid,uuid,jsonb),
  public.jamaa_lesson_cancel(uuid,uuid), public.jamaa_lesson_intend(uuid,uuid,boolean) to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
