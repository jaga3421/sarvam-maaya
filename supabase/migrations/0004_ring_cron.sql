-- It does nothing until the owner has added the two secrets, `app_url` and `cron_secret`, to the vault by hand.
-- They are never committed.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('maaya-ring-due', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_url') || '/api/internal/ring-due',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  )
  where (select count(*) from vault.decrypted_secrets where name in ('app_url', 'cron_secret')) = 2;
$$);
