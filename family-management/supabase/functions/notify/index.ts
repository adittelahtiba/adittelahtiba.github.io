// Supabase Edge Function `notify` — mengirim Web Push dan ringkasan email untuk notifikasi baru.
//
// Aksi (JSON body { action }):
//   public-key : mengembalikan VAPID public key (dipakai aplikasi untuk berlangganan push).
//   test       : mengirim notifikasi uji ke perangkat milik pengguna yang login (Authorization: Bearer <token pengguna>).
//   dispatch   : dipanggil terjadwal (header x-cron-secret = CRON_SECRET). Membuat notifikasi baru
//                (public.generate_notifications_all), lalu mengirim push/email untuk yang belum terkirim.
//                Hanya 06.00–21.59 WIB (di luar jam itu hanya membuat notifikasi; kirim { force: true } untuk memaksa).
//
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:…), CRON_SECRET,
//          RESEND_API_KEY + EMAIL_FROM (opsional, untuk email). SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY otomatis.
// Deploy dengan --no-verify-jwt (autentikasi dilakukan di dalam fungsi; kompatibel dengan kunci API baru).
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const env = (k) => Deno.env.get(k) ?? '';
const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const pushReady = Boolean(env('VAPID_PUBLIC_KEY') && env('VAPID_PRIVATE_KEY') && env('VAPID_SUBJECT'));
if (pushReady) webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));

function safeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Kirim payload ke semua perangkat pengguna; langganan yang sudah tidak berlaku (404/410) dihapus. */
async function pushToUser(userId, payload) {
  if (!pushReady) return { sent: 0, failed: 0, skipped: 'VAPID belum dikonfigurasi' };
  const { data: subs, error } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId);
  if (error) throw error;
  let sent = 0;
  let failed = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 6 * 3600 });
      sent += 1;
    } catch (err) {
      failed += 1;
      if (err?.statusCode === 404 || err?.statusCode === 410) await admin.from('push_subscriptions').delete().eq('id', s.id);
      else console.error('push gagal', err?.statusCode, err?.body);
    }
  }
  return { sent, failed };
}

async function emailDigest(userId, items) {
  if (!env('RESEND_API_KEY') || !env('EMAIL_FROM')) return { sent: false, reason: 'email belum dikonfigurasi' };
  const { data, error } = await admin.auth.admin.getUserById(userId);
  const to = data?.user?.email;
  if (error || !to) return { sent: false, reason: 'email pengguna tidak ditemukan' };
  const rows = items.map((n) => `<li><strong>${esc(n.title)}</strong> — ${esc(n.body ?? '')}</li>`).join('');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env('EMAIL_FROM'), to: [to], subject: `Family Management: ${items.length} pengingat`,
      html: `<p>Pengingat untuk hari ini dan besok:</p><ul>${rows}</ul><p style="color:#888;font-size:12px">Matikan ringkasan email lewat ikon lonceng → Pengaturan di aplikasi.</p>`,
    }),
  });
  if (!res.ok) { console.error('email gagal', res.status, await res.text()); return { sent: false, reason: `HTTP ${res.status}` }; }
  return { sent: true };
}

async function dispatch(force) {
  const { error: genError } = await admin.rpc('generate_notifications_all');
  if (genError) throw genError;
  const hourWib = new Date(Date.now() + 7 * 3600 * 1000).getUTCHours();
  if (!force && (hourWib < 6 || hourWib >= 22)) return { generated: true, dispatched: false, reason: 'di luar jam kirim (06.00–21.59 WIB)' };

  const since = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
  const { data: pending, error } = await admin.from('notifications').select('id, user_id, title, body, module').is('pushed_at', null).gte('created_at', since).order('created_at').limit(500);
  if (error) throw error;
  const byUser = new Map();
  for (const n of pending ?? []) byUser.set(n.user_id, [...(byUser.get(n.user_id) ?? []), n]);

  const { data: prefs } = await admin.from('notification_preferences').select('user_id, push_enabled, email_enabled').in('user_id', [...byUser.keys()]);
  const prefOf = new Map((prefs ?? []).map((p) => [p.user_id, p]));

  const summary = { users: byUser.size, pushSent: 0, emailsSent: 0, errors: [] };
  for (const [userId, items] of byUser) {
    const pref = prefOf.get(userId) ?? { push_enabled: true, email_enabled: false };
    try {
      if (pref.push_enabled) {
        const payloads = items.length <= 3
          ? items.map((n) => ({ title: n.title, body: n.body, module: n.module, tag: n.id }))
          : [{ title: `${items.length} pengingat baru`, body: items.slice(0, 3).map((n) => n.title).join(' · '), module: 'dashboard', tag: `digest-${Date.now()}` }];
        for (const p of payloads) summary.pushSent += (await pushToUser(userId, p)).sent ?? 0;
      }
      if (pref.email_enabled && (await emailDigest(userId, items)).sent) summary.emailsSent += 1;
    } catch (err) {
      console.error('dispatch pengguna gagal', userId, err);
      summary.errors.push(String(err?.message ?? err));
    }
    const ids = items.map((n) => n.id);
    for (let i = 0; i < ids.length; i += 100) await admin.from('notifications').update({ pushed_at: new Date().toISOString() }).in('id', ids.slice(i, i + 100));
  }
  return { generated: true, dispatched: true, ...summary };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    switch (body.action) {
      case 'public-key':
        return json({ publicKey: env('VAPID_PUBLIC_KEY') || null });
      case 'test': {
        const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
        const { data, error } = await admin.auth.getUser(token);
        if (error || !data?.user) return json({ error: 'Tidak terautentikasi.' }, 401);
        const r = await pushToUser(data.user.id, { title: 'Notifikasi uji', body: 'Push notification berfungsi di perangkat ini.', module: 'dashboard', tag: 'test' });
        return json(r);
      }
      case 'dispatch':
        if (!safeEqual(req.headers.get('x-cron-secret') ?? '', env('CRON_SECRET'))) return json({ error: 'Tidak diizinkan.' }, 401);
        return json(await dispatch(Boolean(body.force)));
      default:
        return json({ error: 'Aksi tidak dikenal.' }, 400);
    }
  } catch (err) {
    console.error(err);
    return json({ error: 'Terjadi kesalahan di server.' }, 500);
  }
});
