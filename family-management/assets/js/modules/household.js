// UI modul Household: Tugas, Inventaris, Perawatan, Belanja.
import * as api from '../data/household.js';
import { listMembers } from '../data/financial.js';
import { escapeHtml, formatRupiah, formatDateID, todayISO } from '../utils.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, infoModal, confirmDialog, dbErrorMessage } from '../ui.js';

const TASK_STATUS = { todo: ['Belum dikerjakan', 'secondary'], in_progress: ['Dikerjakan', 'primary'], done: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const PRIORITY = { high: ['Tinggi', 'danger'], medium: ['Sedang', 'info'], low: ['Rendah', 'secondary'] };
const RECURRENCE = { none: 'Tidak berulang', daily: 'Harian', weekly: 'Mingguan', monthly: 'Bulanan', yearly: 'Tahunan' };
const CONDITION = { new: ['Baru', 'success'], good: ['Baik', 'primary'], fair: ['Cukup', 'info'], poor: ['Kurang', 'warning'], broken: ['Rusak', 'danger'] };
const MAINT_STATUS = { scheduled: ['Terjadwal', 'secondary'], in_progress: ['Berjalan', 'primary'], completed: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const LIST_STATUS = { active: ['Aktif', 'primary'], completed: ['Selesai', 'success'], archived: ['Arsip', 'secondary'] };
const OPEN_TASK = ['todo', 'in_progress'];
const OPEN_MAINT = ['scheduled', 'in_progress'];

const TASK_CATEGORIES = ['Kebersihan', 'Memasak', 'Cucian', 'Perawatan', 'Administrasi', 'Taman', 'Lainnya'];
const ASSET_CATEGORIES = ['Elektronik', 'Perabot', 'Dapur', 'Kendaraan', 'Dokumen', 'Perhiasan', 'Lainnya'];
const MAINT_TYPES = ['Servis rutin', 'Perbaikan', 'Penggantian', 'Pembersihan', 'Inspeksi'];

const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
const opt = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
const badge = (pair) => `<span class="badge text-bg-${pair[1]}">${escapeHtml(pair[0])}</span>`;
const numOrNull = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const fmtDate = (d) => (d ? formatDateID(d, { weekday: undefined, month: 'short' }) : '—');
const datalist = (id, values) => `<datalist id="${id}">${values.map((v) => `<option value="${escapeHtml(v)}">`).join('')}</datalist>`;

const TABS = [
  { key: 'tasks', label: 'Tugas', icon: 'bi-list-check' },
  { key: 'assets', label: 'Inventaris', icon: 'bi-box-seam' },
  { key: 'maintenance', label: 'Perawatan', icon: 'bi-tools' },
  { key: 'grocery', label: 'Belanja', icon: 'bi-basket' },
];

export async function renderHousehold(root, ctx) {
  const state = { tab: 'tasks', members: [], taskGroup: 'open', taskAssignee: '', maintGroup: 'open' };

  root.innerHTML = `${pageHeader('Household', 'Tugas rumah, inventaris, perawatan, dan daftar belanja.')}
    <ul class="nav nav-pills fin-tabs mb-3" id="hhTabs">${TABS.map((t) => `<li class="nav-item"><button class="nav-link" type="button" data-tab="${t.key}"><i class="bi ${t.icon} me-1"></i>${t.label}</button></li>`).join('')}</ul>
    <div id="hhBody"></div>`;
  const body = root.querySelector('#hhBody');
  const tabs = root.querySelector('#hhTabs');

  const memberName = (id) => (id ? state.members.find((m) => m.user_id === id)?.full_name ?? '—' : '—');
  const memberOptions = (selected, blank = 'Bersama / belum ditentukan') =>
    opt('', blank, !selected) + state.members.map((m) => opt(m.user_id, m.full_name ?? 'Tanpa nama', m.user_id === selected)).join('');
  const errorState = (error) => emptyState({
    icon: 'bi-exclamation-octagon', title: 'Data tidak dapat dimuat', text: dbErrorMessage(error),
    actionHtml: '<button class="btn btn-navy" type="button" data-action="retry"><i class="bi bi-arrow-clockwise me-1"></i>Coba lagi</button>',
  });
  const groupButtons = (groups, current, attr) => `<div class="btn-group" role="group">${Object.entries(groups).map(([k, label]) =>
    `<button type="button" class="btn btn-sm ${current === k ? 'btn-navy' : 'btn-outline-secondary'}" ${attr}="${k}">${label}</button>`).join('')}</div>`;
  const rowActions = (id, { done = null, extra = '' } = {}) => `<td class="text-end text-nowrap">${extra}
    ${done ? `<button class="btn btn-sm btn-outline-success" type="button" data-action="${done}" data-id="${escapeHtml(id)}" title="Selesai" aria-label="Selesai"><i class="bi bi-check2-circle"></i></button>` : ''}
    <button class="btn btn-sm btn-outline-secondary" type="button" data-action="edit" data-id="${escapeHtml(id)}" aria-label="Ubah"><i class="bi bi-pencil"></i></button>
    <button class="btn btn-sm btn-outline-danger" type="button" data-action="delete" data-id="${escapeHtml(id)}" aria-label="Hapus"><i class="bi bi-trash"></i></button></td>`;

  /** Pasang handler aksi baris: handlers = { edit(row), delete(row) -> confirm opts, ... } */
  function bindRows(container, rows, handlers) {
    container.querySelectorAll('tbody [data-action]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const row = rows.find((r) => r.id === btn.dataset.id);
        if (row && handlers[btn.dataset.action]) await handlers[btn.dataset.action](row);
      }));
  }
  const guard = async (fn, okMsg) => {
    try { await fn(); if (okMsg) showToast(okMsg); await show(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); }
  };
  const askDelete = (title, text, fn, okMsg) => async () => {
    if (await confirmDialog({ title, text })) await guard(fn, okMsg);
  };

  async function show() {
    tabs.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
    body.innerHTML = loadingState();
    try {
      await { tasks: renderTasks, assets: renderAssets, maintenance: renderMaintenance, grocery: renderGrocery }[state.tab]();
    } catch (error) {
      body.innerHTML = errorState(error);
    }
  }
  body.addEventListener('click', (e) => { if (e.target.closest('[data-action="retry"]')) show(); });
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b && b.dataset.tab !== state.tab) { state.tab = b.dataset.tab; show(); }
  });

  /* ================= Tugas ================= */
  async function renderTasks() {
    const all = await api.tasks.list('due_date', true);
    const today = todayISO();
    const isOpen = (t) => OPEN_TASK.includes(t.status);
    const overdue = all.filter((t) => isOpen(t) && t.due_date && t.due_date < today).length;
    const rows = all
      .filter((t) => (state.taskGroup === 'open' ? isOpen(t) : state.taskGroup === 'done' ? !isOpen(t) : true) && (!state.taskAssignee || t.assigned_to === state.taskAssignee))
      .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));

    body.innerHTML = `
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-center justify-content-between">
        <div class="d-flex flex-wrap gap-2 align-items-center">
          ${groupButtons({ open: 'Aktif', done: 'Selesai/Batal', all: 'Semua' }, state.taskGroup, 'data-group')}
          <select class="form-select form-select-sm w-auto" id="taskAssignee" aria-label="Penanggung jawab">${opt('', 'Semua orang', !state.taskAssignee)}${state.members.map((m) => opt(m.user_id, m.full_name ?? '—', state.taskAssignee === m.user_id)).join('')}</select>
          ${overdue ? `<span class="badge text-bg-danger">${overdue} terlambat</span>` : ''}
        </div>
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Tugas Baru</button></div></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Tugas</th><th>Penanggung jawab</th><th>Tenggat</th><th>Prioritas</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((t) => `<tr><td><div class="fw-bold">${escapeHtml(t.title)}</div><small class="text-muted">${escapeHtml(t.category ?? '')}${t.recurrence !== 'none' ? ` <i class="bi bi-arrow-repeat" title="${escapeHtml(RECURRENCE[t.recurrence])}"></i> ${escapeHtml(RECURRENCE[t.recurrence])}` : ''}</small></td>
          <td>${escapeHtml(memberName(t.assigned_to))}</td>
          <td class="text-nowrap ${isOpen(t) && t.due_date && t.due_date < today ? 'text-danger fw-bold' : ''}">${escapeHtml(fmtDate(t.due_date))}${t.due_date && t.due_time ? `<div class="small fw-normal text-muted">${escapeHtml(hhmm(t.due_time))}</div>` : ''}</td>
          <td>${badge(PRIORITY[t.priority])}</td><td>${badge(TASK_STATUS[t.status])}</td>
          ${rowActions(t.id, { done: isOpen(t) ? 'complete' : null })}</tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-list-check', title: 'Tidak ada tugas', text: all.length ? 'Tidak ada tugas untuk filter ini.' : 'Catat tugas rumah, termasuk yang berulang (mingguan, bulanan, dll.).' })}</div></div>${datalist('dlTaskCat', TASK_CATEGORIES)}`;

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { state.taskGroup = b.dataset.group; show(); }));
    body.querySelector('#taskAssignee').addEventListener('change', (e) => { state.taskAssignee = e.target.value; show(); });
    body.querySelector('[data-action="add"]').addEventListener('click', () => openTaskForm());
    bindRows(body, rows, {
      edit: (t) => openTaskForm(t),
      complete: (t) => guard(() => api.completeTask(t.id), t.recurrence !== 'none' ? 'Selesai. Tugas berikutnya sudah dijadwalkan.' : 'Tugas selesai.'),
      delete: (t) => askDelete('Hapus tugas?', 'Tindakan ini tidak dapat dibatalkan.', () => api.tasks.remove(t.id), 'Tugas dihapus.')(),
    });
  }

  function openTaskForm(task = null) {
    formModal({
      title: task ? 'Ubah Tugas' : 'Tugas Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="tTitle">Nama tugas</label>
          <input class="form-control" id="tTitle" name="title" maxlength="120" value="${escapeHtml(task?.title ?? '')}" required><div class="invalid-feedback">Nama tugas wajib diisi.</div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="tCat">Kategori</label><input class="form-control" id="tCat" name="category" list="dlTaskCat" maxlength="40" value="${escapeHtml(task?.category ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="tAssign">Penanggung jawab</label><select class="form-select" id="tAssign" name="assigned_to">${memberOptions(task?.assigned_to)}</select></div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="tPri">Prioritas</label><select class="form-select" id="tPri" name="priority">${Object.entries(PRIORITY).map(([k, v]) => opt(k, v[0], (task?.priority ?? 'medium') === k)).join('')}</select></div>
          <div class="col-sm-6"><label class="form-label" for="tRec">Pengulangan</label><select class="form-select" id="tRec" name="recurrence">${Object.entries(RECURRENCE).map(([k, v]) => opt(k, v, (task?.recurrence ?? 'none') === k)).join('')}</select></div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-4"><label class="form-label" for="tStart">Mulai</label><input class="form-control" id="tStart" name="start_date" type="date" value="${escapeHtml(task?.start_date ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="tDue">Tenggat</label><input class="form-control" id="tDue" name="due_date" type="date" value="${escapeHtml(task?.due_date ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="tTime">Jam <span class="text-muted small">(opsional)</span></label><input class="form-control" id="tTime" name="due_time" type="time" value="${escapeHtml(hhmm(task?.due_time))}"></div></div>
        ${task ? `<div class="mb-3"><label class="form-label" for="tStatus">Status</label><select class="form-select" id="tStatus" name="status">${Object.entries(TASK_STATUS).map(([k, v]) => opt(k, v[0], task.status === k)).join('')}</select></div>` : ''}
        <div class="mb-1"><label class="form-label" for="tNotes">Catatan</label><textarea class="form-control" id="tNotes" name="notes" rows="2" maxlength="500">${escapeHtml(task?.notes ?? '')}</textarea></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const start = d.get('start_date') || null;
        const due = d.get('due_date') || null;
        const dueTime = d.get('due_time') || null;
        if (dueTime && !due) throw Object.assign(new Error('time'), { userMessage: 'Isi tanggal tenggat bila memakai jam.' });
        if (start && due && due < start) throw Object.assign(new Error('range'), { userMessage: 'Tenggat tidak boleh lebih awal dari tanggal mulai.' });
        const payload = {
          title: d.get('title').trim(), category: d.get('category').trim() || null, assigned_to: d.get('assigned_to') || null,
          priority: d.get('priority'), recurrence: d.get('recurrence'), start_date: start, due_date: due, due_time: dueTime, notes: d.get('notes').trim() || null,
        };
        if (task) { payload.status = d.get('status'); await api.tasks.update(task.id, payload); } else await api.tasks.create(payload);
        showToast(task ? 'Tugas diperbarui.' : 'Tugas ditambahkan.');
        await show();
      },
    });
  }

  /* ================= Inventaris ================= */
  async function renderAssets() {
    const rows = await api.assets.list('name', true);
    const sum = (key) => rows.reduce((s, a) => s + Number(a[key] ?? 0), 0);
    const stat = (icon, label, value) => `<div class="col-12 col-md-4"><div class="card stat-card h-100"><div class="card-body"><div class="stat-icon"><i class="bi ${icon}"></i></div>
      <div class="stat-label">${label}</div><div class="stat-value">${escapeHtml(value)}</div></div></div></div>`;

    body.innerHTML = `
      <div class="row g-3 mb-3">${stat('bi-box-seam', 'Jumlah Barang', String(rows.length))}${stat('bi-cash', 'Total Nilai Beli', formatRupiah(sum('purchase_price')))}${stat('bi-graph-down', 'Total Nilai Saat Ini (perkiraan manual)', formatRupiah(sum('current_value')))}</div>
      <div class="d-flex justify-content-end mb-3"><button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Tambah Barang</button></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Barang</th><th>Kategori</th><th>Lokasi</th><th>Kondisi</th><th class="text-end">Harga beli</th><th class="text-end">Nilai kini</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((a) => `<tr><td><div class="fw-bold">${escapeHtml(a.name)}</div><small class="text-muted">${escapeHtml([a.brand, a.model].filter(Boolean).join(' '))}${a.purchase_request_id ? ' · dari permintaan pembelian' : ''}</small></td>
          <td>${escapeHtml(a.category ?? '—')}</td><td>${escapeHtml(a.location ?? '—')}</td><td>${badge(CONDITION[a.condition])}</td>
          <td class="text-end">${escapeHtml(formatRupiah(a.purchase_price))}</td><td class="text-end">${escapeHtml(formatRupiah(a.current_value))}</td>${rowActions(a.id)}</tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-box-seam', title: 'Inventaris kosong', text: 'Catat barang milik keluarga. Barang dari permintaan pembelian yang sudah dibeli bisa ditautkan langsung.' })}</div></div>${datalist('dlAssetCat', ASSET_CATEGORIES)}`;

    body.querySelector('[data-action="add"]').addEventListener('click', () => openAssetForm());
    bindRows(body, rows, {
      edit: (a) => openAssetForm(a),
      delete: async (a) => { if (await confirmDialog({ title: 'Hapus barang?', text: 'Jadwal perawatan terkait tetap ada tanpa tautan barang.' })) await guard(() => api.assets.remove(a.id), 'Barang dihapus.'); },
    });
  }

  async function openAssetForm(asset = null) {
    let candidates = [];
    if (!asset) { try { candidates = await api.listPurchasedWithoutAsset(); } catch { /* opsional */ } }
    const { form } = formModal({
      title: asset ? 'Ubah Barang' : 'Tambah Barang',
      bodyHtml: `
        ${candidates.length ? `<div class="mb-3"><label class="form-label" for="aReq">Tautkan ke permintaan pembelian (opsional)</label>
          <select class="form-select" id="aReq" name="purchase_request_id">${opt('', '— Tidak ditautkan —', true)}${candidates.map((r) => opt(r.id, r.title)).join('')}</select>
          <div class="form-text">Memilih akan mengisi nama, harga beli, dan tanggal beli jika masih kosong.</div></div>` : ''}
        <div class="mb-3"><label class="form-label" for="aName">Nama barang</label>
          <input class="form-control" id="aName" name="name" maxlength="120" value="${escapeHtml(asset?.name ?? '')}" required><div class="invalid-feedback">Nama barang wajib diisi.</div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="aCat">Kategori</label><input class="form-control" id="aCat" name="category" list="dlAssetCat" maxlength="40" value="${escapeHtml(asset?.category ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="aLoc">Lokasi</label><input class="form-control" id="aLoc" name="location" maxlength="60" placeholder="mis. Dapur" value="${escapeHtml(asset?.location ?? '')}"></div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-4"><label class="form-label" for="aBrand">Merek</label><input class="form-control" id="aBrand" name="brand" maxlength="60" value="${escapeHtml(asset?.brand ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="aModel">Model</label><input class="form-control" id="aModel" name="model" maxlength="60" value="${escapeHtml(asset?.model ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="aSerial">No. seri</label><input class="form-control" id="aSerial" name="serial_number" maxlength="60" value="${escapeHtml(asset?.serial_number ?? '')}"></div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-4"><label class="form-label" for="aDate">Tanggal beli</label><input class="form-control" id="aDate" name="purchase_date" type="date" value="${escapeHtml(asset?.purchase_date ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="aPrice">Harga beli (Rp)</label><input class="form-control" id="aPrice" name="purchase_price" type="number" min="0" step="0.01" value="${escapeHtml(asset?.purchase_price ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="aValue">Nilai kini (Rp)</label><input class="form-control" id="aValue" name="current_value" type="number" min="0" step="0.01" value="${escapeHtml(asset?.current_value ?? '')}"></div></div>
        <div class="mb-3"><label class="form-label" for="aCond">Kondisi</label><select class="form-select" id="aCond" name="condition">${Object.entries(CONDITION).map(([k, v]) => opt(k, v[0], (asset?.condition ?? 'good') === k)).join('')}</select></div>
        <div class="mb-1"><label class="form-label" for="aNotes">Catatan</label><input class="form-control" id="aNotes" name="notes" maxlength="300" value="${escapeHtml(asset?.notes ?? '')}"></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = {
          name: d.get('name').trim(), category: d.get('category').trim() || null, location: d.get('location').trim() || null,
          brand: d.get('brand').trim() || null, model: d.get('model').trim() || null, serial_number: d.get('serial_number').trim() || null,
          purchase_date: d.get('purchase_date') || null, purchase_price: numOrNull(d.get('purchase_price')), current_value: numOrNull(d.get('current_value')),
          condition: d.get('condition'), notes: d.get('notes').trim() || null,
        };
        if (asset) await api.assets.update(asset.id, payload);
        else await api.assets.create({ ...payload, purchase_request_id: d.get('purchase_request_id') || null });
        showToast(asset ? 'Barang diperbarui.' : 'Barang ditambahkan.');
        await show();
      },
    });
    form.querySelector('#aReq')?.addEventListener('change', (e) => {
      const req = candidates.find((r) => r.id === e.target.value);
      if (!req) return;
      const set = (id, value) => { const el = form.querySelector(id); if (el && !el.value && value != null) el.value = value; };
      set('#aName', req.title);
      set('#aPrice', req.actual_price);
      set('#aDate', req.purchased_at ? String(req.purchased_at).slice(0, 10) : null);
    });
  }

  /* ================= Perawatan ================= */
  async function renderMaintenance() {
    const [all, assetList] = await Promise.all([api.maintenance.list('scheduled_date', true), api.assets.list('name', true)]);
    const assetName = (id) => (id ? assetList.find((a) => a.id === id)?.name ?? '—' : '—');
    const today = todayISO();
    const isOpen = (m) => OPEN_MAINT.includes(m.status);
    const rows = all.filter((m) => (state.maintGroup === 'open' ? isOpen(m) : state.maintGroup === 'done' ? !isOpen(m) : true));
    const overdue = all.filter((m) => isOpen(m) && m.scheduled_date < today).length;

    body.innerHTML = `
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-center justify-content-between">
        <div class="d-flex gap-2 align-items-center">${groupButtons({ open: 'Mendatang', done: 'Selesai/Batal', all: 'Semua' }, state.maintGroup, 'data-group')}
          ${overdue ? `<span class="badge text-bg-danger">${overdue} terlambat</span>` : ''}</div>
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Jadwal Baru</button></div></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Perawatan</th><th>Tanggal</th><th>Penanggung jawab</th><th class="text-end">Biaya</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((m) => `<tr><td><div class="fw-bold">${escapeHtml(m.title)}</div><small class="text-muted">${escapeHtml([m.maintenance_type, m.asset_id ? assetName(m.asset_id) : ''].filter(Boolean).join(' · '))}</small></td>
          <td class="text-nowrap ${isOpen(m) && m.scheduled_date < today ? 'text-danger fw-bold' : ''}">${escapeHtml(fmtDate(m.status === 'completed' && m.completed_date ? m.completed_date : m.scheduled_date))}${m.scheduled_time && m.status !== 'completed' ? `<div class="small fw-normal text-muted">${escapeHtml(hhmm(m.scheduled_time))}</div>` : ''}</td>
          <td>${escapeHtml(memberName(m.assigned_to))}</td>
          <td class="text-end text-nowrap">${escapeHtml(formatRupiah(m.status === 'completed' && m.actual_cost != null ? m.actual_cost : m.estimated_cost))}</td>
          <td>${badge(MAINT_STATUS[m.status])}</td>${rowActions(m.id, { done: isOpen(m) ? 'complete' : null })}</tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-tools', title: 'Belum ada jadwal perawatan', text: 'Jadwalkan servis, penggantian filter, atau perawatan rutin lainnya.' })}</div></div>${datalist('dlMaintType', MAINT_TYPES)}`;

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { state.maintGroup = b.dataset.group; show(); }));
    body.querySelector('[data-action="add"]').addEventListener('click', () => openMaintForm(null, assetList));
    bindRows(body, rows, {
      edit: (m) => openMaintForm(m, assetList),
      complete: (m) => openMaintCompleteForm(m),
      delete: async (m) => { if (await confirmDialog({ title: 'Hapus jadwal?', text: 'Tindakan ini tidak dapat dibatalkan.' })) await guard(() => api.maintenance.remove(m.id), 'Jadwal dihapus.'); },
    });
  }

  function openMaintForm(m, assetList) {
    formModal({
      title: m ? 'Ubah Jadwal Perawatan' : 'Jadwal Perawatan Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="mTitle">Judul</label><input class="form-control" id="mTitle" name="title" maxlength="120" value="${escapeHtml(m?.title ?? '')}" required><div class="invalid-feedback">Judul wajib diisi.</div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="mType">Jenis</label><input class="form-control" id="mType" name="maintenance_type" list="dlMaintType" maxlength="40" value="${escapeHtml(m?.maintenance_type ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="mAsset">Barang terkait</label><select class="form-select" id="mAsset" name="asset_id">${opt('', '— Tidak ada —', !m?.asset_id)}${assetList.map((a) => opt(a.id, a.name, a.id === m?.asset_id)).join('')}</select></div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-4"><label class="form-label" for="mDate">Tanggal</label><input class="form-control" id="mDate" name="scheduled_date" type="date" value="${escapeHtml(m?.scheduled_date ?? '')}" required></div>
          <div class="col-sm-3"><label class="form-label" for="mTime">Jam</label><input class="form-control" id="mTime" name="scheduled_time" type="time" value="${escapeHtml(hhmm(m?.scheduled_time))}"></div>
          <div class="col-sm-5"><label class="form-label" for="mCost">Estimasi biaya (Rp)</label><input class="form-control" id="mCost" name="estimated_cost" type="number" min="0" step="0.01" value="${escapeHtml(m?.estimated_cost ?? '')}"></div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="mAssign">Penanggung jawab</label><select class="form-select" id="mAssign" name="assigned_to">${memberOptions(m?.assigned_to)}</select></div>
          ${m ? `<div class="col-sm-6"><label class="form-label" for="mStatus">Status</label><select class="form-select" id="mStatus" name="status">${Object.entries(MAINT_STATUS).map(([k, v]) => opt(k, v[0], m.status === k)).join('')}</select></div>` : ''}</div>
        <div class="mb-1"><label class="form-label" for="mNotes">Catatan</label><input class="form-control" id="mNotes" name="notes" maxlength="300" value="${escapeHtml(m?.notes ?? '')}"></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = {
          title: d.get('title').trim(), maintenance_type: d.get('maintenance_type').trim() || null, asset_id: d.get('asset_id') || null,
          scheduled_date: d.get('scheduled_date'), scheduled_time: d.get('scheduled_time') || null, estimated_cost: numOrNull(d.get('estimated_cost')), assigned_to: d.get('assigned_to') || null,
          notes: d.get('notes').trim() || null,
        };
        if (m) { payload.status = d.get('status'); await api.maintenance.update(m.id, payload); } else await api.maintenance.create(payload);
        showToast(m ? 'Jadwal diperbarui.' : 'Jadwal ditambahkan.');
        await show();
      },
    });
  }

  function openMaintCompleteForm(m) {
    formModal({
      title: `Selesaikan — ${m.title}`,
      bodyHtml: `<div class="row g-3">
        <div class="col-sm-6"><label class="form-label" for="cDate">Tanggal selesai</label><input class="form-control" id="cDate" name="completed_date" type="date" value="${todayISO()}" required></div>
        <div class="col-sm-6"><label class="form-label" for="cCost">Biaya aktual (Rp)</label><input class="form-control" id="cCost" name="actual_cost" type="number" min="0" step="0.01" value="${escapeHtml(m.estimated_cost ?? '')}"></div></div>
        <p class="small text-muted mt-3 mb-0">Biaya ini hanya dicatat pada jadwal. Catat pengeluarannya di Financial bila diperlukan.</p>`,
      submitLabel: 'Selesaikan',
      onSubmit: async (f) => {
        const d = new FormData(f);
        await api.maintenance.update(m.id, { status: 'completed', completed_date: d.get('completed_date'), actual_cost: numOrNull(d.get('actual_cost')) });
        showToast('Perawatan selesai.');
        await show();
      },
    });
  }

  /* ================= Belanja ================= */
  async function renderGrocery() {
    const lists = await api.listGrocerySummaries();
    body.innerHTML = `
      <div class="d-flex justify-content-end mb-3"><button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Daftar Baru</button></div>
      ${lists.length ? `<div class="row g-3">${lists.map((l) => {
        const pct = l.item_count ? (l.purchased_count / l.item_count) * 100 : 0;
        return `<div class="col-md-6 col-xl-4"><div class="card h-100"><div class="card-body">
          <div class="d-flex justify-content-between align-items-start"><h2 class="h6 mb-1">${escapeHtml(l.name)}</h2>${badge(LIST_STATUS[l.status])}</div>
          <div class="small text-muted mb-2">${l.purchased_count}/${l.item_count} item · estimasi ${escapeHtml(formatRupiah(l.estimated_total))}</div>
          <div class="progress mb-3" style="height:8px"><div class="progress-bar bg-gold" style="width:${pct.toFixed(0)}%"></div></div>
          <div class="d-flex gap-2 flex-wrap">
            <button class="btn btn-sm btn-navy" type="button" data-open="${escapeHtml(l.grocery_list_id)}">Buka</button>
            ${l.status === 'active' ? `<button class="btn btn-sm btn-outline-success" type="button" data-status="completed" data-list="${escapeHtml(l.grocery_list_id)}">Selesai</button>`
              : `<button class="btn btn-sm btn-outline-secondary" type="button" data-status="active" data-list="${escapeHtml(l.grocery_list_id)}">Aktifkan</button>`}
            <button class="btn btn-sm btn-outline-danger ms-auto" type="button" data-del-list="${escapeHtml(l.grocery_list_id)}" aria-label="Hapus daftar"><i class="bi bi-trash"></i></button></div>
        </div></div></div>`;
      }).join('')}</div>` : `<div class="card"><div class="card-body">${emptyState({ icon: 'bi-basket', title: 'Belum ada daftar belanja', text: 'Buat daftar belanja bersama dan centang saat sudah dibeli.' })}</div></div>`}`;

    body.querySelector('[data-action="add"]').addEventListener('click', () => {
      formModal({
        title: 'Daftar Belanja Baru',
        bodyHtml: '<div class="mb-1"><label class="form-label" for="gName">Nama daftar</label><input class="form-control" id="gName" name="name" maxlength="80" placeholder="mis. Belanja mingguan" required><div class="invalid-feedback">Nama wajib diisi.</div></div>',
        onSubmit: async (f) => { await api.groceryLists.create({ name: new FormData(f).get('name').trim() }); showToast('Daftar dibuat.'); await show(); },
      });
    });
    body.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openGroceryList(lists.find((l) => l.grocery_list_id === b.dataset.open))));
    body.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => guard(() => api.groceryLists.update(b.dataset.list, { status: b.dataset.status }), 'Status daftar diperbarui.')));
    body.querySelectorAll('[data-del-list]').forEach((b) => b.addEventListener('click', async () => {
      if (await confirmDialog({ title: 'Hapus daftar?', text: 'Semua item di dalamnya ikut terhapus.' })) await guard(() => api.groceryLists.remove(b.dataset.delList), 'Daftar dihapus.');
    }));
  }

  async function openGroceryList(list) {
    const modal = infoModal({ title: list.name, bodyHtml: loadingState() });
    let changed = false;
    modal.el.addEventListener('closed', () => { if (changed) show(); });

    async function draw() {
      try {
        const items = await api.listGroceryItems(list.grocery_list_id);
        modal.setBody(`
          ${items.length ? `<ul class="list-group mb-3">${items.map((i) => `<li class="list-group-item d-flex align-items-center gap-2">
            <button class="btn btn-sm ${i.is_purchased ? 'btn-success' : 'btn-outline-secondary'}" type="button" data-toggle="${escapeHtml(i.id)}" data-value="${i.is_purchased}" aria-label="${i.is_purchased ? 'Tandai belum dibeli' : 'Tandai sudah dibeli'}"><i class="bi ${i.is_purchased ? 'bi-check-lg' : 'bi-square'}"></i></button>
            <span class="flex-grow-1 ${i.is_purchased ? 'text-decoration-line-through text-muted' : ''}">${escapeHtml(i.name)} <small class="text-muted">${escapeHtml(String(i.quantity))} ${escapeHtml(i.unit ?? '')}</small></span>
            <small class="text-muted">${escapeHtml(formatRupiah(i.estimated_price))}</small>
            <button class="btn btn-sm btn-outline-danger" type="button" data-del="${escapeHtml(i.id)}" aria-label="Hapus item"><i class="bi bi-trash"></i></button></li>`).join('')}</ul>`
            : '<p class="text-muted">Belum ada item.</p>'}
          <form class="row g-2" id="gItemForm" novalidate>
            <div class="col-12 col-md-4"><input class="form-control form-control-sm" name="name" placeholder="Nama item" maxlength="100" required aria-label="Nama item"></div>
            <div class="col-4 col-md-2"><input class="form-control form-control-sm" name="quantity" type="number" min="0.01" step="0.01" value="1" required aria-label="Jumlah"></div>
            <div class="col-4 col-md-2"><input class="form-control form-control-sm" name="unit" placeholder="Satuan" maxlength="20" aria-label="Satuan"></div>
            <div class="col-4 col-md-2"><input class="form-control form-control-sm" name="estimated_price" data-money type="number" min="0" step="0.01" placeholder="Harga" aria-label="Estimasi harga"></div>
            <div class="col-12 col-md-2"><button class="btn btn-sm btn-navy w-100" type="submit">Tambah</button></div></form>`);
        bind();
      } catch (error) {
        modal.setBody(errorState(error));
      }
    }
    const act = async (fn) => { try { await fn(); changed = true; await draw(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); } };
    function bind() {
      modal.body.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () =>
        act(() => api.groceryItems.update(b.dataset.toggle, { is_purchased: b.dataset.value !== 'true' }))));
      modal.body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => act(() => api.groceryItems.remove(b.dataset.del))));
      const form = modal.body.querySelector('#gItemForm');
      let busy = false;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        form.classList.add('was-validated');
        if (!form.checkValidity()) return;
        busy = true;
        const d = new FormData(form);
        await act(() => api.groceryItems.create({
          grocery_list_id: list.grocery_list_id, name: d.get('name').trim(), quantity: Number(d.get('quantity') || 1),
          unit: d.get('unit').trim() || null, estimated_price: numOrNull(d.get('estimated_price')),
        }));
      });
    }
    await draw();
  }

  /* ---------- start ---------- */
  body.innerHTML = loadingState();
  try { state.members = await listMembers(); } catch { /* nama anggota opsional */ }
  await show();
}
