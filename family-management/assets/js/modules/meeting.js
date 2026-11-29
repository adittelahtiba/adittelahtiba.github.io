// UI modul Family Meeting & Evaluation: Rapat, Tindak Lanjut, Check-in, Evaluasi.
import * as api from '../data/meeting.js';
import { listMembers } from '../data/financial.js';
import { escapeHtml, formatDateID, formatDateTimeID, toJakartaISO, toLocalInput, todayISO } from '../utils.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, confirmDialog, dbErrorMessage } from '../ui.js';

const MEETING_TYPE = { weekly: 'Mingguan', monthly: 'Bulanan', annual: 'Tahunan', ad_hoc: 'Khusus' };
const MEETING_STATUS = { planned: ['Direncanakan', 'secondary'], completed: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const AGENDA_STATUS = { pending: ['Belum dibahas', 'secondary'], discussed: ['Dibahas', 'success'], deferred: ['Ditunda', 'warning'] };
const DECISION_STATUS = { decided: ['Diputuskan', 'primary'], in_progress: ['Berjalan', 'info'], implemented: ['Terlaksana', 'success'], revisited: ['Ditinjau ulang', 'warning'], cancelled: ['Dibatalkan', 'dark'] };
const ACTION_STATUS = { todo: ['Belum', 'secondary'], in_progress: ['Dikerjakan', 'primary'], done: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const PRIORITY = { high: ['Tinggi', 'danger'], medium: ['Sedang', 'info'], low: ['Rendah', 'secondary'] };
const MOOD = { very_good: 'Sangat baik', good: 'Baik', neutral: 'Biasa', low: 'Kurang baik', very_low: 'Sangat kurang' };
const SCORE = { 1: '1 — Sangat tidak puas', 2: '2 — Kurang puas', 3: '3 — Cukup', 4: '4 — Puas', 5: '5 — Sangat puas' };
const REVIEW_TYPE = { monthly: 'Bulanan', quarterly: 'Triwulan', annual: 'Tahunan' };
const OPEN_ACTION = ['todo', 'in_progress'];

const opt = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
const badge = (pair) => `<span class="badge text-bg-${pair[1]}">${escapeHtml(pair[0])}</span>`;
const fmtDate = (d) => (d ? formatDateID(d, { weekday: undefined, month: 'short' }) : '—');
const lines = (text) => escapeHtml(text ?? '').replace(/\n/g, '<br>');
const bad = (msg) => Object.assign(new Error('validasi'), { userMessage: msg });

const TABS = [
  { key: 'meetings', label: 'Rapat', icon: 'bi-chat-square-text' },
  { key: 'actions', label: 'Tindak Lanjut', icon: 'bi-list-check' },
  { key: 'checkins', label: 'Check-in Pasangan', icon: 'bi-heart' },
  { key: 'reviews', label: 'Evaluasi', icon: 'bi-clipboard-data' },
];

export async function renderFamilyMeeting(root, ctx) {
  const state = { tab: 'meetings', members: [], meetingGroup: 'upcoming', openMeeting: null, actionGroup: 'open', actionAssignee: '' };
  const myId = ctx.user.id;

  root.innerHTML = `${pageHeader('Family Meeting & Evaluation', 'Rapat keluarga, keputusan, tindak lanjut, check-in, dan evaluasi berkala.')}
    <ul class="nav nav-pills fin-tabs mb-3" id="fmTabs">${TABS.map((t) => `<li class="nav-item"><button class="nav-link" type="button" data-tab="${t.key}"><i class="bi ${t.icon} me-1"></i>${t.label}</button></li>`).join('')}</ul>
    <div id="fmBody"></div>`;
  const body = root.querySelector('#fmBody');
  const tabs = root.querySelector('#fmTabs');

  const memberName = (id) => (id ? state.members.find((m) => m.user_id === id)?.full_name ?? 'Anggota' : '—');
  const memberOptions = (selected, blank = '— Belum ditentukan —') => opt('', blank, !selected) + state.members.map((m) => opt(m.user_id, m.full_name ?? 'Tanpa nama', m.user_id === selected)).join('');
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
      if (state.tab === 'meetings' && state.openMeeting) await renderMeetingDetail();
      else await { meetings: renderMeetings, actions: renderActions, checkins: renderCheckins, reviews: renderReviews }[state.tab]();
    } catch (error) { body.innerHTML = errorState(error); }
  }
  body.addEventListener('click', (e) => { if (e.target.closest('[data-action="retry"]')) show(); });
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    if (b.dataset.tab !== state.tab || state.openMeeting) { state.tab = b.dataset.tab; state.openMeeting = null; show(); }
  });

  /* ================= Rapat (daftar) ================= */
  async function renderMeetings() {
    const all = await api.listMeetingSummaries();
    let rows = all.filter((m) => (state.meetingGroup === 'upcoming' ? m.status === 'planned' : state.meetingGroup === 'done' ? m.status !== 'planned' : true));
    rows = [...rows].sort((a, b) => (state.meetingGroup === 'upcoming' ? 1 : -1) * String(a.meeting_date).localeCompare(String(b.meeting_date)));

    body.innerHTML = `
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-center justify-content-between">
        ${groupButtons({ upcoming: 'Direncanakan', done: 'Selesai/Batal', all: 'Semua' }, state.meetingGroup)}
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Rapat Baru</button></div></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Waktu</th><th>Rapat</th><th class="text-center">Agenda</th><th class="text-center">Keputusan</th><th class="text-center">Tindak lanjut terbuka</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((m) => `<tr><td class="text-nowrap">${escapeHtml(formatDateTimeID(m.meeting_date))}</td>
          <td><div class="fw-bold">${escapeHtml(m.title)}</div><small class="text-muted">${escapeHtml(MEETING_TYPE[m.meeting_type])}</small></td>
          <td class="text-center">${m.agenda_count}</td><td class="text-center">${m.decision_count}</td><td class="text-center">${m.open_action_count}/${m.action_count}</td>
          <td>${badge(MEETING_STATUS[m.status])}</td>
          <td class="text-end text-nowrap">${btn('open', m.meeting_id, 'bi-box-arrow-in-right', 'success', 'Buka')}${btn('delete', m.meeting_id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-chat-square-text', title: 'Belum ada rapat', text: all.length ? 'Tidak ada rapat untuk filter ini.' : 'Jadwalkan rapat mingguan atau bulanan, susun agenda, catat keputusan, lalu tindak lanjuti.' })}</div></div>`;

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { state.meetingGroup = b.dataset.group; show(); }));
    body.querySelector('[data-action="add"]').addEventListener('click', () => openMeetingForm());
    const byId = rows.map((m) => ({ ...m, id: m.meeting_id }));
    bindActions(body, byId, {
      open: (m) => { state.openMeeting = m.id; show(); },
      delete: (m) => confirmThen('Hapus rapat?', 'Agenda dan keputusan rapat ikut terhapus. Tindak lanjut tetap ada tanpa tautan rapat.', () => api.meetings.remove(m.id), 'Rapat dihapus.')(),
    });
  }

  function openMeetingForm(m = null) {
    formModal({
      title: m ? 'Ubah Rapat' : 'Rapat Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="mTitle">Judul</label><input class="form-control" id="mTitle" name="title" maxlength="120" placeholder="mis. Rapat Mingguan" value="${escapeHtml(m?.title ?? '')}" required><div class="invalid-feedback">Judul wajib diisi.</div></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="mType">Jenis</label><select class="form-select" id="mType" name="meeting_type">${Object.entries(MEETING_TYPE).map(([k, v]) => opt(k, v, (m?.meeting_type ?? 'weekly') === k)).join('')}</select></div>
          <div class="col-sm-6"><label class="form-label" for="mLoc">Lokasi</label><input class="form-control" id="mLoc" name="location" maxlength="100" value="${escapeHtml(m?.location ?? '')}"></div></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="mStart">Mulai</label><input class="form-control" id="mStart" name="meeting_date" type="datetime-local" value="${escapeHtml(toLocalInput(m?.meeting_date))}" required></div>
          <div class="col-sm-6"><label class="form-label" for="mEnd">Selesai (opsional)</label><input class="form-control" id="mEnd" name="end_at" type="datetime-local" value="${escapeHtml(toLocalInput(m?.end_at))}"></div></div>
        ${m ? `<div class="mb-1"><label class="form-label" for="mStatus">Status</label><select class="form-select" id="mStatus" name="status">${Object.entries(MEETING_STATUS).map(([k, v]) => opt(k, v[0], m.status === k)).join('')}</select></div>` : ''}`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const start = d.get('meeting_date'); const end = d.get('end_at');
        if (end && end < start) throw bad('Waktu selesai tidak boleh lebih awal dari waktu mulai.');
        const payload = { title: d.get('title').trim(), meeting_type: d.get('meeting_type'), location: d.get('location').trim() || null, meeting_date: toJakartaISO(start), end_at: end ? toJakartaISO(end) : null };
        if (m) { payload.status = d.get('status'); await api.meetings.update(m.id, payload); } else await api.meetings.create(payload);
        showToast(m ? 'Rapat diperbarui.' : 'Rapat dijadwalkan.');
        await show();
      },
    });
  }

  /* ================= Rapat (detail) ================= */
  async function renderMeetingDetail() {
    const meeting = (await api.meetings.list('meeting_date', false)).find((x) => x.id === state.openMeeting);
    if (!meeting) { state.openMeeting = null; await show(); return; }
    const [agendas, decisions, actions] = await Promise.all([api.listAgendas(meeting.id), api.listDecisions(meeting.id), api.listActionsForMeeting(meeting.id)]);
    const agendaTitle = (id) => agendas.find((a) => a.id === id)?.title;

    const section = (title, addAction, addLabel, inner) => `<div class="card mb-3"><div class="card-body">
      <div class="d-flex justify-content-between align-items-center mb-2"><h2 class="section-title mb-0">${title}</h2>
        <button class="btn btn-sm btn-outline-secondary" type="button" data-add="${addAction}"><i class="bi bi-plus-lg me-1"></i>${addLabel}</button></div>${inner}</div></div>`;

    body.innerHTML = `
      <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
        <button class="btn btn-outline-secondary" type="button" data-back><i class="bi bi-arrow-left me-1"></i>Semua rapat</button>
        <div class="ms-auto d-flex gap-2">
          ${meeting.status === 'planned' ? '<button class="btn btn-success" type="button" data-finish><i class="bi bi-check2-circle me-1"></i>Selesaikan Rapat</button>' : ''}
          <button class="btn btn-outline-secondary" type="button" data-edit-meeting><i class="bi bi-pencil me-1"></i>Ubah</button></div></div>
      <div class="card mb-3"><div class="card-body"><div class="d-flex flex-wrap justify-content-between gap-2"><div>
        <h2 class="h4 mb-1">${escapeHtml(meeting.title)}</h2>
        <div class="text-muted">${escapeHtml(MEETING_TYPE[meeting.meeting_type])} · ${escapeHtml(formatDateTimeID(meeting.meeting_date))}${meeting.location ? ` · ${escapeHtml(meeting.location)}` : ''}</div></div>${badge(MEETING_STATUS[meeting.status])}</div>
        ${meeting.summary ? `<hr><div class="small text-uppercase text-muted mb-1">Ringkasan</div><div>${lines(meeting.summary)}</div>` : ''}</div></div>

      ${section('Agenda', 'agenda', 'Agenda', agendas.length ? `<div class="table-responsive"><table class="table align-middle mb-0"><tbody>${agendas.map((a) => `<tr>
          <td><div class="fw-bold">${escapeHtml(a.title)}</div><small class="text-muted">${escapeHtml(a.category ?? '')}</small>${a.discussion_notes ? `<div class="small mt-1">${lines(a.discussion_notes)}</div>` : ''}</td>
          <td>${badge(PRIORITY[a.priority])}</td><td>${badge(AGENDA_STATUS[a.status])}</td>
          <td class="text-end text-nowrap" data-row="agenda">${btn('edit-agenda', a.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete-agenda', a.id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="text-muted mb-0">Belum ada agenda.</p>')}

      ${section('Keputusan', 'decision', 'Keputusan', decisions.length ? `<div class="table-responsive"><table class="table align-middle mb-0"><tbody>${decisions.map((d) => `<tr>
          <td><div class="fw-bold">${escapeHtml(d.title)}</div>${d.description ? `<div class="small">${lines(d.description)}</div>` : ''}${d.reason ? `<div class="small text-muted">Alasan: ${escapeHtml(d.reason)}</div>` : ''}
            <small class="text-muted">${escapeHtml(fmtDate(d.decision_date))}${d.responsible_user_id ? ` · PJ: ${escapeHtml(memberName(d.responsible_user_id))}` : ''}${d.agenda_id ? ` · agenda: ${escapeHtml(agendaTitle(d.agenda_id) ?? '')}` : ''}</small></td>
          <td>${badge(DECISION_STATUS[d.status])}</td>
          <td class="text-end text-nowrap">${btn('action-from-decision', d.id, 'bi-list-check', 'success', 'Buat tindak lanjut')}${btn('edit-decision', d.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete-decision', d.id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="text-muted mb-0">Belum ada keputusan.</p>')}

      ${section('Tindak Lanjut', 'action', 'Tindak lanjut', actions.length ? `<div class="table-responsive"><table class="table align-middle mb-0"><tbody>${actions.map((a) => `<tr>
          <td><div class="fw-bold">${escapeHtml(a.title)}</div><small class="text-muted">${escapeHtml(memberName(a.assigned_to))} · tenggat ${escapeHtml(fmtDate(a.due_date))}</small></td>
          <td>${badge(ACTION_STATUS[a.status])}</td>
          <td class="text-end text-nowrap">${OPEN_ACTION.includes(a.status) ? btn('done-action', a.id, 'bi-check2-circle', 'success', 'Selesai') : ''}${btn('edit-action', a.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete-action', a.id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="text-muted mb-0">Belum ada tindak lanjut.</p>')}`;

    body.querySelector('[data-back]').addEventListener('click', () => { state.openMeeting = null; show(); });
    body.querySelector('[data-edit-meeting]').addEventListener('click', () => openMeetingForm(meeting));
    body.querySelector('[data-finish]')?.addEventListener('click', () => openFinishForm(meeting));
    body.querySelector('[data-add="agenda"]').addEventListener('click', () => openAgendaForm(meeting, null, agendas));
    body.querySelector('[data-add="decision"]').addEventListener('click', () => openDecisionForm(meeting, null, agendas));
    body.querySelector('[data-add="action"]').addEventListener('click', () => openActionForm({ meeting_id: meeting.id }));
    const rowsAll = [...agendas, ...decisions, ...actions];
    bindActions(body, rowsAll, {
      'edit-agenda': (a) => openAgendaForm(meeting, a, agendas),
      'delete-agenda': (a) => confirmThen('Hapus agenda?', 'Keputusan yang tertaut tetap ada.', () => api.agendas.remove(a.id), 'Agenda dihapus.')(),
      'edit-decision': (d) => openDecisionForm(meeting, d, agendas),
      'delete-decision': (d) => confirmThen('Hapus keputusan?', 'Tindak lanjut yang tertaut tetap ada.', () => api.decisions.remove(d.id), 'Keputusan dihapus.')(),
      'action-from-decision': (d) => openActionForm({ meeting_id: meeting.id, decision_id: d.id, title: d.title, assigned_to: d.responsible_user_id }),
      'done-action': (a) => guard(() => api.actions.update(a.id, { status: 'done' }), 'Tindak lanjut selesai.'),
      'edit-action': (a) => openActionForm(a),
      'delete-action': (a) => confirmThen('Hapus tindak lanjut?', 'Tindakan ini tidak dapat dibatalkan.', () => api.actions.remove(a.id), 'Tindak lanjut dihapus.')(),
    });
  }

  function openFinishForm(meeting) {
    formModal({
      title: 'Selesaikan Rapat',
      bodyHtml: `<label class="form-label" for="fSummary">Ringkasan rapat</label><textarea class="form-control" id="fSummary" name="summary" rows="5" maxlength="2000" placeholder="Poin penting, kesepakatan, hal yang belum selesai…">${escapeHtml(meeting.summary ?? '')}</textarea>`,
      submitLabel: 'Selesaikan',
      onSubmit: async (f) => {
        await api.meetings.update(meeting.id, { status: 'completed', summary: new FormData(f).get('summary').trim() || null });
        showToast('Rapat diselesaikan.');
        await show();
      },
    });
  }

  function openAgendaForm(meeting, a, agendas) {
    formModal({
      title: a ? 'Ubah Agenda' : 'Agenda Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="aTitle">Topik</label><input class="form-control" id="aTitle" name="title" maxlength="120" value="${escapeHtml(a?.title ?? '')}" required><div class="invalid-feedback">Topik wajib diisi.</div></div>
        <div class="row g-3 mb-3"><div class="col-sm-4"><label class="form-label" for="aCat">Kategori</label><input class="form-control" id="aCat" name="category" maxlength="40" value="${escapeHtml(a?.category ?? '')}"></div>
          <div class="col-sm-4"><label class="form-label" for="aPri">Prioritas</label><select class="form-select" id="aPri" name="priority">${Object.entries(PRIORITY).map(([k, v]) => opt(k, v[0], (a?.priority ?? 'medium') === k)).join('')}</select></div>
          <div class="col-sm-4"><label class="form-label" for="aStatus">Status</label><select class="form-select" id="aStatus" name="status">${Object.entries(AGENDA_STATUS).map(([k, v]) => opt(k, v[0], (a?.status ?? 'pending') === k)).join('')}</select></div></div>
        <div class="mb-1"><label class="form-label" for="aNotes">Catatan diskusi</label><textarea class="form-control" id="aNotes" name="discussion_notes" rows="3" maxlength="1500">${escapeHtml(a?.discussion_notes ?? '')}</textarea></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = { title: d.get('title').trim(), category: d.get('category').trim() || null, priority: d.get('priority'), status: d.get('status'), discussion_notes: d.get('discussion_notes').trim() || null };
        if (a) await api.agendas.update(a.id, payload);
        else await api.agendas.create({ ...payload, meeting_id: meeting.id, sort_order: agendas.reduce((m, x) => Math.max(m, x.sort_order), 0) + 1 });
        showToast(a ? 'Agenda diperbarui.' : 'Agenda ditambahkan.');
        await show();
      },
    });
  }

  function openDecisionForm(meeting, dec, agendas) {
    formModal({
      title: dec ? 'Ubah Keputusan' : 'Keputusan Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="dTitle">Keputusan</label><input class="form-control" id="dTitle" name="title" maxlength="160" value="${escapeHtml(dec?.title ?? '')}" required><div class="invalid-feedback">Keputusan wajib diisi.</div></div>
        <div class="mb-3"><label class="form-label" for="dReason">Alasan</label><input class="form-control" id="dReason" name="reason" maxlength="300" value="${escapeHtml(dec?.reason ?? '')}"></div>
        <div class="mb-3"><label class="form-label" for="dDesc">Rincian</label><textarea class="form-control" id="dDesc" name="description" rows="2" maxlength="800">${escapeHtml(dec?.description ?? '')}</textarea></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="dAgenda">Dari agenda</label><select class="form-select" id="dAgenda" name="agenda_id">${opt('', '— Tidak ada —', !dec?.agenda_id)}${agendas.map((x) => opt(x.id, x.title, x.id === dec?.agenda_id)).join('')}</select></div>
          <div class="col-sm-6"><label class="form-label" for="dResp">Penanggung jawab</label><select class="form-select" id="dResp" name="responsible_user_id">${memberOptions(dec?.responsible_user_id)}</select></div></div>
        <div class="row g-3"><div class="col-sm-6"><label class="form-label" for="dDate">Tanggal</label><input class="form-control" id="dDate" name="decision_date" type="date" value="${escapeHtml(dec?.decision_date ?? todayISO())}" required></div>
          <div class="col-sm-6"><label class="form-label" for="dStatus">Status</label><select class="form-select" id="dStatus" name="status">${Object.entries(DECISION_STATUS).map(([k, v]) => opt(k, v[0], (dec?.status ?? 'decided') === k)).join('')}</select></div></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = { title: d.get('title').trim(), reason: d.get('reason').trim() || null, description: d.get('description').trim() || null, agenda_id: d.get('agenda_id') || null,
          responsible_user_id: d.get('responsible_user_id') || null, decision_date: d.get('decision_date'), status: d.get('status') };
        if (dec) await api.decisions.update(dec.id, payload); else await api.decisions.create({ ...payload, meeting_id: meeting.id });
        showToast(dec ? 'Keputusan diperbarui.' : 'Keputusan dicatat.');
        await show();
      },
    });
  }

  /* ================= Tindak Lanjut ================= */
  async function renderActions() {
    const [all, meetingList] = await Promise.all([api.actions.list('due_date', true), api.meetings.list('meeting_date', false)]);
    const meetingTitle = (id) => meetingList.find((m) => m.id === id)?.title;
    const today = todayISO();
    const isOpen = (a) => OPEN_ACTION.includes(a.status);
    const rows = all.filter((a) => (state.actionGroup === 'open' ? isOpen(a) : state.actionGroup === 'done' ? !isOpen(a) : true) && (!state.actionAssignee || a.assigned_to === state.actionAssignee))
      .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
    const overdue = all.filter((a) => isOpen(a) && a.due_date && a.due_date < today).length;

    body.innerHTML = `
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-center justify-content-between">
        <div class="d-flex flex-wrap gap-2 align-items-center">${groupButtons({ open: 'Aktif', done: 'Selesai/Batal', all: 'Semua' }, state.actionGroup)}
          <select class="form-select form-select-sm w-auto" id="actAssignee" aria-label="Penanggung jawab">${opt('', 'Semua orang', !state.actionAssignee)}${state.members.map((m) => opt(m.user_id, m.full_name ?? '—', state.actionAssignee === m.user_id)).join('')}</select>
          ${overdue ? `<span class="badge text-bg-danger">${overdue} terlambat</span>` : ''}</div>
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Tindak Lanjut Baru</button></div></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Tindakan</th><th>Penanggung jawab</th><th>Tenggat</th><th>Prioritas</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((a) => `<tr><td><div class="fw-bold">${escapeHtml(a.title)}</div><small class="text-muted">${a.meeting_id ? `Rapat: ${escapeHtml(meetingTitle(a.meeting_id) ?? '—')}` : 'Mandiri'}</small></td>
          <td>${escapeHtml(memberName(a.assigned_to))}</td>
          <td class="text-nowrap ${isOpen(a) && a.due_date && a.due_date < today ? 'text-danger fw-bold' : ''}">${escapeHtml(fmtDate(a.due_date))}</td>
          <td>${badge(PRIORITY[a.priority])}</td><td>${badge(ACTION_STATUS[a.status])}</td>
          <td class="text-end text-nowrap">${isOpen(a) ? btn('done', a.id, 'bi-check2-circle', 'success', 'Selesai') : ''}${btn('edit', a.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', a.id, 'bi-trash', 'danger', 'Hapus')}</td></tr>`).join('')}</tbody></table></div>`
        : emptyState({ icon: 'bi-list-check', title: 'Tidak ada tindak lanjut', text: all.length ? 'Tidak ada tindak lanjut untuk filter ini.' : 'Tindak lanjut dibuat dari keputusan rapat, atau ditambahkan langsung di sini.' })}</div></div>`;

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { state.actionGroup = b.dataset.group; show(); }));
    body.querySelector('#actAssignee').addEventListener('change', (e) => { state.actionAssignee = e.target.value; show(); });
    body.querySelector('[data-action="add"]').addEventListener('click', () => openActionForm({}, meetingList));
    bindActions(body, rows, {
      done: (a) => guard(() => api.actions.update(a.id, { status: 'done' }), 'Tindak lanjut selesai.'),
      edit: (a) => openActionForm(a, meetingList),
      delete: (a) => confirmThen('Hapus tindak lanjut?', 'Tindakan ini tidak dapat dibatalkan.', () => api.actions.remove(a.id), 'Tindak lanjut dihapus.')(),
    });
  }

  /** preset: tautan rapat/keputusan saat membuat dari konteks. existing = objek action_item jika ada id. */
  function openActionForm(item, meetingList = null) {
    const isEdit = Boolean(item?.id);
    formModal({
      title: isEdit ? 'Ubah Tindak Lanjut' : 'Tindak Lanjut Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="xTitle">Tindakan</label><input class="form-control" id="xTitle" name="title" maxlength="160" value="${escapeHtml(item?.title ?? '')}" required><div class="invalid-feedback">Tindakan wajib diisi.</div></div>
        <div class="mb-3"><label class="form-label" for="xDesc">Rincian</label><textarea class="form-control" id="xDesc" name="description" rows="2" maxlength="500">${escapeHtml(item?.description ?? '')}</textarea></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="xAssign">Penanggung jawab</label><select class="form-select" id="xAssign" name="assigned_to">${memberOptions(item?.assigned_to)}</select></div>
          <div class="col-sm-6"><label class="form-label" for="xPri">Prioritas</label><select class="form-select" id="xPri" name="priority">${Object.entries(PRIORITY).map(([k, v]) => opt(k, v[0], (item?.priority ?? 'medium') === k)).join('')}</select></div></div>
        <div class="row g-3 mb-3"><div class="col-sm-6"><label class="form-label" for="xDue">Tenggat</label><input class="form-control" id="xDue" name="due_date" type="date" value="${escapeHtml(item?.due_date ?? '')}"></div>
          ${isEdit ? `<div class="col-sm-6"><label class="form-label" for="xStatus">Status</label><select class="form-select" id="xStatus" name="status">${Object.entries(ACTION_STATUS).map(([k, v]) => opt(k, v[0], item.status === k)).join('')}</select></div>` : ''}</div>
        ${!isEdit && meetingList ? `<div class="mb-1"><label class="form-label" for="xMeeting">Terkait rapat (opsional)</label><select class="form-select" id="xMeeting" name="meeting_id">${opt('', '— Mandiri —', true)}${meetingList.map((m) => opt(m.id, m.title)).join('')}</select></div>` : ''}`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = { title: d.get('title').trim(), description: d.get('description').trim() || null, assigned_to: d.get('assigned_to') || null, priority: d.get('priority'), due_date: d.get('due_date') || null };
        if (isEdit) { payload.status = d.get('status'); await api.actions.update(item.id, payload); }
        else await api.actions.create({ ...payload, meeting_id: item?.meeting_id ?? (d.get('meeting_id') || null), decision_id: item?.decision_id ?? null });
        showToast(isEdit ? 'Tindak lanjut diperbarui.' : 'Tindak lanjut ditambahkan.');
        await show();
      },
    });
  }

  /* ================= Check-in pasangan ================= */
  async function renderCheckins() {
    const all = await api.listCheckins();
    const mine = all.filter((c) => c.user_id === myId);
    const partner = all.filter((c) => c.user_id !== myId);
    const card = (c, own) => `<div class="col-md-6"><div class="card h-100"><div class="card-body">
      <div class="d-flex justify-content-between align-items-start gap-2"><div><div class="fw-bold">${escapeHtml(fmtDate(c.checkin_date))}</div>
        <small class="text-muted">${own ? 'Saya' : escapeHtml(memberName(c.user_id))}${c.mood ? ` · suasana: ${escapeHtml(MOOD[c.mood])}` : ''}${c.satisfaction_score ? ` · kepuasan ${c.satisfaction_score}/5` : ''}</small></div>
        ${own ? (c.is_shared ? '<span class="badge text-bg-info"><i class="bi bi-people me-1"></i>Dibagikan</span>' : '<span class="badge text-bg-secondary"><i class="bi bi-lock me-1"></i>Privat</span>') : ''}</div>
      ${[['Yang saya hargai', c.appreciation], ['Yang mengganjal', c.concerns], ['Harapan', c.expectations], ['Catatan', c.notes]].filter(([, v]) => v).map(([l, v]) => `<div class="mt-2"><div class="small text-uppercase text-muted">${l}</div><div>${lines(v)}</div></div>`).join('')}
      ${own ? `<div class="d-flex gap-2 mt-3">${btn('edit', c.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', c.id, 'bi-trash', 'danger', 'Hapus')}</div>` : ''}</div></div></div>`;

    body.innerHTML = `
      <div class="alert alert-info d-flex gap-2" role="note"><i class="bi bi-shield-lock fs-5"></i><div>Check-in bersifat <strong>privat</strong>: hanya Anda yang bisa membacanya, kecuali Anda sendiri mencentang "Bagikan ke pasangan". Pembagian bisa dibatalkan kapan saja.</div></div>
      <div class="d-flex justify-content-between align-items-center mb-3"><h2 class="section-title mb-0">Check-in Saya</h2>
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Check-in Baru</button></div>
      ${mine.length ? `<div class="row g-3 mb-4">${mine.map((c) => card(c, true)).join('')}</div>` : `<div class="card mb-4"><div class="card-body">${emptyState({ icon: 'bi-heart', title: 'Belum ada check-in', text: 'Luangkan waktu menulis perasaan, apresiasi, dan harapan. Cocok dilakukan sebelum rapat bulanan.' })}</div></div>`}
      ${partner.length ? `<h2 class="section-title">Dibagikan oleh Pasangan</h2><div class="row g-3">${partner.map((c) => card(c, false)).join('')}</div>` : ''}`;

    body.querySelector('[data-action="add"]').addEventListener('click', () => openCheckinForm());
    bindActions(body, mine, {
      edit: (c) => openCheckinForm(c),
      delete: (c) => confirmThen('Hapus check-in?', 'Tindakan ini tidak dapat dibatalkan.', () => api.checkins.remove(c.id), 'Check-in dihapus.')(),
    });
  }

  function openCheckinForm(c = null) {
    const text = (id, name, label, rows = 2) => `<div class="mb-3"><label class="form-label" for="${id}">${label}</label><textarea class="form-control" id="${id}" name="${name}" rows="${rows}" maxlength="1500">${escapeHtml(c?.[name] ?? '')}</textarea></div>`;
    formModal({
      title: c ? 'Ubah Check-in' : 'Check-in Baru',
      bodyHtml: `
        <div class="row g-3 mb-3"><div class="col-sm-4"><label class="form-label" for="cDate">Tanggal</label><input class="form-control" id="cDate" name="checkin_date" type="date" value="${escapeHtml(c?.checkin_date ?? todayISO())}" required></div>
          <div class="col-sm-4"><label class="form-label" for="cMood">Suasana hati</label><select class="form-select" id="cMood" name="mood">${opt('', '—', !c?.mood)}${Object.entries(MOOD).map(([k, v]) => opt(k, v, c?.mood === k)).join('')}</select></div>
          <div class="col-sm-4"><label class="form-label" for="cScore">Kepuasan hubungan</label><select class="form-select" id="cScore" name="satisfaction_score">${opt('', '—', !c?.satisfaction_score)}${Object.entries(SCORE).map(([k, v]) => opt(k, v, Number(k) === c?.satisfaction_score)).join('')}</select></div></div>
        ${text('cApp', 'appreciation', 'Yang saya hargai dari pasangan')}${text('cCon', 'concerns', 'Yang masih mengganjal')}${text('cExp', 'expectations', 'Harapan saya')}${text('cNotes', 'notes', 'Catatan lain')}
        <div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="cShare" name="is_shared" ${c?.is_shared ? 'checked' : ''}><label class="form-check-label" for="cShare">Bagikan ke pasangan (pasangan dapat membaca check-in ini)</label></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = { checkin_date: d.get('checkin_date'), mood: d.get('mood') || null, satisfaction_score: d.get('satisfaction_score') ? Number(d.get('satisfaction_score')) : null,
          appreciation: d.get('appreciation').trim() || null, concerns: d.get('concerns').trim() || null, expectations: d.get('expectations').trim() || null, notes: d.get('notes').trim() || null,
          is_shared: f.querySelector('#cShare').checked };
        if (c) await api.checkins.update(c.id, payload); else await api.checkins.create(payload);
        showToast(c ? 'Check-in diperbarui.' : 'Check-in disimpan.');
        await show();
      },
    });
  }

  /* ================= Evaluasi ================= */
  async function renderReviews() {
    const all = await api.reviews.list('period_start', false);
    body.innerHTML = `
      <div class="d-flex justify-content-end mb-3"><button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Evaluasi Baru</button></div>
      ${all.length ? `<div class="row g-3">${all.map((r) => `<div class="col-lg-6"><div class="card h-100"><div class="card-body">
        <div class="d-flex justify-content-between align-items-start"><div><span class="badge text-bg-primary">${escapeHtml(REVIEW_TYPE[r.review_type])}</span>
          <div class="fw-bold mt-1">${escapeHtml(fmtDate(r.period_start))} – ${escapeHtml(fmtDate(r.period_end))}</div></div>
          <div class="d-flex gap-2">${btn('edit', r.id, 'bi-pencil', 'secondary', 'Ubah')}${btn('delete', r.id, 'bi-trash', 'danger', 'Hapus')}</div></div>
        ${[['Pencapaian', r.achievements], ['Tantangan', r.challenges], ['Perbaikan', r.improvements], ['Target periode berikutnya', r.next_period_goals]].filter(([, v]) => v).map(([l, v]) => `<div class="mt-3"><div class="small text-uppercase text-muted">${l}</div><div>${lines(v)}</div></div>`).join('')}
      </div></div></div>`).join('')}</div>` : `<div class="card"><div class="card-body">${emptyState({ icon: 'bi-clipboard-data', title: 'Belum ada evaluasi', text: 'Tulis evaluasi bulanan, triwulan, atau tahunan: apa yang tercapai, apa tantangannya, dan apa yang akan diperbaiki.' })}</div></div>`}`;

    body.querySelector('[data-action="add"]').addEventListener('click', () => openReviewForm());
    bindActions(body, all, {
      edit: (r) => openReviewForm(r),
      delete: (r) => confirmThen('Hapus evaluasi?', 'Tindakan ini tidak dapat dibatalkan.', () => api.reviews.remove(r.id), 'Evaluasi dihapus.')(),
    });
  }

  function openReviewForm(r = null) {
    const text = (id, name, label) => `<div class="mb-3"><label class="form-label" for="${id}">${label}</label><textarea class="form-control" id="${id}" name="${name}" rows="3" maxlength="2000">${escapeHtml(r?.[name] ?? '')}</textarea></div>`;
    formModal({
      title: r ? 'Ubah Evaluasi' : 'Evaluasi Baru', size: 'modal-lg',
      bodyHtml: `
        <div class="row g-3 mb-3"><div class="col-sm-4"><label class="form-label" for="rType">Jenis</label><select class="form-select" id="rType" name="review_type">${Object.entries(REVIEW_TYPE).map(([k, v]) => opt(k, v, (r?.review_type ?? 'monthly') === k)).join('')}</select></div>
          <div class="col-sm-4"><label class="form-label" for="rStart">Periode mulai</label><input class="form-control" id="rStart" name="period_start" type="date" value="${escapeHtml(r?.period_start ?? '')}" required></div>
          <div class="col-sm-4"><label class="form-label" for="rEnd">Periode selesai</label><input class="form-control" id="rEnd" name="period_end" type="date" value="${escapeHtml(r?.period_end ?? '')}" required></div></div>
        ${text('rAch', 'achievements', 'Pencapaian')}${text('rCha', 'challenges', 'Tantangan')}${text('rImp', 'improvements', 'Yang akan diperbaiki')}${text('rNext', 'next_period_goals', 'Target periode berikutnya')}`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        if (d.get('period_end') < d.get('period_start')) throw bad('Periode selesai tidak boleh lebih awal dari periode mulai.');
        const payload = { review_type: d.get('review_type'), period_start: d.get('period_start'), period_end: d.get('period_end'),
          achievements: d.get('achievements').trim() || null, challenges: d.get('challenges').trim() || null, improvements: d.get('improvements').trim() || null, next_period_goals: d.get('next_period_goals').trim() || null };
        if (r) await api.reviews.update(r.id, payload); else await api.reviews.create(payload);
        showToast(r ? 'Evaluasi diperbarui.' : 'Evaluasi disimpan.');
        await show();
      },
    });
  }

  /* ---------- start ---------- */
  body.innerHTML = loadingState();
  try { state.members = await listMembers(); } catch { /* nama anggota opsional */ }
  await show();
}
