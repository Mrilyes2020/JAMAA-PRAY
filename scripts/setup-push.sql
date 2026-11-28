-- Create jamaa_push_url and jamaa_push_worker_key in Supabase Vault before executing.
create extension if not exists pg_net;
select cron.schedule('jamaa-push-worker','* * * * *',$job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='jamaa_push_url'),
    headers := jsonb_build_object('Content-Type','application/json','x-jamaa-worker',
      (select decrypted_secret from vault.decrypted_secrets where name='jamaa_push_worker_key')),
    body := '{}'::jsonb,timeout_milliseconds := 40000
  );
$job$);
