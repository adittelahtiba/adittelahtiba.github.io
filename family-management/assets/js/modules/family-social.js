// Modul Family & Social: kontak keluarga/teman, tanggal penting, kegiatan sosial (+ peserta).
import { renderTabbedPage, esc, opt, fmtDate, fmtDateTime, rupiah, sub, selectOptions, stat, labelOf, telHref } from './crud.js';
import { listRows, createRow, updateRow, deleteRow } from '../data/common.js';
import { formModal, showToast } from '../ui.js';
import { todayISO } from '../utils.js';

const DATE_TYPE = { birthday: ['Ulang tahun', 'primary'], anniversary: ['Pernikahan/Anniversary', 'danger'], family: ['Keluarga', 'success'], religious: ['Keagamaan', 'info'], other: ['Lainnya', 'secondary'] };
const SOCIAL_STATUS = { planned: ['Direncanakan', 'secondary'], done: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const PART_STATUS = { invited: 'Diundang', confirmed: 'Konfirmasi hadir', declined: 'Tidak hadir', attended: 'Hadir' };

const DAY = 86400000;
/** Hari menuju kejadian berikutnya (berulang tahunan → tahun berjalan/depan). Waktu Jakarta via todayISO. */
export function daysUntil(dateISO, yearly) {
  const t = Date.parse(`${todayISO()}T00:00:00Z`);
  const d = new Date(`${dateISO}T00:00:00Z`);
  if (!yearly) return Math.round((d.getTime() - t) / DAY);
  const mk = (y) => {
    const m = d.getUTCMonth(); const day = d.getUTCDate();
    // 29 Feb pada tahun non-kabisat dirayakan 28 Feb
    const dt = new Date(Date.UTC(y, m, day));
    return dt.getUTCMonth() !== m ? new Date(Date.UTC(y, m, 28)) : dt;
  };
  const y = new Date(t).getUTCFullYear();
  let next = mk(y);
  if (next.getTime() < t) next = mk(y + 1);
  return Math.round((next.getTime() - t) / DAY);
}
const countdown = (n) => (n === 0 ? '<span class="badge text-bg-danger">Hari ini</span>' : n > 0 ? `<span class="badge text-bg-${n <= 7 ? 'warning' : 'light'}">${n} hari lagi</span>` : '<span class="badge text-bg-secondary">Lewat</span>');

const contactOptions = async () => ({ contact_id: (await listRows('family_contacts', { order: [['name', true]] })).map((c) => ({ value: c.id, label: c.name })) });

async function openParticipants(activity, env) {
  const [contacts, current] = await Promise.all([listRows('family_contacts', { order: [['name', true]] }), listRows('social_activity_contacts', { eq: { social_activity_id: activity.id } })]);
  const byContact = new Map(current.map((p) => [p.contact_id, p]));
  formModal({
    title: `Peserta — ${activity.title}`, submitLabel: 'Simpan Peserta',
    bodyHtml: contacts.length ? `<div class="vstack gap-2">${contacts.map((c) => `<div class="d-flex justify-content-between align-items-center gap-2">
      <label class="mb-0" for="p_${c.id}">${esc(c.name)}${c.relationship ? ` <small class="text-muted">(${esc(c.relationship)})</small>` : ''}</label>
      <select class="form-select w-auto" id="p_${c.id}" data-contact="${c.id}">${opt('', '— Tidak ikut —', !byContact.has(c.id))}${Object.entries(PART_STATUS).map(([k, v]) => opt(k, v, byContact.get(c.id)?.participation_status === k)).join('')}</select></div>`).join('')}</div>`
      : '<p class="text-muted mb-0">Belum ada kontak. Tambahkan dulu di tab Kontak.</p>',
    onSubmit: async (form) => {
      for (const sel of form.querySelectorAll('select[data-contact]')) {
        const existing = byContact.get(sel.dataset.contact);
        if (!sel.value && existing) await deleteRow('social_activity_contacts', existing.id);
        else if (sel.value && !existing) await createRow('social_activity_contacts', { social_activity_id: activity.id, contact_id: sel.dataset.contact, participation_status: sel.value });
        else if (sel.value && existing.participation_status !== sel.value) await updateRow('social_activity_contacts', existing.id, { participation_status: sel.value });
      }
      showToast('Peserta disimpan.');
      await env.refresh();
    },
  });
}

export const renderFamilySocial = (root, ctx) => renderTabbedPage(root, ctx, {
  title: 'Family & Social', subtitle: 'Keluarga besar, teman, tanggal penting, dan kegiatan sosial.',
  tabs: [
    { key: 'contacts', label: 'Kontak', icon: 'bi-person-lines-fill', cfg: {
      table: 'family_contacts', noun: 'kontak', addLabel: 'Kontak Baru', order: [['name', true]],
      empty: { icon: 'bi-person-lines-fill', title: 'Belum ada kontak', text: 'Simpan keluarga besar dan teman dekat beserta ulang tahunnya.' },
      fields: [{ name: 'name', label: 'Nama', required: true, max: 100 }, { name: 'relationship', label: 'Hubungan', placeholder: 'mis. Ibu mertua, Sahabat', col: 'col-sm-6', max: 60 },
        { name: 'birthday', label: 'Tanggal lahir', type: 'date', col: 'col-sm-6' }, { name: 'phone', label: 'Telepon', type: 'tel', max: 30, col: 'col-sm-6' },
        { name: 'email', label: 'Email', type: 'email', max: 120, col: 'col-sm-6' }, { name: 'address', label: 'Alamat', type: 'textarea', rows: 2, max: 300 }, { name: 'notes', label: 'Catatan', max: 300 }],
      columns: [{ label: 'Nama', render: (r) => `<div class="fw-bold">${esc(r.name)}</div>${sub(r.relationship, r.notes)}` },
        { label: 'Telepon', render: (r) => (r.phone ? `<a href="${esc(telHref(r.phone))}"><i class="bi bi-telephone me-1"></i>${esc(r.phone)}</a>` : '—') },
        { label: 'Email', render: (r) => esc(r.email ?? '—') }, { label: 'Lahir', render: (r) => esc(fmtDate(r.birthday)) }],
    } },
    { key: 'dates', label: 'Tanggal Penting', icon: 'bi-calendar-heart', cfg: {
      table: 'important_dates', noun: 'tanggal penting', addLabel: 'Tanggal Penting Baru', order: [['date', true]], loadOptions: contactOptions,
      empty: { icon: 'bi-calendar-heart', title: 'Belum ada tanggal penting', text: 'Catat ulang tahun, hari pernikahan, atau tanggal penting keluarga.' },
      prepare: (rows) => rows.map((r) => ({ ...r, _days: daysUntil(r.date, r.recurring_yearly) })).sort((a, b) => (a._days < 0) - (b._days < 0) || Math.abs(a._days) - Math.abs(b._days)),
      summary: (rows) => stat('bi-bell', 'Dalam 30 Hari', rows.filter((r) => r._days >= 0 && r._days <= 30).length, 'Tanggal penting mendatang')
        + stat('bi-arrow-repeat', 'Berulang Tahunan', rows.filter((r) => r.recurring_yearly).length),
      fields: [{ name: 'title', label: 'Judul', required: true, max: 120 }, { name: 'date', label: 'Tanggal', type: 'date', required: true, col: 'col-sm-6' },
        { name: 'date_type', label: 'Jenis', type: 'select', options: selectOptions(DATE_TYPE), default: 'birthday', col: 'col-sm-6' },
        { name: 'contact_id', label: 'Terkait kontak', type: 'ref', col: 'col-sm-6' },
        { name: 'recurring_yearly', label: 'Berulang setiap tahun', type: 'checkbox', default: true, col: 'col-sm-6' }, { name: 'notes', label: 'Catatan', max: 300 }],
      columns: [{ label: 'Tanggal', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.date)) }, { label: 'Judul', render: (r, env) => `<div class="fw-bold">${esc(r.title)}</div>${sub(env.opts.contact_id?.find((o) => o.value === r.contact_id)?.label, r.notes)}` },
        { label: 'Jenis', render: (r) => labelOf(DATE_TYPE, r.date_type) }, { label: 'Berikutnya', render: (r) => (r._days != null ? countdown(r._days) : '') }],
    } },
    { key: 'activities', label: 'Kegiatan Sosial', icon: 'bi-people', cfg: {
      table: 'social_activities', noun: 'kegiatan', addLabel: 'Kegiatan Baru', order: [['event_date', false]], size: 'modal-lg',
      empty: { icon: 'bi-people', title: 'Belum ada kegiatan', text: 'Rencanakan silaturahmi, arisan, atau kondangan beserta anggarannya.' },
      summary: (rows) => stat('bi-calendar-event', 'Direncanakan', rows.filter((r) => r.status === 'planned').length)
        + stat('bi-cash-coin', 'Estimasi Anggaran', rupiah(rows.filter((r) => r.status === 'planned').reduce((s, r) => s + Number(r.estimated_budget ?? 0), 0)), 'Kegiatan direncanakan')
        + stat('bi-receipt', 'Biaya Aktual', rupiah(rows.filter((r) => r.status === 'done').reduce((s, r) => s + Number(r.actual_cost ?? 0), 0)), 'Kegiatan selesai'),
      actions: [
        { action: 'people', icon: 'bi-people', cls: 'primary', label: 'Peserta', run: (r, env) => openParticipants(r, env) },
        { action: 'done', icon: 'bi-check2-circle', cls: 'success', label: 'Tandai selesai', when: (r) => r.status === 'planned', run: (r, env) => env.guard(() => updateRow('social_activities', r.id, { status: 'done' }), 'Kegiatan selesai.') },
      ],
      fields: [{ name: 'title', label: 'Kegiatan', required: true, max: 120 }, { name: 'activity_type', label: 'Jenis', placeholder: 'Arisan, Kondangan, Silaturahmi', col: 'col-sm-6', max: 60 },
        { name: 'event_date', label: 'Waktu', type: 'datetime', col: 'col-sm-6' }, { name: 'location', label: 'Lokasi', col: 'col-sm-6' },
        { name: 'status', label: 'Status', type: 'select', options: selectOptions(SOCIAL_STATUS), default: 'planned', col: 'col-sm-6' },
        { name: 'estimated_budget', label: 'Estimasi anggaran (Rp)', type: 'number', min: 0, col: 'col-sm-6' }, { name: 'actual_cost', label: 'Biaya aktual (Rp)', type: 'number', min: 0, col: 'col-sm-6' },
        { name: 'notes', label: 'Catatan', max: 300 }],
      columns: [{ label: 'Waktu', cls: 'text-nowrap', render: (r) => esc(r.event_date ? fmtDateTime(r.event_date) : '—') },
        { label: 'Kegiatan', render: (r) => `<div class="fw-bold">${esc(r.title)}</div>${sub(r.activity_type, r.location, r.notes)}` },
        { label: 'Anggaran', render: (r) => `${esc(rupiah(r.estimated_budget))}${r.actual_cost != null ? `<br><small class="text-muted">aktual ${esc(rupiah(r.actual_cost))}</small>` : ''}` },
        { label: 'Status', render: (r) => labelOf(SOCIAL_STATUS, r.status) }],
    } },
  ],
});
