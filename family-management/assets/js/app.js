// Entry point umum untuk semua halaman. Halaman memilih perilaku lewat <body data-page="...">.
import { MODULES, FAMILY_LABEL, ROLE_LABELS, APP_NAME, path } from './config.js';
import {
  requireSession,
  loadUserContext,
  signOut,
  initLoginPage,
  initResetPasswordPage,
  redirectFromIndex,
} from './auth.js';
import { escapeHtml, getGreeting, formatDateID, formatDateTimeID, formatRupiah, todayISO } from './utils.js';
import { showToast, loadingState, emptyState, pageHeader, dbErrorMessage } from './ui.js';
import { getDashboardFinancial } from './data/financial.js';
import { renderFinancial } from './modules/financial.js';
import { renderPurchasing } from './modules/purchasing.js';
import { renderHousehold } from './modules/household.js';
import { renderSchedule } from './modules/schedule.js';
import { renderFamilyMeeting } from './modules/meeting.js';
import { renderRisk } from './modules/risk.js';
import { renderSpiritual } from './modules/spiritual.js';
import { renderHealth } from './modules/health.js';
import { renderFamilySocial, daysUntil } from './modules/family-social.js';
import { renderCareer } from './modules/career.js';
import { renderParenting } from './modules/parenting.js';
import { renderRecipes } from './modules/recipes.js';
import { renderAssetFuture } from './modules/asset-future.js';
import { listRows } from './data/common.js';
import { loadToday } from './data/today.js';
import { enableTableSearch } from './table-search.js';
import { bellHtml, initNotifications, registerServiceWorker } from './notifications.js';
import { getDashboardEvents } from './data/schedule.js';
import { getDashboardTasks } from './data/household.js';

const MODULE_RENDERERS = { financial: renderFinancial, purchasing: renderPurchasing, household: renderHousehold, recipes: renderRecipes, schedule: renderSchedule, 'family-meeting': renderFamilyMeeting, risk: renderRisk, spiritual: renderSpiritual, health: renderHealth, 'family-social': renderFamilySocial, career: renderCareer, parenting: renderParenting, 'assets-future': renderAssetFuture };

export { showToast, loadingState, emptyState, pageHeader };

/* ---------- Shell (sidebar, topbar, offcanvas, bottom nav) ---------- */

const navList = (active) =>
  MODULES.map(
    (m) => `<a class="nav-link-item ${m.key === active ? 'active' : ''}" href="${path(m.href)}"${
      m.key === active ? ' aria-current="page"' : ''
    }><i class="bi ${m.icon}"></i><span>${escapeHtml(m.label)}</span></a>`,
  ).join('');

const brand = () =>
  `<a class="brand" href="${path('pages/dashboard.html')}"><img src="${path('assets/images/logo.svg')}" alt="" width="40" height="40"><span><strong>Ryka &amp; Adit</strong><small>Family Management</small></span></a>`;

const userBox = (ctx) => `<div class="user-box">
  <div class="user-avatar">${escapeHtml(ctx.displayName.charAt(0).toUpperCase())}</div>
  <div class="user-meta"><div class="user-name">${escapeHtml(ctx.displayName)}</div>
  <div class="user-role">${escapeHtml(ROLE_LABELS[ctx.role] ?? 'Belum terhubung')}</div></div>
  <button class="btn btn-sm btn-outline-light" type="button" data-action="logout" title="Keluar" aria-label="Keluar"><i class="bi bi-box-arrow-right"></i></button>
</div>`;

function renderShell(active, ctx) {
  const current = MODULES.find((m) => m.key === active);
  const bottom = ['dashboard', 'financial', 'schedule', 'household']
    .map((key) => MODULES.find((m) => m.key === key))
    .map(
      (m) => `<a class="bottom-link ${m.key === active ? 'active' : ''}" href="${path(m.href)}"><i class="bi ${m.icon}"></i><span>${escapeHtml(
        m.label.split(' ')[0],
      )}</span></a>`,
    )
    .join('');

  document.getElementById('app').innerHTML = `
  <div class="app-shell">
    <aside class="sidebar d-none d-lg-flex">
      ${brand()}
      <nav class="sidebar-nav" aria-label="Navigasi utama">${navList(active)}</nav>
      ${userBox(ctx)}
    </aside>
    <div class="main-wrap">
      <header class="topbar">
        <button class="btn btn-icon d-lg-none" type="button" data-bs-toggle="offcanvas" data-bs-target="#navOffcanvas" aria-controls="navOffcanvas" aria-label="Buka menu"><i class="bi bi-list"></i></button>
        <div class="topbar-title">${escapeHtml(current?.label ?? 'Family Management')}</div>
        <div class="topbar-date d-none d-md-block">${escapeHtml(formatDateID())}</div>
        ${ctx.membership ? bellHtml() : ''}
      </header>
      <main id="pageContent" class="page-content"></main>
    </div>
    <nav class="bottom-nav d-lg-none" aria-label="Navigasi cepat">${bottom}
      <button class="bottom-link" type="button" data-bs-toggle="offcanvas" data-bs-target="#navOffcanvas" aria-label="Menu lengkap"><i class="bi bi-grid-3x3-gap"></i><span>Menu</span></button>
    </nav>
    <div class="offcanvas offcanvas-start sidebar-offcanvas" tabindex="-1" id="navOffcanvas" aria-labelledby="navOffcanvasLabel">
      <div class="offcanvas-header"><span id="navOffcanvasLabel" class="visually-hidden">Menu</span>${brand()}
        <button type="button" class="btn-close btn-close-white" data-bs-dismiss="offcanvas" aria-label="Tutup"></button></div>
      <div class="offcanvas-body d-flex flex-column p-0"><nav class="sidebar-nav" aria-label="Navigasi utama">${navList(active)}</nav>${userBox(ctx)}</div>
    </div>
  </div>
  <div class="toast-container position-fixed top-0 end-0 p-3" id="toastContainer"></div>`;

  document.title = `${current?.label ?? 'Halaman'} · ${APP_NAME}`;
  document.querySelectorAll('[data-action="logout"]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      await signOut();
    }),
  );
  return document.getElementById('pageContent');
}

/* ---------- Halaman ---------- */

const SUMMARY_CARDS = [
  { key: 'balance', icon: 'bi-wallet2', label: 'Saldo', note: 'Memuat…' },
  { key: 'transactions', icon: 'bi-receipt', label: 'Pengeluaran Bulan Ini', note: 'Memuat…' },
  { key: 'events', icon: 'bi-calendar-event', label: 'Agenda 7 Hari ke Depan', note: 'Memuat…' },
  { key: 'tasks', icon: 'bi-list-check', label: 'Tugas Rumah Aktif', note: 'Memuat…' },
  { key: 'dates', icon: 'bi-calendar-heart', label: 'Tanggal Penting 30 Hari', note: 'Memuat…' },
  { key: 'risks', icon: 'bi-shield-exclamation', label: 'Risiko Tinggi/Kritis', note: 'Memuat…' },
];

function renderDashboard(root, ctx) {
  const roleLabel = ROLE_LABELS[ctx.role] ?? '—';
  const warning = ctx.membership
    ? ''
    : `<div class="alert alert-warning" role="alert"><i class="bi bi-exclamation-triangle me-2"></i>Akun ini belum terhubung ke household${
        ctx.error ? ' atau data tidak dapat dimuat' : ''
      }. Minta administrator menjalankan <code>supabase/setup_household.sql</code>.</div>`;

  root.innerHTML = `
    ${warning}
    <section class="hero-card">
      <div>
        <div class="hero-greeting">${escapeHtml(getGreeting())},</div>
        <h1 class="hero-name">${escapeHtml(ctx.displayName)}</h1>
        <div class="hero-meta">
          <span class="badge badge-role">${escapeHtml(roleLabel)}</span>
          <span><i class="bi bi-house-heart me-1"></i>${escapeHtml(ctx.householdName ?? FAMILY_LABEL)}</span>
        </div>
      </div>
      <div class="hero-date d-none d-md-block">${escapeHtml(formatDateID())}</div>
    </section>

    <section class="row g-3 mb-4" aria-label="Ringkasan">
      ${SUMMARY_CARDS.map(
        (c) => `<div class="col-6 col-xl-3"><div class="card stat-card h-100"><div class="card-body">
          <div class="stat-icon"><i class="bi ${c.icon}"></i></div>
          <div class="stat-label">${escapeHtml(c.label)}</div>
          <div class="stat-value" data-value="${c.key}">—</div>
          <div class="stat-note" data-note="${c.key}">${escapeHtml(c.note)}</div></div></div></div>`,
      ).join('')}
    </section>

    <section class="mb-4" aria-label="Akses cepat">
      <h2 class="section-title">Akses Cepat</h2>
      <div class="row g-3">
        ${MODULES.filter((m) => m.key !== 'dashboard')
          .map(
            (m) => `<div class="col-6 col-md-4 col-xl-3"><a class="card quick-card h-100" href="${path(m.href)}"><div class="card-body">
              <i class="bi ${m.icon} quick-icon"></i><div class="quick-title">${escapeHtml(m.label)}</div>
              <div class="quick-desc">${escapeHtml(m.desc)}</div></div></a></div>`,
          )
          .join('')}
      </div>
    </section>

    <section aria-label="Hari ini" data-today>
      <h2 class="section-title">Hari Ini &amp; Terlambat</h2>
      <div class="card"><div class="card-body" data-today-body>${loadingState()}</div></div>
    </section>`;
}

async function fillToday(root) {
  const box = root.querySelector('[data-today-body]');
  if (!box) return;
  const modLabel = (key) => MODULES.find((m) => m.key === key);
  const row = (i, overdue) => {
    const m = modLabel(i.module);
    const days = overdue ? Math.round((Date.parse(`${todayISO()}T00:00:00Z`) - Date.parse(`${i.date}T00:00:00Z`)) / 86400000) : 0;
    const time = i.at ? new Date(i.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).replace(':', '.') : '';
    return `<a class="list-group-item list-group-item-action d-flex align-items-center gap-3" href="${path(m.href)}">
      <i class="bi ${m.icon} fs-5 text-muted"></i>
      <div class="flex-grow-1"><div class="fw-bold">${escapeHtml(i.title)}</div><small class="text-muted">${escapeHtml(i.label)}${time ? ` · ${time}` : ''}</small></div>
      ${overdue ? `<span class="badge text-bg-danger">Terlambat ${days} hari</span>` : '<span class="badge text-bg-primary">Hari ini</span>'}</a>`;
  };
  const group = (title, items, overdue) => (items.length ? `<h3 class="h6 text-muted mt-3 mb-2">${title} (${items.length})</h3>
    <div class="list-group">${items.slice(0, 25).map((i) => row(i, overdue)).join('')}</div>${items.length > 25 ? `<div class="small text-muted mt-1">dan ${items.length - 25} lainnya</div>` : ''}` : '');
  try {
    const t = await loadToday();
    const warn = t.failed ? `<div class="alert alert-warning small mb-0 mt-3"><i class="bi bi-exclamation-triangle me-1"></i>${t.failed} sumber data tidak dapat dimuat; daftar mungkin belum lengkap.</div>` : '';
    box.innerHTML = t.overdue.length || t.today.length
      ? `${group('Terlambat', t.overdue, true)}${group('Hari ini', t.today, false)}${warn}`
      : `${emptyState({ icon: 'bi-check2-circle', title: 'Tidak ada yang bertenggat hari ini', text: 'Tugas, kewajiban, agenda, dan jadwal dari semua modul yang jatuh tempo hari ini akan muncul di sini.' })}${warn}`;
  } catch (error) {
    console.error(error);
    box.innerHTML = emptyState({ icon: 'bi-exclamation-octagon', title: 'Tidak dapat dimuat', text: dbErrorMessage(error) });
  }
}

async function fillDashboardFinancial(root) {
  const set = (key, value, note) => {
    const v = root.querySelector(`[data-value="${key}"]`);
    const n = root.querySelector(`[data-note="${key}"]`);
    if (v) v.textContent = value;
    if (n) n.textContent = note;
  };
  try {
    const f = await getDashboardFinancial();
    set('balance', f.hasAccounts ? formatRupiah(f.totalBalance) : '—', f.hasAccounts ? 'Total semua akun aktif' : 'Belum ada akun');
    set('transactions', formatRupiah(f.expense), `${f.count} transaksi bulan ini`);
  } catch (error) {
    console.error(error);
    set('balance', '—', 'Tidak dapat dimuat');
    set('transactions', '—', 'Tidak dapat dimuat');
  }
  try {
    const t = await getDashboardTasks(todayISO());
    set('tasks', String(t.open), t.overdue ? `${t.overdue} terlambat` : 'Tidak ada yang terlambat');
  } catch (error) {
    console.error(error);
    set('tasks', '—', 'Tidak dapat dimuat');
  }
  try {
    const ev = await getDashboardEvents();
    set('events', String(ev.weekCount), ev.next ? `Berikutnya: ${ev.next.title} · ${formatDateTimeID(ev.next.start_at, ev.next.is_all_day)}` : 'Belum ada agenda mendatang');
  } catch (error) {
    console.error(error);
    set('events', '—', 'Tidak dapat dimuat');
  }
  try {
    const dates = (await listRows('important_dates', { order: [['date', true]] }))
      .map((d) => ({ ...d, days: daysUntil(d.date, d.recurring_yearly) })).filter((d) => d.days >= 0 && d.days <= 30).sort((x, y) => x.days - y.days);
    set('dates', String(dates.length), dates[0] ? `Berikutnya: ${dates[0].title} (${dates[0].days === 0 ? 'hari ini' : `${dates[0].days} hari lagi`})` : 'Tidak ada dalam 30 hari');
  } catch (error) {
    console.error(error);
    set('dates', '—', 'Tidak dapat dimuat');
  }
  try {
    const risks = (await listRows('v_risk_overview', { order: [['risk_score', false]] })).filter((r) => r.status !== 'closed' && ['high', 'critical'].includes(r.risk_level));
    set('risks', String(risks.length), risks[0] ? `Tertinggi: ${risks[0].title} (skor ${risks[0].risk_score})` : 'Tidak ada risiko tinggi');
  } catch (error) {
    console.error(error);
    set('risks', '—', 'Tidak dapat dimuat');
  }
}

function renderModulePlaceholder(root, key) {
  const mod = MODULES.find((m) => m.key === key);
  root.innerHTML = `${pageHeader(mod.label, mod.desc)}
    <div class="card"><div class="card-body">${emptyState({
      icon: mod.icon,
      title: `Modul ${mod.label} belum diimplementasikan`,
      text: 'Modul ini akan dibangun pada tahap pengembangan berikutnya.',
      actionHtml: `<a class="btn btn-navy" href="${path('pages/dashboard.html')}"><i class="bi bi-arrow-left me-1"></i>Kembali ke Dashboard</a>`,
    })}</div></div>`;
}

async function bootProtectedPage(page) {
  const app = document.getElementById('app');
  app.innerHTML = loadingState('Memeriksa sesi…');

  const session = await requireSession();
  if (!session) return;

  const ctx = await loadUserContext(session);
  const root = renderShell(page, ctx);
  enableTableSearch(root);
  registerServiceWorker();
  if (ctx.membership) initNotifications(ctx);

  if (page === 'dashboard') {
    renderDashboard(root, ctx);
    if (ctx.membership) { fillDashboardFinancial(root); fillToday(root); }
  } else if (!ctx.membership) {
    root.innerHTML = emptyState({
      icon: 'bi-person-exclamation',
      title: 'Akun belum terhubung ke household',
      text: 'Minta administrator menjalankan supabase/setup_household.sql.',
    });
  } else if (MODULE_RENDERERS[page]) await MODULE_RENDERERS[page](root, ctx);
  else if (MODULES.some((m) => m.key === page)) renderModulePlaceholder(root, page);
  else root.innerHTML = emptyState({ icon: 'bi-question-circle', title: 'Halaman tidak ditemukan' });
}

/* ---------- Dispatcher ---------- */

async function main() {
  const page = document.body.dataset.page;
  try {
    if (page === 'login') await initLoginPage();
    else if (page === 'reset-password') await initResetPasswordPage();
    else if (page === 'index') await redirectFromIndex();
    else await bootProtectedPage(page);
  } catch (error) {
    console.error(error);
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = emptyState({
        icon: 'bi-exclamation-octagon',
        title: 'Terjadi kesalahan',
        text: 'Halaman tidak dapat dimuat. Muat ulang atau coba lagi nanti.',
        actionHtml: `<a class="btn btn-navy" href="${path('login.html')}">Ke halaman login</a>`,
      });
    }
  }
}

main();
