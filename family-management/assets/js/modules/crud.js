// Mesin UI berbasis konfigurasi untuk modul daftar+formulir (tab, tabel, tambah/ubah/hapus).
import { listRows, getRow, createRow, updateRow, deleteRow } from '../data/common.js';
import { listMembers } from '../data/financial.js';
import { escapeHtml, formatDateID, formatDateTimeID, formatRupiah, toJakartaISO, toLocalInput, todayISO } from '../utils.js';
import { uploadFile, removeFiles, openFile, fileDisplayName, ACCEPT } from '../data/storage.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, confirmDialog, dbErrorMessage } from '../ui.js';

/* ---------- helper tampilan (dipakai modul) ---------- */
export const esc = escapeHtml;
export const opt = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
export const badge = (pair) => `<span class="badge text-bg-${pair[1]}">${escapeHtml(pair[0])}</span>`;
export const fmtDate = (d) => (d ? formatDateID(d, { weekday: undefined, month: 'short' }) : '—');
export const fmtDateTime = (iso) => formatDateTimeID(iso);
export const rupiah = (n) => (n == null || n === '' ? '—' : formatRupiah(Number(n)));
export const num = (n) => (n == null || n === '' ? '—' : new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Number(n)));
export const lines = (text) => escapeHtml(text ?? '').replace(/\n/g, '<br>');
export const sub = (...parts) => `<small class="text-muted">${escapeHtml(parts.filter(Boolean).join(' · '))}</small>`;
export const bar = (pct, ok = false) => `<div class="progress" role="progressbar" aria-valuenow="${pct ?? 0}" aria-valuemin="0" aria-valuemax="100" style="height:.5rem;min-width:5rem">
  <div class="progress-bar ${ok ? 'bg-success' : ''}" style="width:${pct ?? 0}%"></div></div><small>${num(pct ?? 0)}%</small>`;
export const labelOf = (map, key) => (map[key] ? badge(map[key]) : escapeHtml(key ?? '—'));
export const stat = (icon, label, value, note = '', col = 'col-6 col-lg-3') => `<div class="${col}"><div class="card stat-card h-100"><div class="card-body">
  <div class="stat-icon"><i class="bi ${icon}"></i></div><div class="stat-label">${escapeHtml(label)}</div>
  <div class="stat-value">${escapeHtml(String(value))}</div><div class="stat-note">${escapeHtml(note)}</div></div></div></div>`;
export const telHref = (phone) => `tel:${String(phone).replace(/[^\d+]/g, '')}`;
export const fileCell = (path) => (path ? `<button type="button" class="btn btn-sm btn-outline-secondary" data-file="${escapeHtml(path)}"><i class="bi bi-paperclip me-1"></i>Buka</button>` : '');
export const bad = (msg) => Object.assign(new Error('validasi'), { userMessage: msg });

/** Pasangan [label, warna] -> opsi select: { value: [label, color] } */
export const selectOptions = (map) => Object.entries(map).map(([value, pair]) => ({ value, label: Array.isArray(pair) ? pair[0] : pair }));

/* ---------- formulir ---------- */
// Kolom bersyarat: field.showWhen = { field, equals } hanya tampil bila field lain bernilai tertentu.
const showAttr = (f) => (f.showWhen ? ` data-show-field="${escapeHtml(f.showWhen.field)}" data-show-value="${escapeHtml(f.showWhen.equals)}"` : '');
const syncConditional = (form) => form.querySelectorAll('[data-show-field]').forEach((w) => {
  const on = form.elements[w.dataset.showField]?.value === w.dataset.showValue;
  w.classList.toggle('d-none', !on);
  w.querySelectorAll('input,select,textarea').forEach((el) => { el.disabled = !on; });
});

function fieldHtml(f, value, env) {
  const id = `f_${f.name}`;
  const v = value ?? f.default ?? '';
  const req = f.required ? ' required' : '';
  const feedback = f.required ? `<div class="invalid-feedback">${escapeHtml(f.label)} wajib diisi.</div>` : '';
  const help = (f.help || f.type === 'file') ? `<div class="form-text">${escapeHtml(f.help ?? 'PDF, JPG, PNG, atau WebP; maksimal 10 MB.')}</div>` : '';
  let control;
  switch (f.type) {
    case 'textarea':
      control = `<textarea class="form-control" id="${id}" name="${f.name}" rows="${f.rows ?? 3}" maxlength="${f.max ?? 2000}"${req}>${escapeHtml(v)}</textarea>`; break;
    case 'number':
      control = `<input class="form-control" id="${id}" name="${f.name}" type="number" step="${f.step ?? 'any'}"${f.min != null ? ` min="${f.min}"` : ''}${f.maxValue != null ? ` max="${f.maxValue}"` : ''} value="${escapeHtml(v)}"${req}>`; break;
    case 'date':
      control = `<input class="form-control" id="${id}" name="${f.name}" type="date" value="${escapeHtml(v)}"${req}>`; break;
    case 'datetime':
      control = `<input class="form-control" id="${id}" name="${f.name}" type="datetime-local" value="${escapeHtml(value ? toLocalInput(value) : f.default ?? '')}"${req}>`; break;
    case 'select':
    case 'member':
    case 'ref': {
      const items = f.type === 'member' ? env.members.map((m) => ({ value: m.user_id, label: m.full_name ?? 'Tanpa nama' }))
        : f.type === 'ref' ? env.opts[f.name] ?? [] : f.options;
      const blank = f.type === 'select' ? (f.nullable ? opt('', f.blankLabel ?? '—', !v) : '') : (f.required ? opt('', '— Pilih —', !v) : opt('', f.blankLabel ?? '— Tidak ada —', !v));
      control = `<select class="form-select" id="${id}" name="${f.name}"${req}>${blank}${items.map((o) => opt(o.value, o.label, String(o.value) === String(v))).join('')}</select>`; break;
    }
    case 'file':
      control = `<input class="form-control" id="${id}" name="${f.name}" type="file" accept="${ACCEPT}">
        ${value ? `<div class="form-check mt-2"><input class="form-check-input" type="checkbox" id="${id}__rm" name="${f.name}__remove"><label class="form-check-label" for="${id}__rm">Hapus berkas saat ini (${escapeHtml(fileDisplayName(value))})</label></div>` : ''}`;
      break;
    case 'checkbox':
      return `<div class="${f.col ?? 'col-12'}"${showAttr(f)}><div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="${id}" name="${f.name}"${value ?? f.default ? ' checked' : ''}>
        <label class="form-check-label" for="${id}">${escapeHtml(f.label)}</label></div>${help}</div>`;
    default:
      control = `<input class="form-control" id="${id}" name="${f.name}" type="${f.type ?? 'text'}" maxlength="${f.max ?? 200}" value="${escapeHtml(v)}"${f.placeholder ? ` placeholder="${escapeHtml(f.placeholder)}"` : ''}${req}>`;
  }
  return `<div class="${f.col ?? 'col-12'}"${showAttr(f)}><label class="form-label" for="${id}">${escapeHtml(f.label)}</label>${control}${feedback}${help}</div>`;
}

function readField(f, form) {
  const el = form.elements[f.name];
  if (f.type === 'checkbox') return el.checked;
  const raw = String(el.value ?? '');
  const t = f.type === 'textarea' || !f.type || ['text', 'url', 'email', 'tel'].includes(f.type) ? raw.trim() : raw;
  if (f.required && t === '') throw bad(`${f.label} wajib diisi.`);
  if (f.type === 'number') {
    if (t === '') return f.zeroIfEmpty ? 0 : null;
    const n = Number(t);
    if (Number.isNaN(n)) throw bad(`${f.label} harus berupa angka.`);
    return n;
  }
  if (f.type === 'datetime') return t ? toJakartaISO(t) : null;
  if (f.type === 'select' && !f.nullable) return t;
  return t === '' ? null : t;
}

/* ---------- seksi daftar ---------- */
/**
 * cfg: { table, source?, idKey?, order, fields, columns, noun, addLabel, empty:{icon,title,text},
 *        prepare?(rows, env), summary?(rows, env), loadOptions?(env), canEdit?(row, env),
 *        actions?: [{ action, icon, cls, label, when?(row), run(row, env) }], patchActions?, ownerField?, noAdd?, size? }
 * env : { members, userId, fixed, refresh, state }
 */
export async function mountSection(container, cfg, env) {
  const idKey = cfg.idKey ?? 'id';
  const guard = async (fn, okMsg) => { try { await fn(); if (okMsg) showToast(okMsg); await env.refresh(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); } };
  env.opts = cfg.loadOptions ? await cfg.loadOptions(env) : {};
  env.state ??= {};

  let rows = await listRows(cfg.source ?? cfg.table, { order: cfg.order, eq: env.fixed ?? {} });
  rows = rows.map((r) => ({ ...r, id: r[idKey] }));
  const ownerField = cfg.ownerField;
  const ownerSel = ownerField ? (env.state[`owner:${cfg.table}`] ?? 'all') : 'all';
  if (ownerField && ownerSel !== 'all') rows = rows.filter((r) => r[ownerField] === ownerSel);
  if (cfg.prepare) rows = cfg.prepare(rows, env);

  const memberName = (id) => env.members.find((m) => m.user_id === id)?.full_name ?? (id ? 'Anggota' : '—');
  env.memberName = memberName;
  const editable = (r) => (cfg.canEdit ? cfg.canEdit(r, env) : true);
  const btn = (action, id, icon, cls, label) => `<button class="btn btn-sm btn-outline-${cls}" type="button" data-action="${action}" data-id="${escapeHtml(id)}" title="${label}" aria-label="${label}"><i class="bi ${icon}"></i></button>`;
  const actions = cfg.actions ?? [];

  const owners = ownerField ? `<select class="form-select w-auto" data-owner aria-label="Pemilik">${opt('all', 'Semua pemilik', ownerSel === 'all')}${env.members.map((m) => opt(m.user_id, m.full_name ?? 'Tanpa nama', ownerSel === m.user_id)).join('')}</select>` : '<span></span>';
  container.innerHTML = `${cfg.intro ? `<div class="alert alert-info small"><i class="bi bi-info-circle me-1"></i>${escapeHtml(cfg.intro)}</div>` : ''}
    ${cfg.summary ? `<div class="row g-3 mb-3">${cfg.summary(rows, env)}</div>` : ''}
    <div class="d-flex flex-wrap gap-2 justify-content-between mb-3">${owners}
      ${cfg.noAdd ? '' : `<button class="btn btn-navy" type="button" data-add><i class="bi bi-plus-lg me-1"></i>${escapeHtml(cfg.addLabel ?? 'Tambah')}</button>`}</div>
    <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
      <thead><tr>${cfg.columns.map((c) => `<th${c.cls ? ` class="${c.cls}"` : ''}>${escapeHtml(c.label)}</th>`).join('')}<th class="text-end">Aksi</th></tr></thead><tbody>
      ${rows.map((r) => `<tr>${cfg.columns.map((c) => `<td${c.cls ? ` class="${c.cls}"` : ''}>${c.render(r, env)}</td>`).join('')}
        <td class="text-end text-nowrap">${actions.filter((a) => !a.when || a.when(r, env)).map((a) => btn(a.action, r.id, a.icon, a.cls, a.label)).join('')}${editable(r) ? btn('edit', r.id, 'bi-pencil', 'secondary', 'Ubah') + btn('delete', r.id, 'bi-trash', 'danger', 'Hapus') : ''}</td></tr>`).join('')}
      </tbody></table></div>` : emptyState({ icon: cfg.empty?.icon ?? 'bi-inbox', title: cfg.empty?.title ?? 'Belum ada data', text: cfg.empty?.text ?? '' })}</div></div>`;

  container.querySelectorAll('[data-file]').forEach((b) => b.addEventListener('click', async () => {
    try { await openFile(b.dataset.file); } catch (err) { showToast(dbErrorMessage(err), 'danger'); }
  }));
  container.querySelector('[data-owner]')?.addEventListener('change', (e) => { env.state[`owner:${cfg.table}`] = e.target.value; env.refresh(); });
  container.querySelector('[data-add]')?.addEventListener('click', () => openForm(null));

  container.querySelectorAll('tbody [data-action]').forEach((b) => b.addEventListener('click', async () => {
    const row = rows.find((r) => r.id === b.dataset.id);
    if (!row) return;
    if (b.dataset.action === 'edit') {
      try { openForm(cfg.source ? await getRow(cfg.table, row.id) : row); } catch (err) { showToast(dbErrorMessage(err), 'danger'); }
    } else if (b.dataset.action === 'delete') {
      if (await confirmDialog({ title: `Hapus ${cfg.noun ?? 'data'}?`, text: cfg.deleteNote ?? 'Tindakan ini tidak dapat dibatalkan.' })) await guard(async () => { await deleteRow(cfg.table, row.id); await removeFiles(cfg.fields.filter((f) => f.type === 'file').map((f) => row[f.name])); }, 'Data dihapus.');
    } else {
      const a = actions.find((x) => x.action === b.dataset.action);
      if (a) await a.run(row, { ...env, guard });
    }
  }));

  function openForm(row) {
    const fields = cfg.fields;
    const { form: modalForm } = formModal({
      title: row ? `Ubah ${cfg.noun ?? 'Data'}` : (cfg.addLabel ?? 'Tambah'), size: cfg.size ?? (fields.length > 6 ? 'modal-lg' : ''),
      bodyHtml: `<div class="row g-3">${fields.map((f) => fieldHtml(f, row ? row[f.name] : undefined, env)).join('')}</div>${cfg.formNote ? `<p class="small text-muted mt-3 mb-0">${escapeHtml(cfg.formNote)}</p>` : ''}`,
      onSubmit: async (form) => {
        const payload = {};
        fields.filter((f) => f.type !== 'file').forEach((f) => { payload[f.name] = readField(f, form); });
        if (cfg.validate) cfg.validate(payload, row);
        // Berkas: unggah dulu; bila penyimpanan baris gagal, berkas baru dibersihkan.
        const uploaded = []; const obsolete = [];
        try {
          for (const f of fields.filter((x) => x.type === 'file')) {
            const file = form.elements[f.name].files[0];
            const remove = form.elements[`${f.name}__remove`]?.checked;
            if (file) {
              const path = await uploadFile({ householdId: env.ctx?.membership?.household_id, area: f.area, userId: env.userId, file });
              uploaded.push(path); payload[f.name] = path;
              if (row?.[f.name]) obsolete.push(row[f.name]);
            } else if (remove && row?.[f.name]) { payload[f.name] = null; obsolete.push(row[f.name]); }
          }
          if (row) await updateRow(cfg.table, row.id, payload);
          else await createRow(cfg.table, { ...payload, ...(env.fixed ?? {}) });
        } catch (err) {
          await removeFiles(uploaded);
          throw err;
        }
        await removeFiles(obsolete);
        showToast(row ? 'Perubahan disimpan.' : 'Data ditambahkan.');
        await env.refresh();
      },
    });
    modalForm.addEventListener('change', () => syncConditional(modalForm));
    syncConditional(modalForm);
  }
  return rows;
}

/* ---------- halaman bertab ---------- */
/** tabs: [{ key, label, icon, cfg } | { key, label, icon, custom(body, env) }] */
export async function renderTabbedPage(root, ctx, { title, subtitle, tabs, intro }) {
  const state = { tab: tabs[0].key, open: null, ui: {} };
  root.innerHTML = `${pageHeader(title, subtitle)}${intro ? `<div class="alert alert-info small"><i class="bi bi-info-circle me-1"></i>${escapeHtml(intro)}</div>` : ''}
    <ul class="nav nav-pills fin-tabs mb-3" role="tablist">${tabs.map((t) => `<li class="nav-item"><button class="nav-link" type="button" data-tab="${t.key}"><i class="bi ${t.icon} me-1"></i>${escapeHtml(t.label)}</button></li>`).join('')}</ul>
    <div data-body></div>`;
  const body = root.querySelector('[data-body]');
  const env = { members: [], userId: ctx.user?.id, state: state.ui, ctx, page: state, refresh: () => show() };

  async function show() {
    root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
    body.innerHTML = loadingState();
    const tab = tabs.find((t) => t.key === state.tab);
    try {
      if (tab.custom) await tab.custom(body, env);
      else await mountSection(body, tab.cfg, env);
    } catch (error) {
      console.error(error);
      body.innerHTML = emptyState({ icon: 'bi-exclamation-octagon', title: 'Data tidak dapat dimuat', text: dbErrorMessage(error),
        actionHtml: '<button class="btn btn-navy" type="button" data-retry><i class="bi bi-arrow-clockwise me-1"></i>Coba lagi</button>' });
      body.querySelector('[data-retry]')?.addEventListener('click', show);
    }
  }
  root.querySelector('.nav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) { state.tab = b.dataset.tab; state.open = null; show(); }
  });
  try { env.members = await listMembers(); } catch { /* nama anggota opsional */ }
  await show();
}

export const today = todayISO;
