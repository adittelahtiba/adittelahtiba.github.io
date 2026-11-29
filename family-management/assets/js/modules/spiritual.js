// UI modul Spiritual: Aktivitas ibadah (per bulan) dan Target ibadah (progres dari riwayat).
import * as api from '../data/spiritual.js';
import { listMembers } from '../data/financial.js';
import { escapeHtml, formatDateID, currentMonth, monthRange, todayISO } from '../utils.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, confirmDialog, dbErrorMessage } from '../ui.js';

const ACT_STATUS = { planned: ['Direncanakan', 'secondary'], done: ['Selesai', 'success'], skipped: ['Terlewat', 'warning'] };
const GOAL_STATUS = { active: ['Berjalan', 'primary'], completed: ['Tercapai', 'success'], paused: ['Dijeda', 'warning'], cancelled: ['Dibatalkan', 'dark'] };
const GOAL_TYPE = { count: ['kali', 'Jumlah (kali)'], minutes: ['menit', 'Durasi (menit)'], pages: ['halaman', 'Halaman'], days: ['hari', 'Hari'], amount: ['Rp', 'Nominal (Rp)'] };
const CATEGORIES = ['Shalat', 'Tilawah', 'Puasa sunnah', 'Kajian', 'Sedekah', 'Ibadah bersama', 'Dzikir'];

const opt = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
const badge = (pair) => `<span class="badge text-bg-${pair[1]}">${escapeHtml(pair[0])}</span>`;
const fmtDate = (d) => (d ? formatDateID(d, { weekday: undefined, month: 'short' }) : '—');
const num = (n) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Number(n));
const amountText = (type, n) => (type === 'amount' ? `Rp ${num(n)}` : `${num(n)} ${GOAL_TYPE[type][0]}`);
const datalist = (id, values) => `<datalist id="${id}">${values.map((v) => `<option value="${escapeHtml(v)}">`).join('')}</datalist>`;
const lines = (text) => escapeHtml(text ?? '').replace(/\n/g, '<br>');

const TABS = [
  { key: 'activities', label: 'Aktivitas', icon: 'bi-moon-stars' },
  { key: 'goals', label: 'Target Ibadah', icon: 'bi-bullseye' },
];

export async function renderSpiritual(root) {
  const state = { tab: 'activities', members: [], month: currentMonth(), who: 'all', openGoal: null };

  root.innerHTML = `${pageHeader('Spiritual', 'Aktivitas dan target ibadah keluarga.')}
    <ul class="nav nav-pills fin-tabs mb-3" id="spTabs">${TABS.map((t) => `<li class="nav-item"><button class="nav-link" type="button" data-tab="${t.key}"><i class="bi ${t.icon} me-1"></i>${t.label}</button></li>`).join('')}</ul>
    <div id="spBody"></div>`;
  const body = root.querySelector('#spBody');
  const tabs = root.querySelector('#spTabs');

  const memberName = (id) => (id ? state.members.find((m) => m.user_id === id)?.full_name ?? 'Anggota' : 'Bersama');
  const memberOptions = (selected, blankLabel = 'Bersama') => opt('', blankLabel, !selected) + state.members.map((m) => opt(m.user_id, m.full_name ?? 'Tanpa nama', m.user_id === selected)).join('');
  const errorState = (error) => emptyState({
    icon: 'bi-exclamation-octagon', title: 'Data tidak dapat dimuat', text: dbErrorMessage(error),
    actionHtml: '<button class="btn btn-navy" type="button" data-action="retry"><i class="bi bi-arrow-clockwise me-1"></i>Coba lagi</button>',
  });
  const btn = (action, id, icon, cls, label) => `<button class="btn btn-sm btn-outline-${cls}" type="button" data-action="${action}" data-id="${escapeHtml(id)}" title="${label}" aria-label="${label}"><i class="bi ${icon}"></i></button>`;
  const guard = async (fn, okMsg) => { try { await fn(); if (okMsg) showToast(okMsg); await show(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); } };
  const bindActions = (container, rows, handlers) =>
    container.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', async () => {
      const row = rows.find((r) => r.id === b.dataset.id);
      if (row && handlers[b.dataset.action]) await handlers[b.dataset.action](row);
    }));
  const confirmThen = (title, text, fn, okMsg) => async () => { if (await confirmDialog({ title, text })) await guard(fn, okMsg); };
  const stat = (icon, label, value, note = '') => `<div class="col-6 col-lg-3"><div class="card stat-card h-100"><div class="card-body"><div class="stat-icon"><i class="bi ${icon}"></i></div>
    <div class="stat-label">${label}</div><div class="stat-value">${escapeHtml(String(value))}</div><div class="stat-note">${escapeHtml(note)}</div></div></div></div>`;

  async function show() {
    tabs.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
    body.innerHTML = loadingState();
    try {
      if (state.tab === 'goals' && state.openGoal) await renderGoalDetail();
      else await { activities: renderActivities, goals: renderGoals }[state.tab]();
    } catch (error) { body.innerHTML = errorState(error); }
  }
  body.addEventListener('click', (e) => { if (e.target.closest('[data-action="retry"]')) show(); });
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b && (b.dataset.tab !== state.tab || state.openGoal)) { state.tab = b.dataset.tab; state.openGoal = null; show(); }
  });

  /* ================= Aktivitas ================= */
  async function renderActivities() {
    const { start, next } = monthRange(state.month);
    const all = await api.activities.listByRange(start, next);
    const rows = all.filter((a) => state.who === 'all' || (state.who === 'shared' ? a.user_id === null : a.user_id === state.who));
    const done = rows.filter((a) => a.status === 'done');
    const minutes = done.reduce((s, a) => s + (a.duration_minutes ?? 0), 0);
    const days = new Set(done.map((a) => a.activity_date)).size;
    const planned = rows.filter((a) => a.status === 'planned').length;

    body.innerHTML = `
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-end justify-content-between">
        <div class="d-flex flex-wrap gap-2">
          <div><label class="form-label small mb-0" for="spMonth">Bulan</label><input class="form-control" id="spMonth" type="month" value="${escapeHtml(state.month)}"></div>
          <div><label class="form-label small mb-0" for="spWho">Untuk</label><select class="form-select" id="spWho">
            ${opt('all', 'Semua', state.who === 'all')}${opt('shared', 'Bersama', state.who === 'shared')}${state.members.map((m) => opt(m.user_id, m.full_name ?? 'Tanpa nama', state.who === m.user_id)).join('')}</select></div></div>
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Aktivitas</button></div></div>
      <div class="row g-3 mb-3">${stat('bi-check2-circle', 'Aktivitas Selesai', done.length)}${stat('bi-stopwatch', 'Total Durasi', `${num(minutes)} mnt`)}
        ${stat('bi-calendar-check', 'Hari Beribadah', days, 'Hari dengan aktivitas selesai')}${stat('bi-hourglass-split', 'Direncanakan', planned)}</div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Tanggal</th><th>Aktivitas</th><th>Untuk</th><th>Durasi</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((a) => `<tr><td class="text-nowrap">${escapeHtml(fmtDate(a.activity_date))}</td>
          <td><div class="fw-bold">${escapeHtml(a.activity_name)}</div><small class="text-muted">${escapeHtml([a.category, a.notes].filter(Boolean).join(' · '))}</small></td>
          <td>${escapeHtml(memberName(a.user_id))}</td><td>${a.duration_minutes != null ? `${num(a.duration_minutes)} mnt` : '—'}</td><td>${badge(ACT_STATUS[a.status])}</td>
          <td class="text-end text-nowrap">${a.status === 'planned' ? btn('done', a.id, 'bi-check2-circle', 'success', 'Tandai selesai') : ''}${btn('edit', a.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', a.id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-moon-stars', title: 'Belum ada aktivitas', text: 'Catat ibadah yang sudah atau akan dilakukan bulan ini: shalat sunnah, tilawah, puasa, kajian, sedekah, atau ibadah bersama.' })}</div></div>${datalist('dlSpCat', CATEGORIES)}`;

    body.querySelector('#spMonth').addEventListener('change', (e) => { if (e.target.value) { state.month = e.target.value; show(); } });
    body.querySelector('#spWho').addEventListener('change', (e) => { state.who = e.target.value; show(); });
    body.querySelector('[data-action="add"]').addEventListener('click', () => openActivityForm());
    bindActions(body, rows, {
      done: (a) => guard(() => api.activities.update(a.id, { status: 'done' }), 'Aktivitas selesai.'),
      edit: (a) => openActivityForm(a),
      delete: (a) => confirmThen('Hapus aktivitas?', 'Tindakan ini tidak dapat dibatalkan.', () => api.activities.remove(a.id), 'Aktivitas dihapus.')(),
    });
  }

  function openActivityForm(a = null) {
    formModal({
      title: a ? 'Ubah Aktivitas' : 'Aktivitas Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="aName">Aktivitas</label><input class="form-control" id="aName" name="activity_name" maxlength="120" placeholder="mis. Tilawah 1 juz" value="${escapeHtml(a?.activity_name ?? '')}" required><div class="invalid-feedback">Nama aktivitas wajib diisi.</div></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="aCat">Kategori</label><input class="form-control" id="aCat" name="category" list="dlSpCat" maxlength="40" value="${escapeHtml(a?.category ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="aUser">Untuk</label><select class="form-select" id="aUser" name="user_id">${memberOptions(a?.user_id)}</select></div></div>
        <div class="row g-3 mb-3"><div class="col-sm-4"><label class="form-label" for="aDate">Tanggal</label><input class="form-control" id="aDate" name="activity_date" type="date" value="${escapeHtml(a?.activity_date ?? todayISO())}" required></div>
          <div class="col-sm-4"><label class="form-label" for="aDur">Durasi (menit)</label><input class="form-control" id="aDur" name="duration_minutes" type="number" min="0" step="1" value="${a?.duration_minutes ?? ''}"></div>
          <div class="col-sm-4"><label class="form-label" for="aStatus">Status</label><select class="form-select" id="aStatus" name="status">${Object.entries(ACT_STATUS).map(([k, v]) => opt(k, v[0], (a?.status ?? 'done') === k)).join('')}</select></div></div>
        <div class="mb-1"><label class="form-label" for="aNotes">Catatan</label><input class="form-control" id="aNotes" name="notes" maxlength="300" value="${escapeHtml(a?.notes ?? '')}"></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const dur = d.get('duration_minutes');
        const payload = { activity_name: d.get('activity_name').trim(), category: d.get('category').trim() || null, user_id: d.get('user_id') || null,
          activity_date: d.get('activity_date'), duration_minutes: dur === '' ? null : Number(dur), status: d.get('status'), notes: d.get('notes').trim() || null };
        if (a) await api.activities.update(a.id, payload); else await api.activities.create(payload);
        showToast(a ? 'Aktivitas diperbarui.' : 'Aktivitas dicatat.');
        await show();
      },
    });
  }

  /* ================= Target ibadah ================= */
  const bar = (pct, status) => `<div class="progress" role="progressbar" aria-valuenow="${pct ?? 0}" aria-valuemin="0" aria-valuemax="100" style="height:.6rem">
    <div class="progress-bar ${status === 'completed' ? 'bg-success' : ''}" style="width:${pct ?? 0}%"></div></div>`;

  async function renderGoals() {
    const rows = (await api.goals.list()).map((g) => ({ ...g, id: g.goal_id }));
    const order = { active: 0, paused: 1, completed: 2, cancelled: 3 };
    rows.sort((x, y) => order[x.status] - order[y.status] || String(x.period_end ?? '9').localeCompare(String(y.period_end ?? '9')));
    body.innerHTML = `
      <div class="d-flex justify-content-end mb-3"><button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Target Baru</button></div>
      ${rows.length ? `<div class="row g-3">${rows.map((g) => `<div class="col-lg-6"><div class="card h-100"><div class="card-body">
        <div class="d-flex justify-content-between align-items-start gap-2"><h2 class="h6 mb-1">${escapeHtml(g.title)}</h2>${badge(GOAL_STATUS[g.status])}</div>
        <div class="small text-muted mb-2">${escapeHtml(g.period_start || g.period_end ? `${fmtDate(g.period_start)} – ${fmtDate(g.period_end)}` : 'Tanpa periode')}</div>
        ${g.target_value != null ? `${bar(g.progress_pct, g.status)}<div class="d-flex justify-content-between small mt-1 mb-3"><span>${escapeHtml(amountText(g.goal_type, g.current_value))} dari ${escapeHtml(amountText(g.goal_type, g.target_value))}</span><strong>${g.progress_pct ?? 0}%</strong></div>`
          : `<div class="mb-3">Terkumpul: <strong>${escapeHtml(amountText(g.goal_type, g.current_value))}</strong></div>`}
        <div class="d-flex gap-2">${btn('open', g.id, 'bi-box-arrow-in-right', 'success', 'Buka / tambah progres')}${btn('edit', g.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', g.id, 'bi-trash', 'danger', 'Hapus')}</div>
      </div></div></div>`).join('')}</div>`
        : `<div class="card"><div class="card-body">${emptyState({ icon: 'bi-bullseye', title: 'Belum ada target ibadah', text: 'Buat target, mis. khatam Al-Quran 604 halaman, puasa Senin-Kamis 24 hari, atau sedekah Rp 1.000.000 per bulan.' })}</div></div>`}`;
    body.querySelector('[data-action="add"]').addEventListener('click', () => openGoalForm());
    bindActions(body, rows, {
      open: (g) => { state.openGoal = g.id; show(); },
      edit: async (g) => openGoalForm(await api.goals.get(g.id)),
      delete: (g) => confirmThen('Hapus target?', 'Riwayat progres ikut terhapus.', () => api.goals.remove(g.id), 'Target dihapus.')(),
    });
  }

  function openGoalForm(g = null) {
    formModal({
      title: g ? 'Ubah Target' : 'Target Ibadah Baru', size: 'modal-lg',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="gTitle">Judul</label><input class="form-control" id="gTitle" name="title" maxlength="120" value="${escapeHtml(g?.title ?? '')}" required><div class="invalid-feedback">Judul wajib diisi.</div></div>
        <div class="mb-3"><label class="form-label" for="gDesc">Deskripsi</label><textarea class="form-control" id="gDesc" name="description" rows="2" maxlength="500">${escapeHtml(g?.description ?? '')}</textarea></div>
        <div class="row g-3 mb-3"><div class="col-sm-4"><label class="form-label" for="gType">Satuan</label><select class="form-select" id="gType" name="goal_type">${Object.entries(GOAL_TYPE).map(([k, v]) => opt(k, v[1], (g?.goal_type ?? 'count') === k)).join('')}</select></div>
          <div class="col-sm-4"><label class="form-label" for="gTarget">Target</label><input class="form-control" id="gTarget" name="target_value" type="number" min="0.01" step="any" value="${g?.target_value ?? ''}"><div class="form-text">Kosongkan bila tanpa angka target.</div></div>
          <div class="col-sm-4"><label class="form-label" for="gStatus">Status</label><select class="form-select" id="gStatus" name="status">${Object.entries(GOAL_STATUS).map(([k, v]) => opt(k, v[0], (g?.status ?? 'active') === k)).join('')}</select></div></div>
        <div class="row g-3"><div class="col-sm-6"><label class="form-label" for="gStart">Mulai</label><input class="form-control" id="gStart" name="period_start" type="date" value="${escapeHtml(g?.period_start ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="gEnd">Selesai</label><input class="form-control" id="gEnd" name="period_end" type="date" value="${escapeHtml(g?.period_end ?? '')}"></div></div>
        <p class="small text-muted mt-3 mb-0">Capaian dihitung otomatis dari riwayat progres. Mencapai target mengubah status menjadi Tercapai.</p>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const start = d.get('period_start'); const end = d.get('period_end');
        if (start && end && end < start) throw Object.assign(new Error('validasi'), { userMessage: 'Tanggal selesai tidak boleh sebelum tanggal mulai.' });
        const target = d.get('target_value');
        const payload = { title: d.get('title').trim(), description: d.get('description').trim() || null, goal_type: d.get('goal_type'),
          target_value: target === '' ? null : Number(target), status: d.get('status'), period_start: start || null, period_end: end || null };
        if (g) await api.goals.update(g.id, payload); else await api.goals.create(payload);
        showToast(g ? 'Target diperbarui.' : 'Target dibuat.');
        await show();
      },
    });
  }

  async function renderGoalDetail() {
    const [goal, history] = await Promise.all([api.goals.get(state.openGoal), api.progress.list(state.openGoal)]).catch((e) => {
      if (e?.code === 'PGRST116') return [null, []];
      throw e;
    });
    if (!goal) { state.openGoal = null; await show(); return; }
    const pct = goal.target_value ? Math.round(Math.min(goal.current_value / goal.target_value * 100, 100) * 10) / 10 : null;

    body.innerHTML = `
      <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
        <button class="btn btn-outline-secondary" type="button" data-back><i class="bi bi-arrow-left me-1"></i>Semua target</button>
        <button class="btn btn-success ms-auto" type="button" data-add-progress><i class="bi bi-plus-lg me-1"></i>Tambah Progres</button></div>
      <div class="card mb-3"><div class="card-body">
        <div class="d-flex justify-content-between align-items-start gap-2"><h2 class="h4 mb-1">${escapeHtml(goal.title)}</h2>${badge(GOAL_STATUS[goal.status])}</div>
        <div class="small text-muted mb-3">${escapeHtml(goal.period_start || goal.period_end ? `${fmtDate(goal.period_start)} – ${fmtDate(goal.period_end)}` : 'Tanpa periode')}</div>
        ${goal.target_value != null ? `${bar(pct, goal.status)}<div class="d-flex justify-content-between mt-1"><span>${escapeHtml(amountText(goal.goal_type, goal.current_value))} dari ${escapeHtml(amountText(goal.goal_type, goal.target_value))}</span><strong>${pct}%</strong></div>`
          : `<div>Terkumpul: <strong>${escapeHtml(amountText(goal.goal_type, goal.current_value))}</strong></div>`}
        ${goal.description ? `<hr><div>${lines(goal.description)}</div>` : ''}</div></div>
      <div class="card"><div class="card-body"><h2 class="section-title">Riwayat Progres</h2>
        ${history.length ? `<ul class="list-group list-group-flush">${history.map((h) => `<li class="list-group-item px-0 d-flex justify-content-between align-items-center gap-2">
          <div><strong>+ ${escapeHtml(amountText(goal.goal_type, h.amount))}</strong> <span class="text-muted">· ${escapeHtml(fmtDate(h.progress_date))}</span>${h.notes ? `<div class="small">${escapeHtml(h.notes)}</div>` : ''}</div>
          ${btn('delete', h.id, 'bi-trash', 'danger', 'Hapus')}</li>`).join('')}</ul>`
          : '<p class="text-muted mb-0">Belum ada progres. Tambahkan setiap kali ada kemajuan.</p>'}</div></div>`;

    body.querySelector('[data-back]').addEventListener('click', () => { state.openGoal = null; show(); });
    body.querySelector('[data-add-progress]').addEventListener('click', () => openProgressForm(goal));
    bindActions(body, history, {
      delete: (h) => confirmThen('Hapus progres?', 'Capaian target akan dihitung ulang.', () => api.progress.remove(h.id), 'Progres dihapus.')(),
    });
  }

  function openProgressForm(goal) {
    const unit = GOAL_TYPE[goal.goal_type][0];
    formModal({
      title: `Tambah Progres — ${goal.title}`,
      bodyHtml: `
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="pAmount">Jumlah (${escapeHtml(unit)})</label><input class="form-control" id="pAmount" name="amount" type="number" min="0.01" step="any" required><div class="invalid-feedback">Isi jumlah lebih dari 0.</div></div>
          <div class="col-sm-6"><label class="form-label" for="pDate">Tanggal</label><input class="form-control" id="pDate" name="progress_date" type="date" value="${todayISO()}" required></div></div>
        <div class="mb-1"><label class="form-label" for="pNotes">Catatan</label><input class="form-control" id="pNotes" name="notes" maxlength="200"></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const amount = Number(d.get('amount'));
        if (!(amount > 0)) throw Object.assign(new Error('validasi'), { userMessage: 'Jumlah harus lebih dari 0.' });
        await api.progress.add({ goal_id: goal.id, amount, progress_date: d.get('progress_date'), notes: d.get('notes').trim() || null });
        showToast('Progres ditambahkan.');
        await show();
      },
    });
  }

  /* ---------- start ---------- */
  body.innerHTML = loadingState();
  try { state.members = await listMembers(); } catch { /* nama anggota opsional */ }
  await show();
}
