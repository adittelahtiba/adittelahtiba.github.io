// Modul Parenting: rencana, aktivitas, dan (opsional) data anak + catatan perkembangan.
import { renderTabbedPage, mountSection, fileCell, esc, fmtDate, rupiah, sub, selectOptions, labelOf, stat, lines } from './crud.js';
import { listRows } from '../data/common.js';
import { updateRow } from '../data/common.js';
import { todayISO } from '../utils.js';

const PRIORITY = { high: ['Tinggi', 'danger'], medium: ['Sedang', 'info'], low: ['Rendah', 'secondary'] };
const PLAN_STATUS = { idea: ['Ide', 'secondary'], planned: ['Direncanakan', 'info'], in_progress: ['Berjalan', 'primary'], done: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const ACT_STATUS = { planned: ['Direncanakan', 'secondary'], done: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };

function age(birth) {
  if (!birth) return '—';
  const t = new Date(`${todayISO()}T00:00:00Z`); const b = new Date(`${birth}T00:00:00Z`);
  if (b > t) return 'belum lahir';
  let months = (t.getUTCFullYear() - b.getUTCFullYear()) * 12 + t.getUTCMonth() - b.getUTCMonth();
  if (t.getUTCDate() < b.getUTCDate()) months -= 1;
  return months < 24 ? `${months} bulan` : `${Math.floor(months / 12)} tahun`;
}

export const renderParenting = (root, ctx) => renderTabbedPage(root, ctx, {
  title: 'Parenting', subtitle: 'Persiapan dan perencanaan parenting. Tab Anak bersifat opsional dan baru dipakai bila dibutuhkan.',
  tabs: [
    { key: 'plans', label: 'Rencana', icon: 'bi-journal-check', cfg: {
      table: 'parenting_plans', noun: 'rencana', addLabel: 'Rencana Baru', order: [['target_date', true], ['created_at', false]],
      empty: { icon: 'bi-journal-check', title: 'Belum ada rencana', text: 'Catat persiapan: dana, pendidikan, kesehatan, atau ilmu parenting yang ingin dipelajari.' },
      summary: (rows) => stat('bi-list-check', 'Rencana Aktif', rows.filter((r) => !['done', 'cancelled'].includes(r.status)).length)
        + stat('bi-cash-coin', 'Estimasi Anggaran', rupiah(rows.filter((r) => !['done', 'cancelled'].includes(r.status)).reduce((s, r) => s + Number(r.estimated_budget ?? 0), 0)), 'Rencana aktif'),
      fields: [{ name: 'title', label: 'Rencana', required: true, max: 140 }, { name: 'category', label: 'Kategori', placeholder: 'Dana, Pendidikan, Kesehatan', col: 'col-sm-6', max: 60 },
        { name: 'target_date', label: 'Target tanggal', type: 'date', col: 'col-sm-6' },
        { name: 'priority', label: 'Prioritas', type: 'select', options: selectOptions(PRIORITY), default: 'medium', col: 'col-sm-4' },
        { name: 'status', label: 'Status', type: 'select', options: selectOptions(PLAN_STATUS), default: 'idea', col: 'col-sm-4' },
        { name: 'estimated_budget', label: 'Estimasi anggaran (Rp)', type: 'number', min: 0, col: 'col-sm-4' }, { name: 'description', label: 'Deskripsi', type: 'textarea', max: 800 }],
      deleteNote: 'Aktivitas terkait tidak ikut terhapus (hanya terlepas dari rencana).',
      columns: [{ label: 'Rencana', render: (r) => `<div class="fw-bold">${esc(r.title)}</div>${sub(r.category, r.description)}` }, { label: 'Target', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.target_date)) },
        { label: 'Anggaran', render: (r) => esc(rupiah(r.estimated_budget)) }, { label: 'Prioritas', render: (r) => labelOf(PRIORITY, r.priority) }, { label: 'Status', render: (r) => labelOf(PLAN_STATUS, r.status) }],
    } },
    { key: 'activities', label: 'Aktivitas', icon: 'bi-calendar-check', cfg: {
      table: 'parenting_activities', noun: 'aktivitas', addLabel: 'Aktivitas Baru', order: [['activity_date', false], ['created_at', false]],
      loadOptions: async () => ({ parenting_plan_id: (await listRows('parenting_plans', { order: [['title', true]] })).map((p) => ({ value: p.id, label: p.title })) }),
      empty: { icon: 'bi-calendar-check', title: 'Belum ada aktivitas', text: 'Catat kelas parenting, konsultasi, atau kegiatan persiapan lainnya.' },
      actions: [{ action: 'done', icon: 'bi-check2-circle', cls: 'success', label: 'Tandai selesai', when: (r) => r.status === 'planned', run: (r, env) => env.guard(() => updateRow('parenting_activities', r.id, { status: 'done' }), 'Aktivitas selesai.') }],
      fields: [{ name: 'title', label: 'Aktivitas', required: true, max: 140 }, { name: 'activity_date', label: 'Tanggal', type: 'date', col: 'col-sm-6' }, { name: 'category', label: 'Kategori', max: 60, col: 'col-sm-6' },
        { name: 'parenting_plan_id', label: 'Bagian dari rencana', type: 'ref', col: 'col-sm-6' }, { name: 'status', label: 'Status', type: 'select', options: selectOptions(ACT_STATUS), default: 'planned', col: 'col-sm-6' },
        { name: 'notes', label: 'Catatan', max: 300 }],
      columns: [{ label: 'Tanggal', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.activity_date)) },
        { label: 'Aktivitas', render: (r, env) => `<div class="fw-bold">${esc(r.title)}</div>${sub(r.category, env.opts.parenting_plan_id?.find((o) => o.value === r.parenting_plan_id)?.label, r.notes)}` },
        { label: 'Status', render: (r) => labelOf(ACT_STATUS, r.status) }],
    } },
    { key: 'children', label: 'Anak', icon: 'bi-balloon-heart', custom: async (body, env) => {
      const open = env.page.open;
      if (!open) {
        await mountSection(body, {
          table: 'children', noun: 'data anak', addLabel: 'Tambah Anak', order: [['birth_date', true]],
          intro: 'Data anak bersifat sensitif: hanya anggota household ini yang dapat melihatnya. Hindari mengisi data yang tidak perlu.',
          empty: { icon: 'bi-balloon-heart', title: 'Belum ada data anak', text: 'Tab ini opsional. Tambahkan saat dibutuhkan.' },
          deleteNote: 'Seluruh catatan perkembangan anak ini ikut terhapus.',
          actions: [{ action: 'open', icon: 'bi-box-arrow-in-right', cls: 'success', label: 'Buka perkembangan', run: (r) => { env.page.open = r; env.refresh(); } }],
          fields: [{ name: 'name', label: 'Nama', required: true, max: 100 }, { name: 'birth_date', label: 'Tanggal lahir', type: 'date' }, { name: 'notes', label: 'Catatan', type: 'textarea', max: 500 }],
          columns: [{ label: 'Nama', render: (r) => `<div class="fw-bold">${esc(r.name)}</div>${sub(r.notes)}` }, { label: 'Lahir', render: (r) => esc(fmtDate(r.birth_date)) }, { label: 'Usia', render: (r) => esc(age(r.birth_date)) }],
        }, { ...env });
        return;
      }
      body.innerHTML = `<button class="btn btn-outline-secondary mb-3" type="button" data-back><i class="bi bi-arrow-left me-1"></i>Semua anak</button>
        <div class="card mb-3"><div class="card-body"><h2 class="h4 mb-1">${esc(open.name)}</h2><div class="text-muted">${esc(age(open.birth_date))}${open.birth_date ? ` · lahir ${esc(fmtDate(open.birth_date))}` : ''}</div></div></div>
        <div data-sub></div>`;
      body.querySelector('[data-back]').addEventListener('click', () => { env.page.open = null; env.refresh(); });
      await mountSection(body.querySelector('[data-sub]'), {
        table: 'child_development_records', noun: 'catatan perkembangan', addLabel: 'Catatan Perkembangan', order: [['record_date', false]],
        empty: { icon: 'bi-clipboard2-pulse', title: 'Belum ada catatan perkembangan', text: 'Catat tonggak perkembangan, imunisasi, atau kejadian penting.' },
        fields: [{ name: 'title', label: 'Judul', required: true, max: 140 }, { name: 'record_date', label: 'Tanggal', type: 'date', required: true, default: todayISO(), col: 'col-sm-6' },
          { name: 'category', label: 'Kategori', placeholder: 'Imunisasi, Motorik, Bahasa', max: 60, col: 'col-sm-6' }, { name: 'description', label: 'Keterangan', type: 'textarea', max: 2000 }, { name: 'document_path', label: 'Dokumen (opsional)', type: 'file', area: 'children' }],
        columns: [{ label: 'Tanggal', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.record_date)) }, { label: 'Catatan', render: (r) => `<div class="fw-bold">${esc(r.title)}</div>${sub(r.category)}<div class="small">${lines(r.description)}</div>` }, { label: 'Dokumen', render: (r) => fileCell(r.document_path) }],
      }, { ...env, fixed: { child_id: open.id } });
    } },
  ],
});
