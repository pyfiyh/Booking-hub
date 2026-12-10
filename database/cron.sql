-- =====================================================================
-- Scheduled jobs. Run AFTER schema.sql and AFTER deploying the Edge Functions.
-- Replace YOUR_PROJECT_REF and YOUR_SERVICE_ROLE_KEY (Project Settings > API).
-- Safe to re-run.
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname in ('booking-maintenance', 'send-notifications');

-- 1) Every 5 min: release unpaid holds, flag missed bookings (emails a rebook link), queue reminders
select cron.schedule('booking-maintenance', '*/5 * * * *',
  $$ select expire_unpaid(); select mark_missed(); select enqueue_reminders(); $$);

-- 2) Every 5 min: send queued emails / SMS / WhatsApp via the Edge Function
select cron.schedule('send-notifications', '*/5 * * * *',
  $$ select net.http_post(
       url     := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-notifications',
       headers := jsonb_build_object(
                    'Content-Type',  'application/json',
                    'Authorization', 'Bearer YOUR_SERVICE_ROLE_KEY')
     ); $$);

-- To remove later:  select cron.unschedule('booking-maintenance');
--                   select cron.unschedule('send-notifications');
