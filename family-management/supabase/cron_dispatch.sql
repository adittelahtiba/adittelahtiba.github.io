-- =============================================================================
-- cron_dispatch.sql — Jadwalkan pengiriman push/email (Edge Function `notify`) tiap jam.
-- Jalankan SEKALI di SQL Editor setelah: (1) migration 017, (2) Edge Function `notify` ter-deploy,
-- (3) ekstensi pg_cron dan pg_net aktif (Dashboard → Database → Extensions).
-- Ganti dua nilai di bawah: PROJECT_REF dan CRON_SECRET (sama dengan secret CRON_SECRET di Edge Function).
-- Pengiriman hanya terjadi 06.00–21.59 WIB; di luar jam itu notifikasi tetap dibuat dan tampil di lonceng.
-- =============================================================================
select cron.schedule(
  'notify-dispatch',
  '10 * * * *',
  $$
  select net.http_post(
    url     := 'https://akzaqdvwfkupzccxasga.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '81a53647ebd04453c95a11475697778609731d4737ceae14'),
    body    := jsonb_build_object('action', 'dispatch')
  );
  $$
);

-- Untuk menghentikan:  select cron.unschedule('notify-dispatch');
-- Untuk memeriksa:     select * from cron.job_run_details order by start_time desc limit 10;
