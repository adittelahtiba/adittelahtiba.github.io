// Lonceng notifikasi (daftar di aplikasi), pengaturan push/email, dan pendaftaran service worker.
// Notifikasi dibuat server (fungsi database); push/email dikirim Edge Function `notify`.
import { supabase } from './supabase.js';
import { MODULES, path } from './config.js';
import { escapeHtml, formatDateTimeID } from './utils.js';
import { infoModal, showToast, dbErrorMessage } from './ui.js';

const REFRESH_KEY = 'notif:lastRefresh';
const REFRESH_EVERY_MS = 10 * 60 * 1000;
const POLL_MS = 60 * 1000;
const KIND = { overdue: ['Terlambat', 'danger'], today: ['Hari ini', 'primary'], soon: ['Besok', 'secondary'], info: ['Info', 'info'] };

export const bellHtml = () => `<div class="dropdown notif-bell">
  <button class="btn btn-icon position-relative" type="button" id="notifBtn" data-bs-toggle="dropdown" data-bs-auto-close="outside" aria-expanded="false" aria-label="Notifikasi">
    <i class="bi bi-bell"></i><span class="notif-badge d-none" id="notifBadge" aria-live="polite">0</span></button>
  <div class="dropdown-menu dropdown-menu-end notif-panel p-0" aria-labelledby="notifBtn">
    <div class="notif-head d-flex align-items-center gap-2 px-3 py-2 border-bottom">
      <strong class="flex-grow-1">Notifikasi</strong>
      <button class="btn btn-sm btn-link p-0" type="button" data-notif="read-all">Tandai semua dibaca</button>
      <button class="btn btn-sm btn-outline-secondary" type="button" data-notif="settings" aria-label="Pengaturan notifikasi" title="Pengaturan"><i class="bi bi-gear"></i></button>
    </div>
    <div class="notif-list" id="notifList"></div>
  </div></div>`;

export function registerServiceWorker() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(path('sw.js')).catch((e) => console.error('Service worker gagal didaftarkan', e));
}

function timeAgo(iso) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'baru saja';
  if (s < 3600) return `${Math.floor(s / 60)} menit lalu`;
  if (s < 86400) return `${Math.floor(s / 3600)} jam lalu`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} hari lalu`;
  return formatDateTimeID(iso, true);
}

export function initNotifications(ctx) {
  const root = document.querySelector('.notif-bell');
  if (!root) return;
  const badge = root.querySelector('#notifBadge');
  const list = root.querySelector('#notifList');
  const btn = root.querySelector('#notifBtn');

  async function updateBadge() {
    const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
    if (error) { console.error(error); return; }
    badge.textContent = count > 99 ? '99+' : String(count ?? 0);
    badge.classList.toggle('d-none', !count);
    btn.setAttribute('aria-label', count ? `Notifikasi, ${count} belum dibaca` : 'Notifikasi');
  }

  async function refreshServer(force = false) {
    const last = Number(sessionStorage.getItem(REFRESH_KEY) ?? 0);
    if (!force && Date.now() - last < REFRESH_EVERY_MS) return;
    sessionStorage.setItem(REFRESH_KEY, String(Date.now()));
    const { error } = await supabase.rpc('refresh_my_notifications');
    if (error) console.error('Pembuatan notifikasi gagal', error);
  }

  async function renderList() {
    list.innerHTML = '<div class="text-center text-muted py-4"><div class="spinner-border spinner-border-sm me-2" aria-hidden="true"></div>Memuat…</div>';
    const { data, error } = await supabase.from('notifications').select('id, kind, module, title, body, due_date, read_at, created_at')
      .order('created_at', { ascending: false }).limit(30);
    if (error) { list.innerHTML = `<div class="text-danger small p-3">${escapeHtml(dbErrorMessage(error))}</div>`; return; }
    if (!data.length) { list.innerHTML = '<div class="text-center text-muted py-4 px-3"><i class="bi bi-bell-slash fs-3 d-block mb-2"></i>Belum ada notifikasi.<br><small>Pengingat tenggat dan jadwal akan muncul di sini.</small></div>'; return; }
    list.innerHTML = data.map((n) => {
      const mod = MODULES.find((m) => m.key === n.module) ?? MODULES[0];
      const kind = KIND[n.kind] ?? KIND.info;
      return `<a class="notif-item d-flex gap-2 px-3 py-2 ${n.read_at ? '' : 'unread'}" href="${escapeHtml(path(mod.href))}" data-id="${escapeHtml(n.id)}">
        <i class="bi ${mod.icon} fs-5 text-muted mt-1"></i>
        <div class="flex-grow-1"><div class="notif-title">${escapeHtml(n.title)}</div>
          <div class="small"><span class="badge text-bg-${kind[1]}">${escapeHtml(kind[0])}</span> <span class="text-muted">${escapeHtml(n.body ?? '')} · ${escapeHtml(timeAgo(n.created_at))}</span></div></div>
        ${n.read_at ? '' : '<span class="notif-dot" aria-label="Belum dibaca"></span>'}</a>`;
    }).join('');
  }

  list.addEventListener('click', (e) => {
    const a = e.target.closest('.notif-item');
    if (!a) return;
    // Tandai dibaca lalu biarkan tautan membuka modul (permintaan dikirim sebelum navigasi).
    supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', a.dataset.id).is('read_at', null).then(() => {});
  });
  root.querySelector('[data-notif="read-all"]').addEventListener('click', async () => {
    const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    if (error) { showToast(dbErrorMessage(error), 'danger'); return; }
    await Promise.all([renderList(), updateBadge()]);
  });
  root.querySelector('[data-notif="settings"]').addEventListener('click', () => openSettings(ctx));
  root.addEventListener('show.bs.dropdown', async () => { await refreshServer(true).catch(() => {}); await Promise.all([renderList(), updateBadge()]); });

  (async () => { await refreshServer().catch(console.error); await updateBadge(); })();
  const timer = setInterval(() => { if (!document.hidden) updateBadge(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshServer().catch(() => {}).then(updateBadge); } });
  window.addEventListener('pagehide', () => clearInterval(timer));
}

/* ---------- Pengaturan ---------- */
const urlBase64ToUint8Array = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

async function swRegistration() {
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('Service worker belum siap.')), 6000));
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

async function currentSubscription() {
  if (!pushSupported()) return null;
  try { return await (await swRegistration()).pushManager.getSubscription(); } catch { return null; }
}

async function enablePush() {
  if (Notification.permission === 'denied') throw Object.assign(new Error('x'), { userMessage: 'Izin notifikasi diblokir di browser. Ubah lewat pengaturan situs, lalu coba lagi.' });
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw Object.assign(new Error('x'), { userMessage: 'Izin notifikasi tidak diberikan.' });
  const { data, error } = await supabase.functions.invoke('notify', { body: { action: 'public-key' } });
  if (error || !data?.publicKey) throw Object.assign(new Error('x'), { userMessage: 'Layanan push belum disiapkan di server (Edge Function notify / kunci VAPID). Lihat README bagian Notifikasi.' });
  const reg = await swRegistration();
  let sub = await reg.pushManager.getSubscription();
  if (sub) await sub.unsubscribe().catch(() => {}); // pastikan memakai kunci server saat ini
  sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(data.publicKey) });
  const j = sub.toJSON();
  const { error: regError } = await supabase.rpc('register_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_user_agent: navigator.userAgent });
  if (regError) { await sub.unsubscribe().catch(() => {}); throw regError; }
}

async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}

function openSettings(ctx) {
  const { el, body } = infoModal({ title: 'Pengaturan Notifikasi', size: '' });
  body.innerHTML = '<div class="text-center text-muted py-3">Memuat…</div>';

  (async () => {
    const { data: prefRow } = await supabase.from('notification_preferences').select('push_enabled, email_enabled').maybeSingle();
    const prefs = { push_enabled: prefRow?.push_enabled ?? true, email_enabled: prefRow?.email_enabled ?? false };

    body.innerHTML = `
      <section class="mb-4"><h3 class="h6">Perangkat ini</h3>
        <p class="small text-muted mb-2" data-status></p>
        <div class="d-flex gap-2 flex-wrap"><button class="btn btn-navy btn-sm" type="button" data-toggle></button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-test>Kirim notifikasi uji</button></div></section>
      <section><h3 class="h6">Preferensi akun</h3>
        <div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="prefPush" ${prefs.push_enabled ? 'checked' : ''}><label class="form-check-label" for="prefPush">Terima push di semua perangkat saya</label></div>
        <div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="prefEmail" ${prefs.email_enabled ? 'checked' : ''}><label class="form-check-label" for="prefEmail">Kirim ringkasan pengingat ke email akun (${escapeHtml(ctx.user?.email ?? '')})</label></div>
        <div class="form-text mt-2">Notifikasi dikirim 06.00–21.59 WIB. Data kesehatan hanya diingatkan kepada pemiliknya.</div></section>`;
    const status = body.querySelector('[data-status]');
    const toggle = body.querySelector('[data-toggle]');
    const test = body.querySelector('[data-test]');

    const paint = async () => {
      if (!pushSupported()) {
        status.textContent = isIOS() && !isStandalone()
          ? 'Di iPhone/iPad, push hanya tersedia setelah aplikasi ditambahkan ke Layar Utama (Bagikan → Tambah ke Layar Utama), lalu dibuka dari ikon tersebut.'
          : 'Browser ini tidak mendukung push notification. Lonceng di aplikasi tetap berfungsi.';
        toggle.disabled = true; test.disabled = true; toggle.textContent = 'Aktifkan push'; return;
      }
      const sub = await currentSubscription();
      const denied = Notification.permission === 'denied';
      status.textContent = sub ? 'Push aktif di perangkat ini.' : denied ? 'Izin notifikasi diblokir di browser untuk situs ini.' : 'Push belum aktif di perangkat ini.';
      toggle.textContent = sub ? 'Matikan push di perangkat ini' : 'Aktifkan push di perangkat ini';
      toggle.className = `btn btn-sm ${sub ? 'btn-outline-danger' : 'btn-navy'}`;
      toggle.disabled = !sub && denied;
      test.disabled = !sub;
    };
    await paint();

    const busy = async (button, fn) => {
      button.disabled = true;
      try { await fn(); } catch (err) { showToast(err?.userMessage || dbErrorMessage(err), 'danger'); } finally { await paint(); }
    };
    toggle.addEventListener('click', () => busy(toggle, async () => {
      if (await currentSubscription()) { await disablePush(); showToast('Push dimatikan di perangkat ini.'); } else { await enablePush(); showToast('Push diaktifkan di perangkat ini.'); }
    }));
    test.addEventListener('click', () => busy(test, async () => {
      const { data, error } = await supabase.functions.invoke('notify', { body: { action: 'test' } });
      if (error) throw Object.assign(new Error('x'), { userMessage: 'Notifikasi uji gagal dikirim. Pastikan Edge Function notify sudah di-deploy dan kunci VAPID terpasang.' });
      showToast(data?.sent ? 'Notifikasi uji dikirim.' : 'Tidak ada perangkat yang menerima (periksa langganan push).', data?.sent ? 'success' : 'warning');
    }));

    const savePrefs = async () => {
      const { error } = await supabase.from('notification_preferences').upsert({
        user_id: ctx.user.id, push_enabled: body.querySelector('#prefPush').checked, email_enabled: body.querySelector('#prefEmail').checked, updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
      if (error) showToast(dbErrorMessage(error), 'danger'); else showToast('Preferensi disimpan.');
    };
    body.querySelector('#prefPush').addEventListener('change', savePrefs);
    body.querySelector('#prefEmail').addEventListener('change', savePrefs);
  })().catch((err) => { body.innerHTML = `<div class="text-danger">${escapeHtml(dbErrorMessage(err))}</div>`; });
  return el;
}
