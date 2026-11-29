// Modul Career & Personal Development. Setiap catatan punya pemilik; terlihat oleh pasangan.
import { renderTabbedPage, esc, fmtDate, sub, selectOptions, labelOf, bar, stat } from './crud.js';
import { updateRow } from '../data/common.js';

const PRIORITY = { high: ['Tinggi', 'danger'], medium: ['Sedang', 'info'], low: ['Rendah', 'secondary'] };
const GOAL_STATUS = { active: ['Berjalan', 'primary'], completed: ['Tercapai', 'success'], paused: ['Dijeda', 'warning'], cancelled: ['Dibatalkan', 'dark'] };
const LEARN_TYPE = { course: 'Kursus', book: 'Buku', workshop: 'Workshop', certification: 'Sertifikasi', mentoring: 'Mentoring', other: 'Lainnya' };
const LEARN_STATUS = { planned: ['Direncanakan', 'secondary'], in_progress: ['Berjalan', 'primary'], completed: ['Selesai', 'success'], dropped: ['Berhenti', 'dark'] };
const LEVEL = { beginner: ['Pemula', 'secondary'], intermediate: ['Menengah', 'info'], advanced: ['Mahir', 'primary'], expert: ['Ahli', 'success'] };
const EMPLOY = { full_time: 'Penuh waktu', part_time: 'Paruh waktu', contract: 'Kontrak', freelance: 'Freelance', internship: 'Magang', self_employed: 'Wirausaha' };

const ownerField = { name: 'user_id', label: 'Pemilik', type: 'member', required: true };
const ownerCol = { label: 'Pemilik', render: (r, env) => esc(env.memberName(r.user_id)) };
const progressField = { name: 'progress_percentage', label: 'Progres (%)', type: 'number', min: 0, maxValue: 100, step: 1, default: 0, zeroIfEmpty: true, col: 'col-sm-4' };
const withDefaultOwner = (cfg) => ({ ...cfg, ownerField: 'user_id' });
const sortBase = [['created_at', false]];

export const renderCareer = (root, ctx) => {
  // Default pemilik = akun yang sedang login.
  const ownerDefault = { ...ownerField, default: ctx.user?.id, col: 'col-sm-6' };
  const rangeCheck = (p) => { if (p.start_date && p.end_date && p.end_date < p.start_date) throw Object.assign(new Error('v'), { userMessage: 'Tanggal selesai tidak boleh sebelum tanggal mulai.' }); };
  return renderTabbedPage(root, ctx, {
    title: 'Career', subtitle: 'Target karier, pembelajaran, keahlian, dan riwayat kerja. Gaji tidak dicatat di sini (gunakan Financial).',
    tabs: [
      { key: 'goals', label: 'Target Karier', icon: 'bi-bullseye', cfg: withDefaultOwner({
        table: 'career_goals', noun: 'target', addLabel: 'Target Baru', order: [['target_date', true], ...sortBase],
        empty: { icon: 'bi-bullseye', title: 'Belum ada target karier', text: 'Tuliskan target karier atau pengembangan diri masing-masing.' },
        summary: (rows) => stat('bi-flag', 'Berjalan', rows.filter((r) => r.status === 'active').length) + stat('bi-trophy', 'Tercapai', rows.filter((r) => r.status === 'completed').length),
        fields: [{ name: 'title', label: 'Target', required: true, max: 140 }, ownerDefault, { name: 'goal_category', label: 'Kategori', placeholder: 'Jabatan, Skill, Bisnis', col: 'col-sm-6', max: 60 },
          { name: 'priority', label: 'Prioritas', type: 'select', options: selectOptions(PRIORITY), default: 'medium', col: 'col-sm-4' },
          { name: 'status', label: 'Status', type: 'select', options: selectOptions(GOAL_STATUS), default: 'active', col: 'col-sm-4' }, progressField,
          { name: 'target_date', label: 'Target tanggal', type: 'date', col: 'col-sm-6' }, { name: 'description', label: 'Deskripsi', type: 'textarea', max: 800 }],
        formNote: 'Progres 100% otomatis menandai target berjalan sebagai Tercapai.',
        columns: [{ label: 'Target', render: (r) => `<div class="fw-bold">${esc(r.title)}</div>${sub(r.goal_category, r.description)}` }, ownerCol,
          { label: 'Progres', render: (r) => bar(r.progress_percentage, r.status === 'completed') }, { label: 'Prioritas', render: (r) => labelOf(PRIORITY, r.priority) },
          { label: 'Status', render: (r) => labelOf(GOAL_STATUS, r.status) }, { label: 'Target', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.target_date)) }],
      }) },
      { key: 'learning', label: 'Pembelajaran', icon: 'bi-mortarboard', cfg: withDefaultOwner({
        table: 'learning_activities', noun: 'pembelajaran', addLabel: 'Pembelajaran Baru', order: sortBase, validate: rangeCheck, size: 'modal-lg',
        empty: { icon: 'bi-mortarboard', title: 'Belum ada pembelajaran', text: 'Catat kursus, buku, workshop, atau sertifikasi yang sedang/ingin diikuti.' },
        fields: [{ name: 'title', label: 'Judul', required: true, max: 140 }, ownerDefault, { name: 'learning_type', label: 'Jenis', type: 'select', options: selectOptions(LEARN_TYPE), default: 'course', col: 'col-sm-6' },
          { name: 'provider', label: 'Penyelenggara', col: 'col-sm-6' }, { name: 'status', label: 'Status', type: 'select', options: selectOptions(LEARN_STATUS), default: 'planned', col: 'col-sm-6' },
          { name: 'start_date', label: 'Mulai', type: 'date', col: 'col-sm-4' }, { name: 'end_date', label: 'Selesai', type: 'date', col: 'col-sm-4' }, progressField,
          { name: 'certificate_url', label: 'Tautan sertifikat', type: 'url', max: 300, placeholder: 'https://…', col: 'col-sm-8' }],
        columns: [{ label: 'Pembelajaran', render: (r) => `<div class="fw-bold">${esc(r.title)}</div>${sub(LEARN_TYPE[r.learning_type], r.provider)}` }, ownerCol,
          { label: 'Progres', render: (r) => bar(r.progress_percentage, r.status === 'completed') }, { label: 'Status', render: (r) => labelOf(LEARN_STATUS, r.status) },
          { label: 'Sertifikat', render: (r) => (/^https?:\/\//i.test(r.certificate_url ?? '') ? `<a href="${esc(r.certificate_url)}" target="_blank" rel="noopener noreferrer">Lihat</a>` : '—') }],
      }) },
      { key: 'skills', label: 'Keahlian', icon: 'bi-lightning-charge', cfg: withDefaultOwner({
        table: 'skills', noun: 'keahlian', addLabel: 'Keahlian Baru', order: [['name', true]],
        empty: { icon: 'bi-lightning-charge', title: 'Belum ada keahlian', text: 'Catat keahlian beserta tingkat penguasaannya.' },
        fields: [{ name: 'name', label: 'Keahlian', required: true, max: 100 }, ownerDefault, { name: 'category', label: 'Kategori', max: 60, col: 'col-sm-6' },
          { name: 'proficiency_level', label: 'Tingkat', type: 'select', options: selectOptions(LEVEL), default: 'beginner', col: 'col-sm-6' }, { name: 'notes', label: 'Catatan', max: 300 }],
        columns: [{ label: 'Keahlian', render: (r) => `<div class="fw-bold">${esc(r.name)}</div>${sub(r.category, r.notes)}` }, ownerCol, { label: 'Tingkat', render: (r) => labelOf(LEVEL, r.proficiency_level) }],
      }) },
      { key: 'records', label: 'Riwayat Kerja', icon: 'bi-briefcase', cfg: withDefaultOwner({
        table: 'career_records', noun: 'riwayat kerja', addLabel: 'Riwayat Baru', order: [['start_date', false]], validate: rangeCheck,
        empty: { icon: 'bi-briefcase', title: 'Belum ada riwayat kerja', text: 'Catat perusahaan, posisi, dan periode kerja. Gaji tidak dicatat.' },
        fields: [{ name: 'company_name', label: 'Perusahaan / usaha', required: true, max: 120 }, { name: 'position', label: 'Posisi', required: true, max: 120, col: 'col-sm-6' }, ownerDefault,
          { name: 'employment_type', label: 'Jenis', type: 'select', options: selectOptions(EMPLOY), default: 'full_time', col: 'col-sm-6' },
          { name: 'status', label: 'Status', type: 'select', options: [{ value: 'current', label: 'Saat ini' }, { value: 'past', label: 'Sebelumnya' }], default: 'current', col: 'col-sm-6' },
          { name: 'start_date', label: 'Mulai', type: 'date', required: true, col: 'col-sm-6' }, { name: 'end_date', label: 'Selesai', type: 'date', col: 'col-sm-6' }, { name: 'notes', label: 'Catatan', max: 300 }],
        columns: [{ label: 'Posisi', render: (r) => `<div class="fw-bold">${esc(r.position)}</div>${sub(r.company_name, EMPLOY[r.employment_type], r.notes)}` }, ownerCol,
          { label: 'Periode', render: (r) => `${esc(fmtDate(r.start_date))} – ${esc(r.end_date ? fmtDate(r.end_date) : 'sekarang')}` },
          { label: 'Status', render: (r) => (r.status === 'current' ? '<span class="badge text-bg-success">Saat ini</span>' : '<span class="badge text-bg-secondary">Sebelumnya</span>') }],
      }) },
    ],
  });
};
