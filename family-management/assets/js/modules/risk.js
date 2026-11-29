// UI modul Risk Management: Register risiko (+ mitigasi, tinjauan), Kontak darurat, Rencana darurat.
import * as api from '../data/risk.js';
import { listMembers } from '../data/financial.js';
import { escapeHtml, formatDateID, formatDateTimeID, todayISO } from '../utils.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, confirmDialog, dbErrorMessage } from '../ui.js';

const LEVEL = { critical: ['Kritis', 'danger'], high: ['Tinggi', 'warning'], medium: ['Sedang', 'info'], low: ['Rendah', 'success'] };
const levelOf = (score) => (score >= 15 ? 'critical' : score >= 10 ? 'high' : score >= 5 ? 'medium' : 'low'); // sama dengan generated column
const LIKELIHOOD = { 1: '1 — Sangat jarang', 2: '2 — Jarang', 3: '3 — Mungkin', 4: '4 — Sering', 5: '5 — Hampir pasti' };
const IMPACT = { 1: '1 — Sangat ringan', 2: '2 — Ringan', 3: '3 — Sedang', 4: '4 — Berat', 5: '5 — Sangat berat' };
const RISK_STATUS = { identified: ['Teridentifikasi', 'secondary'], mitigating: ['Dimitigasi', 'primary'], monitoring: ['Dipantau', 'info'], accepted: ['Diterima', 'warning'], closed: ['Ditutup', 'dark'] };
const MIT_STATUS = { planned: ['Direncanakan', 'secondary'], in_progress: ['Berjalan', 'primary'], done: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const CONTACT_TYPE = { medical: 'Medis', police: 'Polisi', fire: 'Pemadam', utility: 'Utilitas (listrik/air/gas)', insurance: 'Asuransi', family: 'Keluarga', other: 'Lainnya' };
const PLAN_STATUS = { draft: ['Draf', 'secondary'], active: ['Aktif', 'success'], archived: ['Arsip', 'dark'] };
const PRIORITY = { high: ['Tinggi', 'danger'], medium: ['Sedang', 'info'], low: ['Rendah', 'secondary'] };
const CATEGORIES = ['Keuangan', 'Kesehatan', 'Rumah Tangga', 'Karier', 'Hukum & Dokumen', 'Keamanan', 'Lainnya'];
const PLAN_TYPES = ['Kebakaran', 'Banjir/Gempa', 'Medis', 'Kehilangan dokumen', 'Kehilangan penghasilan', 'Lainnya'];
const ACTIVE_RISK = (r) => r.status !== 'closed';

const opt = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
const badge = (pair) => `<span class="badge text-bg-${pair[1]}">${escapeHtml(pair[0])}</span>`;
const fmtDate = (d) => (d ? formatDateID(d, { weekday: undefined, month: 'short' }) : '—');
const lines = (text) => escapeHtml(text ?? '').replace(/\n/g, '<br>');
const datalist = (id, values) => `<datalist id="${id}">${values.map((v) => `<option value="${escapeHtml(v)}">`).join('')}</datalist>`;
const scoreBadge = (score, level) => `<span class="badge text-bg-${LEVEL[level][1]}">${score} · ${LEVEL[level][0]}</span>`;
const bad = (msg) => Object.assign(new Error('validasi'), { userMessage: msg });

const TABS = [
  { key: 'risks', label: 'Register Risiko', icon: 'bi-shield-exclamation' },
  { key: 'contacts', label: 'Kontak Darurat', icon: 'bi-telephone' },
  { key: 'plans', label: 'Rencana Darurat', icon: 'bi-journal-medical' },
];

export async function renderRisk(root, ctx) {
  const state = { tab: 'risks', members: [], openRisk: null, riskGroup: 'active' };

  root.innerHTML = `${pageHeader('Risk Management', 'Risiko keluarga, mitigasi, serta kontak dan rencana tanggap darurat.')}
    <ul class="nav nav-pills fin-tabs mb-3" id="rkTabs">${TABS.map((t) => `<li class="nav-item"><button class="nav-link" type="button" data-tab="${t.key}"><i class="bi ${t.icon} me-1"></i>${t.label}</button></li>`).join('')}</ul>
    <div id="rkBody"></div>`;
  const body = root.querySelector('#rkBody');
  const tabs = root.querySelector('#rkTabs');

  const memberName = (id) => (id ? state.members.find((m) => m.user_id === id)?.full_name ?? 'Anggota' : '—');
  const memberOptions = (selected) => opt('', '— Belum ditentukan —', !selected) + state.members.map((m) => opt(m.user_id, m.full_name ?? 'Tanpa nama', m.user_id === selected)).join('');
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
    try {
      if (state.tab === 'risks' && state.openRisk) await renderRiskDetail();
      else await { risks: renderRisks, contacts: renderContacts, plans: renderPlans }[state.tab]();
    } catch (error) { body.innerHTML = errorState(error); }
  }
  body.addEventListener('click', (e) => { if (e.target.closest('[data-action="retry"]')) show(); });
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b && (b.dataset.tab !== state.tab || state.openRisk)) { state.tab = b.dataset.tab; state.openRisk = null; show(); }
  });

  /* ================= Register risiko ================= */
  async function renderRisks() {
    const all = await api.listRiskOverview();
    const active = all.filter(ACTIVE_RISK);
    const today = todayISO();
    const needsReview = active.filter((r) => r.review_date && r.review_date <= today).length;
    const highCount = active.filter((r) => ['high', 'critical'].includes(r.risk_level)).length;
    const openMit = active.reduce((s, r) => s + Number(r.mitigation_open_count), 0);
    const rows = all.filter((r) => (state.riskGroup === 'active' ? ACTIVE_RISK(r) : state.riskGroup === 'closed' ? !ACTIVE_RISK(r) : true));

    const cell = (l, i) => {
      const n = active.filter((r) => r.likelihood === l && r.impact === i).length;
      return `<td class="heat-${levelOf(l * i)}" title="Kemungkinan ${l} × Dampak ${i} = ${l * i}">${n || ''}</td>`;
    };
    const heat = `<table class="heat mx-auto" aria-label="Peta risiko"><tbody>
      ${[5, 4, 3, 2, 1].map((i) => `<tr><th scope="row">${i}</th>${[1, 2, 3, 4, 5].map((l) => cell(l, i)).join('')}</tr>`).join('')}
      <tr><th></th>${[1, 2, 3, 4, 5].map((l) => `<th scope="col">${l}</th>`).join('')}</tr></tbody></table>
      <div class="text-center small text-muted mt-1">Kemungkinan → · Dampak ↑ (hanya risiko aktif)</div>`;
    const stat = (icon, label, value, note = '') => `<div class="col-6"><div class="card stat-card h-100"><div class="card-body"><div class="stat-icon"><i class="bi ${icon}"></i></div>
      <div class="stat-label">${label}</div><div class="stat-value">${escapeHtml(String(value))}</div><div class="stat-note">${escapeHtml(note)}</div></div></div></div>`;

    body.innerHTML = `
      <div class="row g-3 mb-3">
        <div class="col-lg-7"><div class="row g-3">${stat('bi-shield-exclamation', 'Risiko Aktif', active.length)}${stat('bi-exclamation-triangle', 'Tinggi/Kritis', highCount)}
          ${stat('bi-tools', 'Mitigasi Terbuka', openMit)}${stat('bi-calendar-check', 'Perlu Ditinjau', needsReview, 'Tanggal tinjauan sudah tiba')}</div></div>
        <div class="col-lg-5"><div class="card h-100"><div class="card-body"><h2 class="section-title text-center">Peta Risiko</h2>${heat}</div></div></div></div>
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-center justify-content-between">
        ${groupButtons({ active: 'Aktif', closed: 'Ditutup', all: 'Semua' }, state.riskGroup)}
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Risiko Baru</button></div></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Risiko</th><th>Skor</th><th>Status</th><th>Penanggung jawab</th><th>Tinjauan</th><th class="text-center">Mitigasi</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td><div class="fw-bold">${escapeHtml(r.title)}</div><small class="text-muted">${escapeHtml(r.category ?? '')}</small></td>
          <td>${scoreBadge(r.risk_score, r.risk_level)}</td><td>${badge(RISK_STATUS[r.status])}</td><td>${escapeHtml(memberName(r.owner_id))}</td>
          <td class="text-nowrap ${ACTIVE_RISK(r) && r.review_date && r.review_date <= today ? 'text-danger fw-bold' : ''}">${escapeHtml(fmtDate(r.review_date))}</td>
          <td class="text-center">${r.mitigation_done_count}/${r.mitigation_count}</td>
          <td class="text-end text-nowrap">${btn('open', r.risk_id, 'bi-box-arrow-in-right', 'success', 'Buka')}${btn('delete', r.risk_id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-shield-check', title: 'Belum ada risiko', text: all.length ? 'Tidak ada risiko untuk filter ini.' : 'Catat risiko yang mungkin dihadapi keluarga (penghasilan, kesehatan, rumah, dokumen), nilai kemungkinan dan dampaknya, lalu rencanakan mitigasi.' })}</div></div>${datalist('dlRiskCat', CATEGORIES)}`;

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { state.riskGroup = b.dataset.group; show(); }));
    body.querySelector('[data-action="add"]').addEventListener('click', () => openRiskForm());
    bindActions(body, rows.map((r) => ({ ...r, id: r.risk_id })), {
      open: (r) => { state.openRisk = r.id; show(); },
      delete: (r) => confirmThen('Hapus risiko?', 'Mitigasi dan riwayat tinjauan ikut terhapus.', () => api.risks.remove(r.id), 'Risiko dihapus.')(),
    });
  }

  function openRiskForm(r = null) {
    const { form } = formModal({
      title: r ? 'Ubah Risiko' : 'Risiko Baru', size: 'modal-lg',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="rTitle">Risiko</label><input class="form-control" id="rTitle" name="title" maxlength="140" placeholder="mis. Kehilangan salah satu sumber penghasilan" value="${escapeHtml(r?.title ?? '')}" required><div class="invalid-feedback">Nama risiko wajib diisi.</div></div>
        <div class="mb-3"><label class="form-label" for="rDesc">Deskripsi</label><textarea class="form-control" id="rDesc" name="description" rows="2" maxlength="800">${escapeHtml(r?.description ?? '')}</textarea></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="rCat">Kategori</label><input class="form-control" id="rCat" name="category" list="dlRiskCat" maxlength="40" value="${escapeHtml(r?.category ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="rOwner">Penanggung jawab</label><select class="form-select" id="rOwner" name="owner_id">${memberOptions(r?.owner_id)}</select></div></div>
        <div class="row g-3 mb-2"><div class="col-sm-5"><label class="form-label" for="rLik">Kemungkinan</label><select class="form-select" id="rLik" name="likelihood">${Object.entries(LIKELIHOOD).map(([k, v]) => opt(k, v, Number(k) === (r?.likelihood ?? 3))).join('')}</select></div>
          <div class="col-sm-5"><label class="form-label" for="rImp">Dampak</label><select class="form-select" id="rImp" name="impact">${Object.entries(IMPACT).map(([k, v]) => opt(k, v, Number(k) === (r?.impact ?? 3))).join('')}</select></div>
          <div class="col-sm-2 d-flex flex-column"><label class="form-label">Skor</label><div id="rScore" class="mt-1"></div></div></div>
        <div class="row g-3 mb-3 mt-1"><div class="col-sm-4"><label class="form-label" for="rStatus">Status</label><select class="form-select" id="rStatus" name="status">${Object.entries(RISK_STATUS).map(([k, v]) => opt(k, v[0], (r?.status ?? 'identified') === k)).join('')}</select></div>
          <div class="col-sm-4"><label class="form-label" for="rIdent">Teridentifikasi</label><input class="form-control" id="rIdent" name="identified_at" type="date" value="${escapeHtml(r?.identified_at ?? todayISO())}" required></div>
          <div class="col-sm-4"><label class="form-label" for="rRev">Tinjau lagi pada</label><input class="form-control" id="rRev" name="review_date" type="date" value="${escapeHtml(r?.review_date ?? '')}"></div></div>
        <div class="mb-1"><label class="form-label" for="rNotes">Catatan</label><input class="form-control" id="rNotes" name="notes" maxlength="300" value="${escapeHtml(r?.notes ?? '')}"></div>
        <p class="small text-muted mt-2 mb-0">Skor = kemungkinan × dampak, dihitung otomatis oleh database. Gunakan "Tinjau ulang" di halaman detail agar perubahan skor tercatat di riwayat.</p>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = { title: d.get('title').trim(), description: d.get('description').trim() || null, category: d.get('category').trim() || null,
          owner_id: d.get('owner_id') || null, likelihood: Number(d.get('likelihood')), impact: Number(d.get('impact')), status: d.get('status'),
          identified_at: d.get('identified_at'), review_date: d.get('review_date') || null, notes: d.get('notes').trim() || null };
        if (r) await api.risks.update(r.id, payload); else await api.risks.create(payload);
        showToast(r ? 'Risiko diperbarui.' : 'Risiko dicatat.');
        await show();
      },
    });
    const paint = () => {
      const s = Number(form.querySelector('#rLik').value) * Number(form.querySelector('#rImp').value);
      form.querySelector('#rScore').innerHTML = scoreBadge(s, levelOf(s));
    };
    form.querySelector('#rLik').addEventListener('change', paint);
    form.querySelector('#rImp').addEventListener('change', paint);
    paint();
  }

  /* ================= Detail risiko ================= */
  async function renderRiskDetail() {
    const overview = (await api.listRiskOverview()).find((x) => x.risk_id === state.openRisk);
    if (!overview) { state.openRisk = null; await show(); return; }
    const [risk, mits, reviews] = await Promise.all([
      api.risks.list('created_at').then((l) => l.find((x) => x.id === state.openRisk)),
      api.listMitigations(state.openRisk), api.listReviews(state.openRisk),
    ]);
    const today = todayISO();

    body.innerHTML = `
      <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
        <button class="btn btn-outline-secondary" type="button" data-back><i class="bi bi-arrow-left me-1"></i>Semua risiko</button>
        <div class="ms-auto d-flex gap-2"><button class="btn btn-success" type="button" data-review><i class="bi bi-arrow-repeat me-1"></i>Tinjau Ulang</button>
          <button class="btn btn-outline-secondary" type="button" data-edit-risk><i class="bi bi-pencil me-1"></i>Ubah</button></div></div>
      <div class="card mb-3"><div class="card-body"><div class="d-flex flex-wrap justify-content-between gap-2"><div>
        <h2 class="h4 mb-1">${escapeHtml(risk.title)}</h2>
        <div class="text-muted">${escapeHtml(risk.category ?? 'Tanpa kategori')} · PJ: ${escapeHtml(memberName(risk.owner_id))} · teridentifikasi ${escapeHtml(fmtDate(risk.identified_at))}${risk.review_date ? ` · tinjau ${escapeHtml(fmtDate(risk.review_date))}` : ''}</div></div>
        <div class="text-end">${scoreBadge(risk.risk_score, risk.risk_level)} ${badge(RISK_STATUS[risk.status])}<div class="small text-muted mt-1">Kemungkinan ${risk.likelihood} × Dampak ${risk.impact}</div></div></div>
        ${risk.description ? `<hr><div class="pre-wrap">${escapeHtml(risk.description)}</div>` : ''}${risk.notes ? `<div class="small text-muted mt-2">Catatan: ${escapeHtml(risk.notes)}</div>` : ''}</div></div>

      <div class="card mb-3"><div class="card-body"><div class="d-flex justify-content-between align-items-center mb-2"><h2 class="section-title mb-0">Mitigasi</h2>
        <button class="btn btn-sm btn-outline-secondary" type="button" data-add-mit><i class="bi bi-plus-lg me-1"></i>Mitigasi</button></div>
        ${mits.length ? `<div class="table-responsive"><table class="table align-middle mb-0"><tbody>${mits.map((m) => `<tr>
          <td><div class="fw-bold">${escapeHtml(m.action_title)}</div>${m.description ? `<div class="small">${lines(m.description)}</div>` : ''}
            <small class="text-muted">${escapeHtml(memberName(m.assigned_to))} · target <span class="${['planned', 'in_progress'].includes(m.status) && m.target_date && m.target_date < today ? 'text-danger fw-bold' : ''}">${escapeHtml(fmtDate(m.target_date))}</span></small></td>
          <td>${badge(MIT_STATUS[m.status])}</td>
          <td class="text-end text-nowrap">${['planned', 'in_progress'].includes(m.status) ? btn('done', m.id, 'bi-check2-circle', 'success', 'Selesai') : ''}${btn('edit', m.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', m.id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
          : '<p class="text-muted mb-0">Belum ada mitigasi. Tambahkan langkah untuk menurunkan kemungkinan atau dampak risiko ini.</p>'}</div></div>

      <div class="card"><div class="card-body"><h2 class="section-title">Riwayat Tinjauan</h2>
        ${reviews.length ? `<ul class="list-group list-group-flush">${reviews.map((rv) => `<li class="list-group-item px-0"><div class="d-flex justify-content-between"><strong>${escapeHtml(fmtDate(rv.review_date))}</strong>
          <span>${scoreBadge(rv.previous_score, levelOf(rv.previous_score))} → ${scoreBadge(rv.new_score, levelOf(rv.new_score))}</span></div>
          <small class="text-muted">oleh ${escapeHtml(memberName(rv.reviewed_by))}</small>${rv.review_notes ? `<div class="mt-1">${lines(rv.review_notes)}</div>` : ''}</li>`).join('')}</ul>`
          : '<p class="text-muted mb-0">Belum pernah ditinjau ulang.</p>'}</div></div>`;

    body.querySelector('[data-back]').addEventListener('click', () => { state.openRisk = null; show(); });
    body.querySelector('[data-edit-risk]').addEventListener('click', () => openRiskForm(risk));
    body.querySelector('[data-review]').addEventListener('click', () => openReviewForm(risk));
    body.querySelector('[data-add-mit]').addEventListener('click', () => openMitigationForm(risk));
    bindActions(body, mits, {
      done: (m) => guard(() => api.mitigations.update(m.id, { status: 'done' }), 'Mitigasi selesai.'),
      edit: (m) => openMitigationForm(risk, m),
      delete: (m) => confirmThen('Hapus mitigasi?', 'Tindakan ini tidak dapat dibatalkan.', () => api.mitigations.remove(m.id), 'Mitigasi dihapus.')(),
    });
  }

  function openMitigationForm(risk, m = null) {
    formModal({
      title: m ? 'Ubah Mitigasi' : 'Mitigasi Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="mTitle">Tindakan</label><input class="form-control" id="mTitle" name="action_title" maxlength="140" value="${escapeHtml(m?.action_title ?? '')}" required><div class="invalid-feedback">Tindakan wajib diisi.</div></div>
        <div class="mb-3"><label class="form-label" for="mDesc">Rincian</label><textarea class="form-control" id="mDesc" name="description" rows="2" maxlength="600">${escapeHtml(m?.description ?? '')}</textarea></div>
        <div class="row g-3"><div class="col-sm-4"><label class="form-label" for="mAssign">Penanggung jawab</label><select class="form-select" id="mAssign" name="assigned_to">${memberOptions(m?.assigned_to)}</select></div>
          <div class="col-sm-4"><label class="form-label" for="mDate">Target</label><input class="form-control" id="mDate" name="target_date" type="date" value="${escapeHtml(m?.target_date ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="mStatus">Status</label><select class="form-select" id="mStatus" name="status">${Object.entries(MIT_STATUS).map(([k, v]) => opt(k, v[0], (m?.status ?? 'planned') === k)).join('')}</select></div></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = { action_title: d.get('action_title').trim(), description: d.get('description').trim() || null, assigned_to: d.get('assigned_to') || null, target_date: d.get('target_date') || null, status: d.get('status') };
        if (m) await api.mitigations.update(m.id, payload); else await api.mitigations.create({ ...payload, risk_id: risk.id });
        showToast(m ? 'Mitigasi diperbarui.' : 'Mitigasi ditambahkan.');
        await show();
      },
    });
  }

  function openReviewForm(risk) {
    const { form } = formModal({
      title: `Tinjau Ulang — ${risk.title}`, submitLabel: 'Simpan Tinjauan',
      bodyHtml: `
        <p class="text-muted">Skor saat ini: ${scoreBadge(risk.risk_score, risk.risk_level)}. Nilai ulang setelah mitigasi atau perubahan kondisi.</p>
        <div class="row g-3 mb-3"><div class="col-sm-5"><label class="form-label" for="vLik">Kemungkinan</label><select class="form-select" id="vLik" name="likelihood">${Object.entries(LIKELIHOOD).map(([k, v]) => opt(k, v, Number(k) === risk.likelihood)).join('')}</select></div>
          <div class="col-sm-5"><label class="form-label" for="vImp">Dampak</label><select class="form-select" id="vImp" name="impact">${Object.entries(IMPACT).map(([k, v]) => opt(k, v, Number(k) === risk.impact)).join('')}</select></div>
          <div class="col-sm-2"><label class="form-label">Skor baru</label><div id="vScore" class="mt-1"></div></div></div>
        <div class="mb-3"><label class="form-label" for="vNext">Tinjau lagi pada</label><input class="form-control" id="vNext" name="next_review_date" type="date" value="${escapeHtml(risk.review_date ?? '')}"></div>
        <div class="mb-1"><label class="form-label" for="vNotes">Catatan tinjauan</label><textarea class="form-control" id="vNotes" name="notes" rows="3" maxlength="800"></textarea></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        await api.reviewRisk({ riskId: risk.id, likelihood: Number(d.get('likelihood')), impact: Number(d.get('impact')), notes: d.get('notes'), nextReviewDate: d.get('next_review_date') || null });
        showToast('Tinjauan tersimpan.');
        await show();
      },
    });
    const paint = () => { const s = Number(form.querySelector('#vLik').value) * Number(form.querySelector('#vImp').value); form.querySelector('#vScore').innerHTML = scoreBadge(s, levelOf(s)); };
    form.querySelector('#vLik').addEventListener('change', paint);
    form.querySelector('#vImp').addEventListener('change', paint);
    paint();
  }

  /* ================= Kontak darurat ================= */
  const telHref = (phone) => `tel:${String(phone).replace(/[^\d+]/g, '')}`;

  async function renderContacts() {
    const rows = await api.contacts.list('name', true);
    body.innerHTML = `
      <div class="d-flex justify-content-end mb-3"><button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Kontak Baru</button></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Nama</th><th>Jenis</th><th>Telepon</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((c) => `<tr><td><div class="fw-bold">${escapeHtml(c.name)}</div><small class="text-muted">${escapeHtml([c.relationship, c.notes].filter(Boolean).join(' · '))}</small></td>
          <td>${escapeHtml(CONTACT_TYPE[c.contact_type])}</td>
          <td><a href="${escapeHtml(telHref(c.phone))}"><i class="bi bi-telephone me-1"></i>${escapeHtml(c.phone)}</a></td>
          <td class="text-end text-nowrap">${btn('edit', c.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', c.id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-telephone', title: 'Belum ada kontak darurat', text: 'Simpan nomor penting: rumah sakit terdekat, keluarga, PLN/PDAM, asuransi, dan pihak berwenang.' })}</div></div>`;
    body.querySelector('[data-action="add"]').addEventListener('click', () => openContactForm());
    bindActions(body.querySelector('tbody') ?? body, rows, {
      edit: (c) => openContactForm(c),
      delete: (c) => confirmThen('Hapus kontak?', 'Tindakan ini tidak dapat dibatalkan.', () => api.contacts.remove(c.id), 'Kontak dihapus.')(),
    });
  }

  function openContactForm(c = null) {
    formModal({
      title: c ? 'Ubah Kontak' : 'Kontak Darurat Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="kName">Nama</label><input class="form-control" id="kName" name="name" maxlength="100" value="${escapeHtml(c?.name ?? '')}" required><div class="invalid-feedback">Nama wajib diisi.</div></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="kPhone">Telepon</label><input class="form-control" id="kPhone" name="phone" type="tel" maxlength="30" value="${escapeHtml(c?.phone ?? '')}" required><div class="invalid-feedback">Nomor telepon wajib diisi.</div></div>
          <div class="col-sm-6"><label class="form-label" for="kType">Jenis</label><select class="form-select" id="kType" name="contact_type">${Object.entries(CONTACT_TYPE).map(([k, v]) => opt(k, v, (c?.contact_type ?? 'family') === k)).join('')}</select></div></div>
        <div class="row g-3"><div class="col-sm-6"><label class="form-label" for="kRel">Hubungan</label><input class="form-control" id="kRel" name="relationship" maxlength="60" value="${escapeHtml(c?.relationship ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="kNotes">Catatan</label><input class="form-control" id="kNotes" name="notes" maxlength="200" value="${escapeHtml(c?.notes ?? '')}"></div></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = { name: d.get('name').trim(), phone: d.get('phone').trim(), contact_type: d.get('contact_type'), relationship: d.get('relationship').trim() || null, notes: d.get('notes').trim() || null };
        if (c) await api.contacts.update(c.id, payload); else await api.contacts.create(payload);
        showToast(c ? 'Kontak diperbarui.' : 'Kontak ditambahkan.');
        await show();
      },
    });
  }

  /* ================= Rencana darurat ================= */
  async function renderPlans() {
    const rows = await api.plans.list('created_at', false);
    const yearAgo = Date.now() - 365 * 24 * 3600 * 1000;
    const stale = (p) => p.status === 'active' && (!p.last_reviewed_at || new Date(p.last_reviewed_at).getTime() < yearAgo);
    body.innerHTML = `
      <div class="d-flex justify-content-end mb-3"><button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Rencana Baru</button></div>
      ${rows.length ? `<div class="row g-3">${rows.map((p) => `<div class="col-lg-6"><div class="card h-100"><div class="card-body">
        <div class="d-flex justify-content-between align-items-start gap-2"><h2 class="h6 mb-1">${escapeHtml(p.title)}</h2><div>${badge(PLAN_STATUS[p.status])} ${badge(PRIORITY[p.priority])}</div></div>
        <div class="small text-muted mb-2">${escapeHtml(p.emergency_type ?? 'Umum')} · ditinjau ${p.last_reviewed_at ? escapeHtml(formatDateTimeID(p.last_reviewed_at, true)) : 'belum pernah'}${stale(p) ? ' <span class="text-danger fw-bold">· perlu ditinjau</span>' : ''}</div>
        <div class="pre-wrap mb-3">${escapeHtml(p.instructions)}</div>
        <div class="d-flex gap-2">${btn('reviewed', p.id, 'bi-check2-circle', 'success', 'Tandai sudah ditinjau')}${btn('edit', p.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', p.id, 'bi-trash', 'danger', 'Hapus')}</div>
      </div></div></div>`).join('')}</div>` : `<div class="card"><div class="card-body">${emptyState({ icon: 'bi-journal-medical', title: 'Belum ada rencana darurat', text: 'Tulis langkah yang harus dilakukan saat kebakaran, banjir/gempa, kondisi medis, atau kehilangan dokumen.' })}</div></div>`}${datalist('dlPlanType', PLAN_TYPES)}`;
    body.querySelector('[data-action="add"]').addEventListener('click', () => openPlanForm());
    bindActions(body, rows, {
      reviewed: (p) => guard(() => api.plans.update(p.id, { last_reviewed_at: new Date().toISOString() }), 'Rencana ditandai sudah ditinjau.'),
      edit: (p) => openPlanForm(p),
      delete: (p) => confirmThen('Hapus rencana?', 'Tindakan ini tidak dapat dibatalkan.', () => api.plans.remove(p.id), 'Rencana dihapus.')(),
    });
  }

  function openPlanForm(p = null) {
    formModal({
      title: p ? 'Ubah Rencana Darurat' : 'Rencana Darurat Baru', size: 'modal-lg',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="pTitle">Judul</label><input class="form-control" id="pTitle" name="title" maxlength="120" value="${escapeHtml(p?.title ?? '')}" required><div class="invalid-feedback">Judul wajib diisi.</div></div>
        <div class="row g-3 mb-3"><div class="col-sm-4"><label class="form-label" for="pType">Jenis keadaan</label><input class="form-control" id="pType" name="emergency_type" list="dlPlanType" maxlength="60" value="${escapeHtml(p?.emergency_type ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="pPri">Prioritas</label><select class="form-select" id="pPri" name="priority">${Object.entries(PRIORITY).map(([k, v]) => opt(k, v[0], (p?.priority ?? 'medium') === k)).join('')}</select></div>
          <div class="col-sm-4"><label class="form-label" for="pStatus">Status</label><select class="form-select" id="pStatus" name="status">${Object.entries(PLAN_STATUS).map(([k, v]) => opt(k, v[0], (p?.status ?? 'draft') === k)).join('')}</select></div></div>
        <div class="mb-1"><label class="form-label" for="pInst">Langkah-langkah</label><textarea class="form-control" id="pInst" name="instructions" rows="8" maxlength="4000" placeholder="1. …&#10;2. …" required>${escapeHtml(p?.instructions ?? '')}</textarea><div class="invalid-feedback">Langkah-langkah wajib diisi.</div></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const instructions = d.get('instructions').trim();
        if (!instructions) throw bad('Langkah-langkah wajib diisi.');
        const payload = { title: d.get('title').trim(), emergency_type: d.get('emergency_type').trim() || null, priority: d.get('priority'), status: d.get('status'), instructions };
        if (p) await api.plans.update(p.id, payload); else await api.plans.create(payload);
        showToast(p ? 'Rencana diperbarui.' : 'Rencana disimpan.');
        await show();
      },
    });
  }

  /* ---------- start ---------- */
  body.innerHTML = loadingState();
  try { state.members = await listMembers(); } catch { /* nama anggota opsional */ }
  await show();
}
