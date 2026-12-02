// UI modul Rutinitas: aktivitas pribadi berulang tiap N hari dengan jam (leg day, upper body, cardio, rest day, dll.).
// Jadwal dihitung dari start_date + kelipatan repeat_every_days (sama dengan private.routine_occurs_on di database).
import { supabase, unwrap, createRow, updateRow, deleteRow } from '../data/common.js';
import { routineOccursOn } from '../data/today.js';
import { escapeHtml, todayISO } from '../utils.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, confirmDialog, dbErrorMessage } from '../ui.js';

const CATEGORY = {
  leg_day: { label: 'Leg Day', icon: 'bi-lightning-charge', color: 'danger' },
  upper_body: { label: 'Upper Body', icon: 'bi-person-arms-up', color: 'primary' },
  cardio: { label: 'Cardio', icon: 'bi-heart-pulse', color: 'warning' },
  rest_day: { label: 'Rest Day', icon: 'bi-pause-circle', color: 'secondary' },
  habit: { label: 'Kebiasaan', icon: 'bi-check2-circle', color: 'success' },
  other: { label: 'Lainnya', icon: 'bi-star', color: 'info' },
};

const opt = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
const clock = (t) => hhmm(t).replace(':', '.');
const bad = (msg) => Object.assign(new Error('validasi'), { userMessage: msg });
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const dayLabel = (iso) => new Date(`${iso}T00:00:00+07:00`).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' });
const repeatLabel = (n) => (n === 1 ? 'Setiap hari' : `Setiap ${n} hari`);
const catBadge = (c) => { const k = CATEGORY[c] ?? CATEGORY.other; return `<span class="badge text-bg-${k.color}"><i class="bi ${k.icon} me-1"></i>${k.label}</span>`; };
const byTime = (a, b) => hhmm(a.time_of_day).localeCompare(hhmm(b.time_of_day)) || a.title.localeCompare(b.title);

/** Tanggal kejadian berikutnya pada/setelah `from`, atau null bila sudah berakhir. */
function nextOccurrence(r, from) {
  const n = r.repeat_every_days;
  const d = from <= r.start_date ? r.start_date : addDays(r.start_date, Math.ceil(daysBetween(r.start_date, from) / n) * n);
  return r.end_date && d > r.end_date ? null : d;
}

export async function renderRoutines(root) {
  const state = { tab: 'today', routines: [], logs: [] };
  const today = () => todayISO();

  root.innerHTML = `${pageHeader('Rutinitas', 'Aktivitas pribadi yang berulang tiap beberapa hari, lengkap dengan jam. Hanya Anda yang dapat melihatnya.')}
    <ul class="nav nav-pills fin-tabs mb-3" id="rtTabs">
      <li class="nav-item"><button class="nav-link" type="button" data-tab="today"><i class="bi bi-calendar-check me-1"></i>Hari Ini</button></li>
      <li class="nav-item"><button class="nav-link" type="button" data-tab="schedule"><i class="bi bi-arrow-repeat me-1"></i>Jadwal</button></li>
    </ul>
    <div id="rtBody"></div>`;
  const body = root.querySelector('#rtBody');

  async function load() {
    body.innerHTML = loadingState();
    try {
      const since = addDays(today(), -365);
      const [routines, logs] = await Promise.all([
        supabase.from('routines').select('*').order('created_at', { ascending: true }).limit(500).then(unwrap),
        supabase.from('routine_logs').select('*').gte('log_date', since).order('log_date', { ascending: false }).limit(1000).then(unwrap),
      ]);
      state.routines = routines; state.logs = logs;
      draw();
    } catch (error) {
      body.innerHTML = `<div class="alert alert-danger">${escapeHtml(dbErrorMessage(error))}</div>`;
    }
  }

  const logOf = (routineId, date) => state.logs.find((l) => l.routine_id === routineId && l.log_date === date);

  /** Jumlah kejadian "selesai" berturut-turut sampai kejadian terakhir (hari ini yang belum dicatat tidak memutus). */
  function streak(r) {
    const t = today();
    if (t < r.start_date) return 0;
    let k = Math.floor(daysBetween(r.start_date, t) / r.repeat_every_days);
    if (r.end_date && addDays(r.start_date, k * r.repeat_every_days) > r.end_date) k = Math.floor(daysBetween(r.start_date, r.end_date) / r.repeat_every_days);
    if (addDays(r.start_date, k * r.repeat_every_days) === t && !logOf(r.id, t)) k -= 1;
    let n = 0;
    for (; k >= 0; k -= 1) {
      const l = logOf(r.id, addDays(r.start_date, k * r.repeat_every_days));
      if (l?.status === 'done') n += 1; else break;
    }
    return n;
  }

  function drawToday() {
    const t = today();
    const due = state.routines.filter((r) => routineOccursOn(r, t)).sort(byTime);
    const done = due.filter((r) => logOf(r.id, t)?.status === 'done').length;
    const active = state.routines.filter((r) => r.is_active);
    const upcoming = Array.from({ length: 7 }, (_, i) => addDays(t, i + 1))
      .map((d) => ({ date: d, items: active.filter((r) => routineOccursOn(r, d)).sort(byTime) }));

    const row = (r) => {
      const l = logOf(r.id, t); const s = streak(r);
      return `<div class="list-group-item d-flex flex-wrap align-items-center gap-3">
        <div class="text-center" style="min-width:3.5rem"><div class="fw-bold fs-5">${escapeHtml(clock(r.time_of_day))}</div>${r.duration_minutes ? `<small class="text-muted">${r.duration_minutes} mnt</small>` : ''}</div>
        <div class="flex-grow-1"><div class="fw-bold${l ? ' text-decoration-line-through text-muted' : ''}">${escapeHtml(r.title)}</div>
          <div class="small">${catBadge(r.category)} <span class="text-muted ms-1">${repeatLabel(r.repeat_every_days)}</span>${s >= 2 ? ` <span class="badge text-bg-light border ms-1"><i class="bi bi-fire text-danger"></i> ${s} berturut-turut</span>` : ''}</div></div>
        <div class="d-flex gap-2 align-items-center">${l
    ? `<span class="badge text-bg-${l.status === 'done' ? 'success' : 'secondary'}">${l.status === 'done' ? 'Selesai' : 'Dilewati'}</span><button class="btn btn-sm btn-outline-secondary" type="button" data-undo="${escapeHtml(l.id)}">Batalkan</button>`
    : `<button class="btn btn-sm btn-success" type="button" data-log="done" data-id="${escapeHtml(r.id)}"><i class="bi bi-check-lg me-1"></i>Selesai</button><button class="btn btn-sm btn-outline-secondary" type="button" data-log="skipped" data-id="${escapeHtml(r.id)}">Lewati</button>`}</div></div>`;
    };

    body.innerHTML = `<div class="row g-3 mb-3">
        <div class="col-6 col-md-4"><div class="card stat-card h-100"><div class="card-body"><div class="stat-label">Hari ini</div><div class="stat-value">${done}/${due.length}</div><div class="stat-note">${escapeHtml(dayLabel(t))}</div></div></div></div>
        <div class="col-6 col-md-4"><div class="card stat-card h-100"><div class="card-body"><div class="stat-label">Rutinitas aktif</div><div class="stat-value">${active.length}</div><div class="stat-note">dari ${state.routines.length} rutinitas</div></div></div></div>
      </div>
      <h2 class="h6 text-muted mb-2">Jadwal hari ini</h2>
      ${due.length ? `<div class="list-group mb-4">${due.map(row).join('')}</div>`
    : emptyState({ icon: 'bi-calendar-x', title: 'Tidak ada rutinitas hari ini', text: state.routines.length ? 'Nikmati harinya, atau lihat jadwal 7 hari ke depan di bawah.' : 'Buat rutinitas pertama di tab Jadwal, atau pakai template rotasi 4 hari.' })}
      <h2 class="h6 text-muted mt-4 mb-2">7 hari ke depan</h2>
      <div class="card"><ul class="list-group list-group-flush">${upcoming.map((u) => `<li class="list-group-item d-flex gap-3"><div class="text-muted" style="min-width:7rem">${escapeHtml(dayLabel(u.date))}</div>
        <div class="flex-grow-1">${u.items.length ? u.items.map((r) => `<span class="me-3 text-nowrap"><span class="text-muted">${escapeHtml(clock(r.time_of_day))}</span> ${escapeHtml(r.title)}</span>`).join('') : '<span class="text-muted">—</span>'}</div></li>`).join('')}</ul></div>`;
  }

  function drawSchedule() {
    const t = today();
    const rows = state.routines;
    body.innerHTML = `<div class="d-flex flex-wrap gap-2 justify-content-end mb-3">
        <button class="btn btn-outline-secondary" type="button" data-action="template"><i class="bi bi-magic me-1"></i>Template rotasi 4 hari</button>
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Rutinitas Baru</button></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Rutinitas</th><th>Pengulangan</th><th>Jam</th><th>Berikutnya</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((r) => { const nx = r.is_active ? nextOccurrence(r, t) : null; return `<tr><td><div class="fw-bold">${escapeHtml(r.title)}</div>${catBadge(r.category)}${r.notes ? `<div class="small text-muted mt-1">${escapeHtml(r.notes)}</div>` : ''}</td>
          <td class="text-nowrap">${repeatLabel(r.repeat_every_days)}<div class="small text-muted">mulai ${escapeHtml(dayLabel(r.start_date))}${r.end_date ? `, sampai ${escapeHtml(dayLabel(r.end_date))}` : ''}</div></td>
          <td class="text-nowrap">${escapeHtml(clock(r.time_of_day))}${r.duration_minutes ? `<div class="small text-muted">${r.duration_minutes} mnt</div>` : ''}</td>
          <td class="text-nowrap">${nx ? (nx === t ? '<span class="badge text-bg-primary">Hari ini</span>' : escapeHtml(dayLabel(nx))) : '<span class="text-muted">—</span>'}</td>
          <td><span class="badge text-bg-${r.is_active ? 'success' : 'secondary'}">${r.is_active ? 'Aktif' : 'Jeda'}</span></td>
          <td class="text-end text-nowrap"><button class="btn btn-sm btn-outline-secondary" type="button" data-toggle="${escapeHtml(r.id)}" title="${r.is_active ? 'Jeda' : 'Aktifkan'}"><i class="bi ${r.is_active ? 'bi-pause' : 'bi-play'}"></i></button>
            <button class="btn btn-sm btn-outline-secondary" type="button" data-edit="${escapeHtml(r.id)}" aria-label="Ubah"><i class="bi bi-pencil"></i></button>
            <button class="btn btn-sm btn-outline-danger" type="button" data-del="${escapeHtml(r.id)}" aria-label="Hapus"><i class="bi bi-trash"></i></button></td></tr>`; }).join('')}</tbody></table></div>`
    : emptyState({ icon: 'bi-arrow-repeat', title: 'Belum ada rutinitas', text: 'Buat rutinitas berulang (tiap 1, 3, 4 hari, dst.) atau mulai dari template rotasi 4 hari: Leg, Upper Body, Cardio, Rest.' })}</div></div>`;
  }

  function draw() {
    root.querySelectorAll('#rtTabs [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
    if (state.tab === 'today') drawToday(); else drawSchedule();
  }

  function formHtml(r = {}) {
    const lbl = 'form-label fw-medium';
    return `<div class="row g-3">
      <div class="col-md-8"><label class="${lbl}" for="rtTitle">Nama</label><input class="form-control" id="rtTitle" name="title" required maxlength="120" placeholder="mis. Leg Day" value="${escapeHtml(r.title ?? '')}"></div>
      <div class="col-md-4"><label class="${lbl}" for="rtCat">Jenis</label><select class="form-select" id="rtCat" name="category">${Object.entries(CATEGORY).map(([k, v]) => opt(k, v.label, (r.category ?? 'other') === k)).join('')}</select></div>
      <div class="col-6 col-md-4"><label class="${lbl}" for="rtEvery">Ulangi tiap (hari)</label><input type="number" min="1" max="365" class="form-control" id="rtEvery" name="repeat_every_days" required value="${r.repeat_every_days ?? 1}"><div class="form-text">1 = setiap hari, 3 = tiap 3 hari.</div></div>
      <div class="col-6 col-md-4"><label class="${lbl}" for="rtTime">Jam</label><input type="time" class="form-control" id="rtTime" name="time_of_day" required value="${escapeHtml(hhmm(r.time_of_day) || '06:00')}"></div>
      <div class="col-6 col-md-4"><label class="${lbl}" for="rtDur">Durasi (mnt)</label><input type="number" min="1" max="1440" class="form-control" id="rtDur" name="duration_minutes" value="${r.duration_minutes ?? ''}"></div>
      <div class="col-6"><label class="${lbl}" for="rtStart">Mulai tanggal</label><input type="date" class="form-control" id="rtStart" name="start_date" required value="${escapeHtml(r.start_date ?? today())}"><div class="form-text">Hari pertama jadwal; hitungan berulang dimulai dari sini.</div></div>
      <div class="col-6"><label class="${lbl}" for="rtEnd">Sampai tanggal <span class="text-muted fw-normal small">(opsional)</span></label><input type="date" class="form-control" id="rtEnd" name="end_date" value="${escapeHtml(r.end_date ?? '')}"></div>
      <div class="col-12"><label class="${lbl}" for="rtNotes">Catatan</label><textarea class="form-control" id="rtNotes" name="notes" rows="2" maxlength="500">${escapeHtml(r.notes ?? '')}</textarea></div>
      ${r.id ? `<div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" id="rtActive" name="is_active"${r.is_active ? ' checked' : ''}><label class="form-check-label" for="rtActive">Aktif</label></div></div>` : ''}
    </div>`;
  }

  function payload(f) {
    const v = (n) => f.elements[n].value.trim();
    const start = v('start_date'); const end = v('end_date') || null;
    const every = Number.parseInt(v('repeat_every_days'), 10);
    if (!(every >= 1 && every <= 365)) throw bad('Pengulangan harus antara 1 dan 365 hari.');
    if (end && end < start) throw bad('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
    const dur = v('duration_minutes');
    if (dur && !(Number(dur) >= 1 && Number(dur) <= 1440)) throw bad('Durasi harus antara 1 dan 1440 menit.');
    return { title: v('title'), category: v('category'), repeat_every_days: every, time_of_day: v('time_of_day'), duration_minutes: dur ? Number(dur) : null, start_date: start, end_date: end, notes: v('notes') || null };
  }

  function openForm(r = null) {
    formModal({
      title: r ? 'Ubah rutinitas' : 'Rutinitas baru', size: 'modal-lg', bodyHtml: formHtml(r ?? {}),
      onSubmit: async (f) => {
        const data = payload(f);
        if (r) { data.is_active = f.elements.is_active.checked; await updateRow('routines', r.id, data); } else await createRow('routines', data);
        showToast(r ? 'Rutinitas diperbarui.' : 'Rutinitas dibuat.');
        await load();
      },
    });
  }

  function openTemplate() {
    formModal({
      title: 'Template rotasi', bodyHtml: `<p class="small text-muted">Membuat rotasi berurutan, masing-masing berulang sesuai panjang siklus: Leg Day, Upper Body, Cardio, lalu Rest Day. Setelah dibuat, tiap rutinitas bisa diubah sendiri.</p>
        <div class="row g-3">
          <div class="col-6"><label class="form-label fw-medium" for="tpStart">Hari pertama (Leg Day)</label><input type="date" class="form-control" id="tpStart" name="start_date" required value="${escapeHtml(today())}"></div>
          <div class="col-6"><label class="form-label fw-medium" for="tpTime">Jam</label><input type="time" class="form-control" id="tpTime" name="time_of_day" required value="06:00"></div>
          <div class="col-6"><label class="form-label fw-medium" for="tpDur">Durasi (mnt)</label><input type="number" min="1" max="1440" class="form-control" id="tpDur" name="duration_minutes" value="60"></div>
          <div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" id="tpRest" name="rest" checked><label class="form-check-label" for="tpRest">Sertakan Rest Day (siklus 4 hari; tanpa itu siklus 3 hari)</label></div></div>
        </div>`,
      submitLabel: 'Buat rotasi',
      onSubmit: async (f) => {
        const start = f.elements.start_date.value; const time = f.elements.time_of_day.value;
        const dur = f.elements.duration_minutes.value ? Number(f.elements.duration_minutes.value) : null;
        if (dur !== null && !(dur >= 1 && dur <= 1440)) throw bad('Durasi harus antara 1 dan 1440 menit.');
        const plan = [['Leg Day', 'leg_day'], ['Upper Body Day', 'upper_body'], ['Cardio Day', 'cardio']];
        if (f.elements.rest.checked) plan.push(['Rest Day', 'rest_day']);
        const rows = plan.map(([title, category], i) => ({ title, category, start_date: addDays(start, i), repeat_every_days: plan.length, time_of_day: time, duration_minutes: category === 'rest_day' ? null : dur }));
        unwrap(await supabase.from('routines').insert(rows));
        showToast(`${rows.length} rutinitas dibuat.`);
        state.tab = 'today';
        await load();
      },
    });
  }

  const guard = async (fn, okMsg) => { try { await fn(); if (okMsg) showToast(okMsg); await load(); } catch (error) { showToast(dbErrorMessage(error), 'danger'); } };

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab],[data-log],[data-undo],[data-action],[data-toggle],[data-edit],[data-del]'); if (!t) return;
    const find = (id) => state.routines.find((r) => r.id === id);
    if (t.dataset.tab) { state.tab = t.dataset.tab; draw(); }
    else if (t.dataset.log) guard(() => createRow('routine_logs', { routine_id: t.dataset.id, log_date: today(), status: t.dataset.log }), t.dataset.log === 'done' ? 'Dicatat selesai. Mantap!' : 'Dilewati.');
    else if (t.dataset.undo) guard(() => deleteRow('routine_logs', t.dataset.undo), 'Catatan dibatalkan.');
    else if (t.dataset.action === 'add') openForm();
    else if (t.dataset.action === 'template') openTemplate();
    else if (t.dataset.toggle) { const r = find(t.dataset.toggle); if (r) guard(() => updateRow('routines', r.id, { is_active: !r.is_active }), r.is_active ? 'Rutinitas dijeda.' : 'Rutinitas diaktifkan.'); }
    else if (t.dataset.edit) { const r = find(t.dataset.edit); if (r) openForm(r); }
    else if (t.dataset.del) {
      const r = find(t.dataset.del); if (!r) return;
      confirmDialog({ title: 'Hapus rutinitas?', text: `“${r.title}” beserta seluruh riwayat catatannya akan dihapus permanen. Gunakan Jeda bila hanya ingin berhenti sementara.` })
        .then((ok) => { if (ok) guard(() => deleteRow('routines', r.id), 'Rutinitas dihapus.'); });
    }
  });

  await load();
}
