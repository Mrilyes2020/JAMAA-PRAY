create table private.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  residence_id uuid not null,
  endpoint text not null unique check (length(endpoint) <= 2048),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  secret text not null check (secret ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  foreign key (user_id,residence_id) references private.memberships on delete cascade
);
create index push_owner on private.push_subscriptions(residence_id,user_id);
create table private.push_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references private.notifications on delete cascade,
  subscription_id uuid not null references private.push_subscriptions on delete cascade,
  attempts smallint not null default 0,
  retry_at timestamptz not null default now(),
  claim uuid,
  done boolean not null default false,
  unique(notification_id,subscription_id)
);
create index push_pending on private.push_outbox(retry_at) where not done;
alter table private.push_subscriptions enable row level security;
alter table private.push_outbox enable row level security;

create function public.jamaa_push_subscription(r uuid, endpoint_url text, public_key text default null, auth_key text default null)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  perform private.require_role(r);
  if auth_key is null and public_key is null then
    delete from private.push_subscriptions s where s.residence_id=r and s.user_id=auth.uid() and s.endpoint=endpoint_url;
    return;
  end if;
  if endpoint_url !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]]+$'
    or length(endpoint_url)>2048 then raise exception 'INVALID_INPUT'; end if;
  if (select count(*) from private.push_subscriptions s where s.residence_id=r and s.user_id=auth.uid())>=8
    and not exists(select 1 from private.push_subscriptions s where s.endpoint=endpoint_url and s.user_id=auth.uid())
    then raise exception 'RATE_LIMIT'; end if;
  insert into private.push_subscriptions as s(user_id,residence_id,endpoint,p256dh,secret)
  values(auth.uid(),r,endpoint_url,public_key,auth_key)
  on conflict(endpoint) do update set p256dh=excluded.p256dh,secret=excluded.secret,residence_id=excluded.residence_id
  where s.user_id=auth.uid();
  if not found then raise exception 'INVALID_INPUT'; end if;
end $$;

create function private.enqueue_push()
returns trigger language plpgsql security definer set search_path=pg_catalog,private as $$
begin
  insert into private.push_outbox(notification_id,subscription_id)
  select new.id,s.id from private.push_subscriptions s where s.user_id=new.user_id and s.residence_id=new.residence_id
  on conflict do nothing;
  return new;
end $$;
create trigger jamaa_push after insert on private.notifications for each row execute function private.enqueue_push();

create function public.jamaa_push_batch()
returns table(id uuid, claim uuid, endpoint text, p256dh text, secret text, tag uuid, attempts smallint, residence_id uuid)
language sql volatile security definer set search_path=pg_catalog,private as $$
  with candidates as (
    select j.id from private.push_outbox j join private.notifications n on n.id=j.notification_id
    join private.push_subscriptions s on s.id=j.subscription_id and n.user_id=s.user_id and n.residence_id=s.residence_id
    join private.memberships m on m.user_id=s.user_id and m.residence_id=s.residence_id and not m.suspended
    left join private.sessions p on p.id=n.session_id
    left join private.preferences f on f.user_id=n.user_id and f.residence_id=n.residence_id
    where not j.done and j.attempts<4 and j.retry_at<=now() and n.created_at>now()-interval '15 minutes' and n.read_at is null
      and case
        when n.kind in ('reminder','opening','gathering') then p.state in ('SCHEDULED','GATHERING')
          and n.dedup_key=p.id || ':' || p.notification_revision || ':' || n.kind
          and case n.kind when 'reminder' then p.prayer=any(f.reminders) and p.at>now()
            when 'opening' then p.booking_open and f.openings and p.prayer=any(f.reminders)
            else f.gathering end
        when n.kind='announcement' then coalesce(f.announcements,true)
        else coalesce(f.changes,true) end
    order by j.retry_at limit 30 for update of j skip locked
  ), claimed as (
    update private.push_outbox j set attempts=j.attempts+1,claim=gen_random_uuid(),retry_at=now()+interval '90 seconds'
    from candidates c where j.id=c.id returning j.*
  )
  select c.id,c.claim,s.endpoint,s.p256dh,s.secret,c.notification_id,c.attempts,s.residence_id
    from claimed c join private.push_subscriptions s on s.id=c.subscription_id;
$$;

create function public.jamaa_push_result(job uuid, lease uuid, result text)
returns void language plpgsql security definer set search_path=pg_catalog,private as $$
declare target private.push_outbox;
begin
  select * into target from private.push_outbox where id=job and claim=lease and not done for update;
  if not found then return; end if;
  if result='gone' then delete from private.push_subscriptions where id=target.subscription_id;
  elsif result='retry' and target.attempts<4 then
    update private.push_outbox set claim=null,retry_at=now()+make_interval(mins=>target.attempts) where id=job;
  else update private.push_outbox set done=true,claim=null where id=job;
  end if;
end $$;

revoke execute on function private.enqueue_push() from public,anon,authenticated;
revoke execute on function public.jamaa_push_subscription(uuid,text,text,text) from public,anon,authenticated;
revoke execute on function public.jamaa_push_batch() from public,anon,authenticated;
revoke execute on function public.jamaa_push_result(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.jamaa_push_subscription(uuid,text,text,text) to authenticated;
grant execute on function public.jamaa_push_batch(), public.jamaa_push_result(uuid,uuid,text) to service_role;
select cron.schedule('jamaa-prune-push','37 * * * *',
  'delete from private.push_outbox j using private.notifications n where n.id=j.notification_id and n.created_at<now()-interval ''1 day''');
