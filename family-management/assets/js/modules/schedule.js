// UI modul Time & Schedule: Agenda, Target Keluarga, Milestone.
import * as api from '../data/schedule.js';
import { listMembers } from '../data/financial.js';
import { escapeHtml, formatRupiah, formatDateID, formatDateTimeID, toJakartaISO, toLocalInput, todayISO } from '../utils.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, infoModal, confirmDialog, dbErrorMessage } from '../ui.js';

const EVENT_STATUS = { planned: ['Direncanakan', 'secondary'], confirmed: ['Terkonfirmasi', 'primary'], completed: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const ATTENDANCE = { invited: 'Diundang', attending: 'Hadir', maybe: 'Mungkin', declined: 'Tidak hadir' };
const GOAL_STATUS = { not_started: ['Belum mulai', 'secondary'], in_progress: ['Berjalan', 'primary'], on_hold: ['Ditunda', 'warning'], completed: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const PRIORITY = { high: ['Tinggi', 'danger'], medium: ['Sedang', 'info'], low: ['Rendah', 'secondary'] };
const TARGET_TYPE = { amount: 'Nominal (Rp)', count: 'Jumlah', percentage: 'Persentase (%)' };
const MS_STATUS = { planned: ['Direncanakan', 'secondary'], in_progress: ['Berjalan', 'primary'], achieved: ['Tercapai', 'success'], postponed: ['Ditunda', 'warning'], cancelled: ['Dibatalkan', 'dark'] };
const MS_ACTIVE = ['planned', 'in_progress', 'postponed'];
const EVENT_CATEGORIES = ['Keluarga', 'Pernikahan/Undangan', 'Ibadah', 'Kesehatan', 'Liburan', 'Pekerjaan', 'Lainnya'];
const GOAL_CATEGORIES = ['Keuangan', 'Rumah', 'Pendidikan', 'Ibadah', 'Kesehatan', 'Liburan', 'Keluarga'];

const opt = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
const badge = (pair) => `<span class="badge text-bg-${pair[1]}">${escapeHtml(pair[0])}</span>`;
const numOrNull = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const fmtDate = (d) => (d ? formatDateID(d, { weekday: undefined, month: 'short' }) : '—');
const datalist = (id, values) => `<datalist id="${id}">${values.map((v) => `<option value="${escapeHtml(v)}">`).join('')}</datalist>`;
const fmtGoalValue = (type, v) => (type === 'amount' ? formatRupiah(v) : type === 'percentage' ? `${Number(v)}%` : String(Number(v)));

const TABS = [
  { key: 'events', label: 'Agenda', icon: 'bi-calendar-event' },
  { key: 'goals', label: 'Target Keluarga', icon: 'bi-bullseye' },
  { key: 'milestones', label: 'Milestone', icon: 'bi-flag' },
];

export async function renderSchedule(root, ctx) {
  const state = { tab: 'events', members: [], eventGroup: 'upcoming', goalGroup: 'active', msGroup: 'active' };

  root.innerHTML = `${pageHeader('Time & Schedule', 'Agenda keluarga, target bersama, dan milestone masa depan.')}
    <ul class="nav nav-pills fin-tabs mb-3" id="scTabs">${TABS.map((t) => `<li class="nav-item"><button class="nav-link" type="button" data-tab="${t.key}"><i class="bi ${t.icon} me-1"></i>${t.label}</button></li>`).join('')}</ul>
    <div id="scBody"></div>`;
  const body = root.querySelector('#scBody');
  const tabs = root.querySelector('#scTabs');

  const memberName = (id) => state.members.find((m) => m.user_id === id)?.full_name ?? 'Anggota';
  const errorState = (error) => emptyState({
    icon: 'bi-exclamation-octagon', title: 'Data tidak dapat dimuat', text: dbErrorMessage(error),
    actionHtml: '<button class="btn btn-navy" type="button" data-action="retry"><i class="bi bi-arrow-clockwise me-1"></i>Coba lagi</button>',
  });
  const groupButtons = (groups, current) => `<div class="btn-group" role="group">${Object.entries(groups).map(([k, label]) =>
    `<button type="button" class="btn btn-sm ${current === k ? 'btn-navy' : 'btn-outline-secondary'}" data-group="${k}">${label}</button>`).join('')}</div>`;
  const btn = (action, id, icon, cls, label) => `<button class="btn btn-sm btn-outline-${cls}" type="button" data-action="${action}" data-id="${escapeHtml(id)}" title="${label}" aria-label="${label}"><i class="bi ${icon}"></i></button>`;
  const guard = async (fn, okMsg) => { try { await fn(); if (okMsg) showToast(okMsg); await show(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); } };
  const bindActions = (container, rows, handlers) =>
    container.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', async () => {
      const row = rows.find((r) => r.id === b.dataset.id);
      if (row && handlers[b.dataset.action]) await handlers[b.dataset.action](row);
    }));
  const confirmThen = (title, text, fn, okMsg) => async () => { if (await confirmDialog({ title, text })) await guard(fn, okMsg); };

  async function show() {
    tabs.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
    body.innerHTML = loadingState();
    try { await { events: renderEvents, goals: renderGoals, milestones: renderMilestones }[state.tab](); } catch (error) { body.innerHTML = errorState(error); }
  }
  body.addEventListener('click', (e) => { if (e.target.closest('[data-action="retry"]')) show(); });
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b && b.dataset.tab !== state.tab) { state.tab = b.dataset.tab; show(); }
  });

  /* ================= Agenda ================= */
  async function renderEvents() {
    const all = await api.events.list('start_at', true);
    const now = Date.now();
    const isUpcoming = (e) => ['planned', 'confirmed'].includes(e.status) && new Date(e.end_at ?? e.start_at).getTime() >= now;
    let rows = all.filter((e) => (state.eventGroup === 'upcoming' ? isUpcoming(e) : state.eventGroup === 'past' ? !isUpcoming(e) : true));
    if (state.eventGroup === 'past') rows = [...rows].reverse();

    body.innerHTML = `
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-center justify-content-between">
        ${groupButtons({ upcoming: 'Mendatang', past: 'Lalu', all: 'Semua' }, state.eventGroup)}
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Agenda Baru</button></div></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Waktu</th><th>Agenda</th><th>Lokasi</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((e) => `<tr><td class="text-nowrap">${escapeHtml(formatDateTimeID(e.start_at, e.is_all_day))}${e.end_at ? `<br><small class="text-muted">s/d ${escapeHtml(formatDateTimeID(e.end_at, e.is_all_day))}</small>` : ''}</td>
          <td><div class="fw-bold">${escapeHtml(e.title)}</div><small class="text-muted">${escapeHtml(e.event_category ?? '')}</small></td>
          <td>${escapeHtml(e.location ?? '—')}</td><td>${badge(EVENT_STATUS[e.status])}</td>
          <td class="text-end text-nowrap">${btn('people', e.id, 'bi-people', 'secondary', 'Peserta')}
            ${['planned', 'confirmed'].includes(e.status) ? btn('complete', e.id, 'bi-check2-circle', 'success', 'Tandai selesai') : ''}
            ${btn('edit', e.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', e.id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-calendar-event', title: 'Tidak ada agenda', text: all.length ? 'Tidak ada agenda untuk filter ini.' : 'Catat acara keluarga, undangan, jadwal ibadah, atau liburan.' })}</div></div>${datalist('dlEventCat', EVENT_CATEGORIES)}`;

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { state.eventGroup = b.dataset.group; show(); }));
    body.querySelector('[data-action="add"]').addEventListener('click', () => openEventForm());
    bindActions(body.querySelector('tbody') ?? body, rows, {
      edit: (e) => openEventForm(e),
      people: (e) => openParticipants(e),
      complete: (e) => guard(() => api.events.update(e.id, { status: 'completed' }), 'Agenda ditandai selesai.'),
      delete: (e) => confirmThen('Hapus agenda?', 'Daftar peserta ikut terhapus.', () => api.events.remove(e.id), 'Agenda dihapus.')(),
    });
  }

  function openEventForm(ev = null) {
    const allDay = ev?.is_all_day ?? false;
    const sLocal = toLocalInput(ev?.start_at);
    const eLocal = toLocalInput(ev?.end_at);
    const { form } = formModal({
      title: ev ? 'Ubah Agenda' : 'Agenda Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="eTitle">Judul</label><input class="form-control" id="eTitle" name="title" maxlength="120" value="${escapeHtml(ev?.title ?? '')}" required><div class="invalid-feedback">Judul wajib diisi.</div></div>
        <div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" role="switch" id="eAllDay" name="is_all_day" ${allDay ? 'checked' : ''}><label class="form-check-label" for="eAllDay">Seharian</label></div>
        <div class="row g-3 mb-3" data-mode="timed"><div class="col-sm-6"><label class="form-label" for="eStart">Mulai</label><input class="form-control" id="eStart" name="start_dt" type="datetime-local" value="${escapeHtml(allDay ? '' : sLocal)}"></div>
          <div class="col-sm-6"><label class="form-label" for="eEnd">Selesai (opsional)</label><input class="form-control" id="eEnd" name="end_dt" type="datetime-local" value="${escapeHtml(allDay ? '' : eLocal)}"></div></div>
        <div class="row g-3 mb-3" data-mode="allday"><div class="col-sm-6"><label class="form-label" for="eStartD">Tanggal mulai</label><input class="form-control" id="eStartD" name="start_d" type="date" value="${escapeHtml(allDay ? sLocal.slice(0, 10) : '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="eEndD">Tanggal selesai (opsional)</label><input class="form-control" id="eEndD" name="end_d" type="date" value="${escapeHtml(allDay ? eLocal.slice(0, 10) : '')}"></div></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="eCat">Kategori</label><input class="form-control" id="eCat" name="event_category" list="dlEventCat" maxlength="40" value="${escapeHtml(ev?.event_category ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="eLoc">Lokasi</label><input class="form-control" id="eLoc" name="location" maxlength="120" value="${escapeHtml(ev?.location ?? '')}"></div></div>
        ${ev ? `<div class="mb-3"><label class="form-label" for="eStatus">Status</label><select class="form-select" id="eStatus" name="status">${Object.entries(EVENT_STATUS).map(([k, v]) => opt(k, v[0], ev.status === k)).join('')}</select></div>` : ''}
        <div class="mb-1"><label class="form-label" for="eDesc">Keterangan</label><textarea class="form-control" id="eDesc" name="description" rows="2" maxlength="500">${escapeHtml(ev?.description ?? '')}</textarea></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const isAllDay = f.querySelector('#eAllDay').checked;
        let startAt; let endAt;
        if (isAllDay) {
          const sd = d.get('start_d'); const ed = d.get('end_d');
          if (!sd) throw Object.assign(new Error('x'), { userMessage: 'Tanggal mulai wajib diisi.' });
          startAt = toJakartaISO(`${sd}T00:00`); endAt = ed ? toJakartaISO(`${ed}T23:59`) : null;
          if (ed && ed < sd) throw Object.assign(new Error('x'), { userMessage: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' });
        } else {
          const sdt = d.get('start_dt'); const edt = d.get('end_dt');
          if (!sdt) throw Object.assign(new Error('x'), { userMessage: 'Waktu mulai wajib diisi.' });
          startAt = toJakartaISO(sdt); endAt = edt ? toJakartaISO(edt) : null;
          if (edt && edt < sdt) throw Object.assign(new Error('x'), { userMessage: 'Waktu selesai tidak boleh lebih awal dari waktu mulai.' });
        }
        const payload = {
          title: d.get('title').trim(), is_all_day: isAllDay, start_at: startAt, end_at: endAt,
          event_category: d.get('event_category').trim() || null, location: d.get('location').trim() || null, description: d.get('description').trim() || null,
        };
        if (ev) { payload.status = d.get('status'); await api.events.update(ev.id, payload); } else await api.events.create(payload);
        showToast(ev ? 'Agenda diperbarui.' : 'Agenda ditambahkan.');
        await show();
      },
    });
    const sync = () => {
      const on = form.querySelector('#eAllDay').checked;
      form.querySelector('[data-mode="timed"]').classList.toggle('d-none', on);
      form.querySelector('[data-mode="allday"]').classList.toggle('d-none', !on);
    };
    form.querySelector('#eAllDay').addEventListener('change', sync);
    sync();
  }

  async function openParticipants(ev) {
    const modal = infoModal({ title: `Peserta — ${ev.title}`, bodyHtml: loadingState(), size: '' });
    async function draw() {
      try {
        const list = await api.listParticipants(ev.id);
        const taken = new Set(list.map((p) => p.profile_user_id).filter(Boolean));
        const free = state.members.filter((m) => !taken.has(m.user_id));
        modal.setBody(`
          ${list.length ? `<ul class="list-group mb-3">${list.map((p) => `<li class="list-group-item d-flex align-items-center gap-2">
            <span class="flex-grow-1">${escapeHtml(p.profile_user_id ? memberName(p.profile_user_id) : p.participant_name)}${p.profile_user_id ? '' : ' <small class="text-muted">(tamu)</small>'}</span>
            <select class="form-select form-select-sm w-auto" data-att="${escapeHtml(p.id)}" aria-label="Kehadiran">${Object.entries(ATTENDANCE).map(([k, v]) => opt(k, v, p.attendance_status === k)).join('')}</select>
            <button class="btn btn-sm btn-outline-danger" type="button" data-del="${escapeHtml(p.id)}" aria-label="Hapus peserta"><i class="bi bi-trash"></i></button></li>`).join('')}</ul>` : '<p class="text-muted">Belum ada peserta.</p>'}
          <form class="row g-2" id="pForm" novalidate>
            ${free.length ? `<div class="col-12"><select class="form-select form-select-sm" name="member" aria-label="Anggota keluarga">${opt('', '— Anggota keluarga —', true)}${free.map((m) => opt(m.user_id, m.full_name ?? 'Tanpa nama')).join('')}</select></div>` : ''}
            <div class="col-8"><input class="form-control form-control-sm" name="name" maxlength="80" placeholder="atau nama tamu/keluarga besar" aria-label="Nama tamu"></div>
            <div class="col-4"><button class="btn btn-sm btn-navy w-100" type="submit">Tambah</button></div></form>`);
        const act = async (fn) => { try { await fn(); await draw(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); } };
        modal.body.querySelectorAll('[data-att]').forEach((s) => s.addEventListener('change', () => act(() => api.participants.update(s.dataset.att, { attendance_status: s.value }))));
        modal.body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => act(() => api.participants.remove(b.dataset.del))));
        const form = modal.body.querySelector('#pForm');
        let busy = false;
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (busy) return;
          const member = form.elements.member?.value || null;
          const name = form.elements.name.value.trim();
          if (!member && !name) { showToast('Pilih anggota atau isi nama tamu.', 'warning'); return; }
          busy = true;
          await act(() => api.participants.create({ event_id: ev.id, profile_user_id: member, participant_name: member ? null : name }));
        });
      } catch (error) { modal.setBody(errorState(error)); }
    }
    await draw();
  }

  /* ================= Target Keluarga ================= */
  async function renderGoals() {
    const [all, progress] = await Promise.all([api.goals.list('created_at', false), api.listGoalProgress()]);
    const pctOf = (id) => progress.find((p) => p.goal_id === id)?.progress_pct;
    const isActive = (g) => !['completed', 'cancelled'].includes(g.status);
    const rows = all.filter((g) => (state.goalGroup === 'active' ? isActive(g) : state.goalGroup === 'done' ? !isActive(g) : true));
    const today = todayISO();

    body.innerHTML = `
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-center justify-content-between">
        ${groupButtons({ active: 'Aktif', done: 'Selesai/Batal', all: 'Semua' }, state.goalGroup)}
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Target Baru</button></div></div>
      ${rows.length ? `<div class="row g-3">${rows.map((g) => {
        const pct = pctOf(g.id);
        return `<div class="col-md-6 col-xl-4"><div class="card h-100"><div class="card-body">
          <div class="d-flex justify-content-between align-items-start gap-2"><h2 class="h6 mb-1">${escapeHtml(g.title)}</h2>${badge(GOAL_STATUS[g.status])}</div>
          <div class="small text-muted mb-2">${escapeHtml(g.category ?? 'Tanpa kategori')} · ${badge(PRIORITY[g.priority])}${g.target_date ? ` · target ${escapeHtml(fmtDate(g.target_date))}` : ''}${isActive(g) && g.target_date && g.target_date < today ? ' <span class="text-danger fw-bold">lewat tenggat</span>' : ''}</div>
          ${g.target_value != null ? `<div class="d-flex justify-content-between small"><span>${escapeHtml(fmtGoalValue(g.target_type, g.current_value))}</span><span>${escapeHtml(fmtGoalValue(g.target_type, g.target_value))}</span></div>
            <div class="progress mb-1" style="height:8px"><div class="progress-bar bg-gold" style="width:${Number(pct ?? 0)}%"></div></div><div class="small text-end text-muted mb-3">${pct ?? 0}%</div>` : '<p class="small text-muted">Tanpa nilai target terukur.</p>'}
          ${g.description ? `<p class="small mb-3">${escapeHtml(g.description)}</p>` : ''}
          <div class="d-flex gap-2">${g.target_value != null && isActive(g) ? btn('progress', g.id, 'bi-graph-up-arrow', 'success', 'Perbarui progres') : ''}${btn('edit', g.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', g.id, 'bi-trash', 'danger', 'Hapus')}</div>
        </div></div></div>`;
      }).join('')}</div>` : `<div class="card"><div class="card-body">${emptyState({ icon: 'bi-bullseye', title: 'Belum ada target', text: all.length ? 'Tidak ada target untuk filter ini.' : 'Tetapkan target bersama, mis. dana liburan, DP rumah, atau kebiasaan ibadah keluarga.' })}</div></div>`}
      ${datalist('dlGoalCat', GOAL_CATEGORIES)}`;

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { state.goalGroup = b.dataset.group; show(); }));
    body.querySelector('[data-action="add"]').addEventListener('click', () => openGoalForm());
    bindActions(body, rows, {
      edit: (g) => openGoalForm(g),
      progress: (g) => openProgressForm(g),
      delete: (g) => confirmThen('Hapus target?', 'Milestone yang tertaut tetap ada tanpa tautan target.', () => api.goals.remove(g.id), 'Target dihapus.')(),
    });
  }

  function openGoalForm(goal = null) {
    formModal({
      title: goal ? 'Ubah Target' : 'Target Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="gTitle">Judul</label><input class="form-control" id="gTitle" name="title" maxlength="120" value="${escapeHtml(goal?.title ?? '')}" required><div class="invalid-feedback">Judul wajib diisi.</div></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="gCat">Kategori</label><input class="form-control" id="gCat" name="category" list="dlGoalCat" maxlength="40" value="${escapeHtml(goal?.category ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="gPri">Prioritas</label><select class="form-select" id="gPri" name="priority">${Object.entries(PRIORITY).map(([k, v]) => opt(k, v[0], (goal?.priority ?? 'medium') === k)).join('')}</select></div></div>
        <div class="row g-3 mb-3"><div class="col-sm-4"><label class="form-label" for="gType">Jenis target</label><select class="form-select" id="gType" name="target_type">${Object.entries(TARGET_TYPE).map(([k, v]) => opt(k, v, (goal?.target_type ?? 'count') === k)).join('')}</select></div>
          <div class="col-sm-4"><label class="form-label" for="gTarget">Nilai target</label><input class="form-control" id="gTarget" name="target_value" type="number" min="0.01" step="0.01" value="${escapeHtml(goal?.target_value ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="gCur">Capaian saat ini</label><input class="form-control" id="gCur" name="current_value" type="number" min="0" step="0.01" value="${escapeHtml(goal?.current_value ?? 0)}"></div></div>
        <div class="row g-3 mb-3"><div class="col-sm-4"><label class="form-label" for="gStart">Mulai</label><input class="form-control" id="gStart" name="start_date" type="date" value="${escapeHtml(goal?.start_date ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="gDate">Tenggat</label><input class="form-control" id="gDate" name="target_date" type="date" value="${escapeHtml(goal?.target_date ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="gStatus">Status</label><select class="form-select" id="gStatus" name="status">${Object.entries(GOAL_STATUS).map(([k, v]) => opt(k, v[0], (goal?.status ?? 'not_started') === k)).join('')}</select></div></div>
        <div class="mb-1"><label class="form-label" for="gDesc">Keterangan</label><textarea class="form-control" id="gDesc" name="description" rows="2" maxlength="500">${escapeHtml(goal?.description ?? '')}</textarea></div>
        <p class="small text-muted mt-2 mb-0">Capaian dicatat manual. Untuk target tabungan, perbarui sesuai saldo sebenarnya.</p>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const start = d.get('start_date') || null; const due = d.get('target_date') || null;
        if (start && due && due < start) throw Object.assign(new Error('x'), { userMessage: 'Tenggat tidak boleh lebih awal dari tanggal mulai.' });
        const payload = {
          title: d.get('title').trim(), category: d.get('category').trim() || null, priority: d.get('priority'), target_type: d.get('target_type'),
          target_value: numOrNull(d.get('target_value')), current_value: Number(d.get('current_value') || 0), start_date: start, target_date: due,
          status: d.get('status'), description: d.get('description').trim() || null,
        };
        if (goal) await api.goals.update(goal.id, payload); else await api.goals.create(payload);
        showToast(goal ? 'Target diperbarui.' : 'Target ditambahkan.');
        await show();
      },
    });
  }

  function openProgressForm(goal) {
    formModal({
      title: `Perbarui Progres — ${goal.title}`,
      bodyHtml: `<label class="form-label" for="pCur">Capaian saat ini (${escapeHtml(TARGET_TYPE[goal.target_type])})</label>
        <input class="form-control" id="pCur" name="current_value" type="number" min="0" step="0.01" value="${escapeHtml(goal.current_value)}" required>
        <div class="form-text">Target: ${escapeHtml(fmtGoalValue(goal.target_type, goal.target_value))}. Jika mencapai target, status otomatis menjadi Selesai.</div>`,
      onSubmit: async (f) => {
        const value = Number(new FormData(f).get('current_value'));
        const patch = { current_value: value };
        if (value >= Number(goal.target_value)) patch.status = 'completed';
        else if (value > 0 && goal.status === 'not_started') patch.status = 'in_progress';
        await api.goals.update(goal.id, patch);
        showToast(patch.status === 'completed' ? 'Target tercapai! 🎉' : 'Progres diperbarui.');
        await show();
      },
    });
  }

  /* ================= Milestone ================= */
  async function renderMilestones() {
    const [all, goalList] = await Promise.all([api.milestones.list('target_date', true), api.goals.list('title', true)]);
    const goalTitle = (id) => goalList.find((g) => g.id === id)?.title;
    const isActive = (m) => MS_ACTIVE.includes(m.status);
    const rows = all
      .filter((m) => (state.msGroup === 'active' ? isActive(m) : state.msGroup === 'done' ? !isActive(m) : true))
      .sort((a, b) => (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999'));
    const today = todayISO();

    body.innerHTML = `
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-center justify-content-between">
        ${groupButtons({ active: 'Aktif', done: 'Tercapai/Batal', all: 'Semua' }, state.msGroup)}
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Milestone Baru</button></div></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Target tanggal</th><th>Milestone</th><th>Target terkait</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((m) => `<tr><td class="text-nowrap ${isActive(m) && m.target_date && m.target_date < today ? 'text-danger fw-bold' : ''}">${escapeHtml(fmtDate(m.target_date))}</td>
          <td><div class="fw-bold">${escapeHtml(m.title)}</div><small class="text-muted">${escapeHtml(m.category ?? '')}</small></td>
          <td>${escapeHtml(goalTitle(m.family_goal_id) ?? '—')}</td><td>${badge(MS_STATUS[m.status])}</td>
          <td class="text-end text-nowrap">${isActive(m) ? btn('achieve', m.id, 'bi-check2-circle', 'success', 'Tandai tercapai') : ''}${btn('edit', m.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', m.id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-flag', title: 'Belum ada milestone', text: all.length ? 'Tidak ada milestone untuk filter ini.' : 'Catat tonggak penting ke depan: pernikahan adik, DP rumah, anak pertama, dll.' })}</div></div>`;

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { state.msGroup = b.dataset.group; show(); }));
    body.querySelector('[data-action="add"]').addEventListener('click', () => openMilestoneForm(null, goalList));
    bindActions(body.querySelector('tbody') ?? body, rows, {
      edit: (m) => openMilestoneForm(m, goalList),
      achieve: (m) => guard(() => api.milestones.update(m.id, { status: 'achieved' }), 'Milestone tercapai.'),
      delete: (m) => confirmThen('Hapus milestone?', 'Tindakan ini tidak dapat dibatalkan.', () => api.milestones.remove(m.id), 'Milestone dihapus.')(),
    });
  }

  function openMilestoneForm(m, goalList) {
    formModal({
      title: m ? 'Ubah Milestone' : 'Milestone Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="mTitle">Judul</label><input class="form-control" id="mTitle" name="title" maxlength="120" value="${escapeHtml(m?.title ?? '')}" required><div class="invalid-feedback">Judul wajib diisi.</div></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="mCat">Kategori</label><input class="form-control" id="mCat" name="category" list="dlGoalCat" maxlength="40" value="${escapeHtml(m?.category ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="mDate">Target tanggal</label><input class="form-control" id="mDate" name="target_date" type="date" value="${escapeHtml(m?.target_date ?? '')}"></div></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="mGoal">Target terkait</label><select class="form-select" id="mGoal" name="family_goal_id">${opt('', '— Tidak ada —', !m?.family_goal_id)}${goalList.map((g) => opt(g.id, g.title, g.id === m?.family_goal_id)).join('')}</select></div>
          <div class="col-sm-6"><label class="form-label" for="mStatus">Status</label><select class="form-select" id="mStatus" name="status">${Object.entries(MS_STATUS).map(([k, v]) => opt(k, v[0], (m?.status ?? 'planned') === k)).join('')}</select></div></div>
        <div class="mb-3"><label class="form-label" for="mDesc">Keterangan</label><textarea class="form-control" id="mDesc" name="description" rows="2" maxlength="500">${escapeHtml(m?.description ?? '')}</textarea></div>
        <div class="mb-1"><label class="form-label" for="mNotes">Catatan</label><input class="form-control" id="mNotes" name="notes" maxlength="300" value="${escapeHtml(m?.notes ?? '')}"></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = {
          title: d.get('title').trim(), category: d.get('category').trim() || null, target_date: d.get('target_date') || null,
          family_goal_id: d.get('family_goal_id') || null, status: d.get('status'), description: d.get('description').trim() || null, notes: d.get('notes').trim() || null,
        };
        if (m) await api.milestones.update(m.id, payload); else await api.milestones.create(payload);
        showToast(m ? 'Milestone diperbarui.' : 'Milestone ditambahkan.');
        await show();
      },
    });
  }

  /* ---------- start ---------- */
  body.innerHTML = loadingState();
  try { state.members = await listMembers(); } catch { /* nama anggota opsional */ }
  await show();
}
