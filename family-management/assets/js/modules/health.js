// Modul Health: data PRIVAT per pemilik. Pasangan hanya melihat yang dibagikan eksplisit.
import { renderTabbedPage, fileCell, esc, badge, fmtDate, fmtDateTime, num, sub, selectOptions, stat, labelOf } from './crud.js';
import { updateRow } from '../data/common.js';
import { todayISO } from '../utils.js';

const SCHEDULE_TYPE = { checkup: ['Pemeriksaan', 'primary'], vaccination: ['Vaksinasi', 'success'], dental: ['Gigi', 'info'], lab: ['Laboratorium', 'secondary'], therapy: ['Terapi', 'warning'], other: ['Lainnya', 'dark'] };
const VISIT_STATUS = { scheduled: ['Terjadwal', 'primary'], done: ['Selesai', 'success'], cancelled: ['Dibatalkan', 'dark'] };
const RECORD_TYPE = { diagnosis: ['Diagnosis', 'danger'], lab_result: ['Hasil lab', 'info'], vaccination: ['Vaksinasi', 'success'], allergy: ['Alergi', 'warning'], procedure: ['Tindakan', 'primary'], other: ['Lainnya', 'secondary'] };

const mine = (r, env) => r.user_id === env.userId;
const owner = { label: 'Pemilik', render: (r, env) => `${esc(env.memberName(r.user_id))}${r.user_id !== env.userId ? ' <span class="badge text-bg-light">dibagikan</span>' : r.is_shared ? ' <span class="badge text-bg-info">dibagikan</span>' : ' <span class="badge text-bg-secondary">pribadi</span>'}` };
const shareField = { name: 'is_shared', label: 'Bagikan ke pasangan', type: 'checkbox', default: false, help: 'Jika dimatikan, hanya Anda yang dapat melihat catatan ini.' };
const doneAction = { action: 'done', icon: 'bi-check2-circle', cls: 'success', label: 'Tandai selesai', when: (r, env) => mine(r, env) && r.status === 'scheduled', run: (r, env) => env.guard(() => updateRow(r.__table, r.id, { status: 'done' }), 'Ditandai selesai.') };
const withTable = (table, a) => ({ ...a, run: (r, env) => env.guard(() => updateRow(table, r.id, { status: 'done' }), 'Ditandai selesai.') });

export const renderHealth = (root, ctx) => renderTabbedPage(root, ctx, {
  title: 'Health', subtitle: 'Aktivitas sehat, jadwal, janji temu, obat, dan catatan kesehatan.',
  intro: 'Data kesehatan bersifat pribadi: hanya Anda yang melihat catatan Anda, kecuali Anda menyalakan "Bagikan ke pasangan". Catatan pasangan yang dibagikan dapat dilihat tetapi tidak dapat diubah.',
  tabs: [
    { key: 'activities', label: 'Aktivitas', icon: 'bi-heart-pulse', cfg: {
      table: 'health_activities', noun: 'aktivitas', addLabel: 'Aktivitas Sehat', order: [['activity_date', false], ['created_at', false]], canEdit: mine,
      empty: { icon: 'bi-heart-pulse', title: 'Belum ada aktivitas', text: 'Catat olahraga, jalan kaki, atau kebiasaan sehat Anda.' },
      summary: (rows, env) => {
        const m = todayISO().slice(0, 7); const own = rows.filter((r) => r.user_id === env.userId && r.activity_date.startsWith(m));
        return stat('bi-activity', 'Aktivitas Bulan Ini', own.length) + stat('bi-stopwatch', 'Total Durasi', `${num(own.reduce((s, r) => s + (r.duration_minutes ?? 0), 0))} mnt`);
      },
      fields: [{ name: 'activity_type', label: 'Jenis aktivitas', required: true, placeholder: 'mis. Jalan kaki, Gym, Yoga' },
        { name: 'activity_date', label: 'Tanggal', type: 'date', required: true, default: todayISO(), col: 'col-sm-4' },
        { name: 'duration_minutes', label: 'Durasi (menit)', type: 'number', min: 0, step: 1, col: 'col-sm-4' },
        { name: 'quantity', label: 'Jumlah', type: 'number', min: 0, col: 'col-sm-2' }, { name: 'unit', label: 'Satuan', placeholder: 'km, kali', max: 20, col: 'col-sm-2' },
        { name: 'notes', label: 'Catatan', max: 300 }, shareField],
      columns: [{ label: 'Tanggal', render: (r) => esc(fmtDate(r.activity_date)) }, { label: 'Aktivitas', render: (r) => `<div class="fw-bold">${esc(r.activity_type)}</div>${sub(r.notes)}` },
        { label: 'Durasi', render: (r) => (r.duration_minutes != null ? `${num(r.duration_minutes)} mnt` : '—') },
        { label: 'Jumlah', render: (r) => (r.quantity != null ? `${num(r.quantity)} ${esc(r.unit ?? '')}` : '—') }, owner],
    } },
    { key: 'schedules', label: 'Jadwal', icon: 'bi-calendar2-heart', cfg: {
      table: 'health_schedules', noun: 'jadwal', addLabel: 'Jadwal Baru', order: [['scheduled_at', false]], canEdit: mine,
      actions: [withTable('health_schedules', doneAction)],
      empty: { icon: 'bi-calendar2-heart', title: 'Belum ada jadwal', text: 'Catat jadwal pemeriksaan, vaksinasi, atau cek rutin.' },
      fields: [{ name: 'title', label: 'Judul', required: true, max: 120 },
        { name: 'schedule_type', label: 'Jenis', type: 'select', options: selectOptions(SCHEDULE_TYPE), default: 'checkup', col: 'col-sm-6' },
        { name: 'status', label: 'Status', type: 'select', options: selectOptions(VISIT_STATUS), default: 'scheduled', col: 'col-sm-6' },
        { name: 'scheduled_at', label: 'Waktu', type: 'datetime', required: true, col: 'col-sm-6' }, { name: 'location', label: 'Lokasi', col: 'col-sm-6' },
        { name: 'notes', label: 'Catatan', max: 300 }, shareField],
      columns: [{ label: 'Waktu', cls: 'text-nowrap', render: (r) => esc(fmtDateTime(r.scheduled_at)) },
        { label: 'Jadwal', render: (r) => `<div class="fw-bold">${esc(r.title)}</div>${sub(r.location, r.notes)}` },
        { label: 'Jenis', render: (r) => labelOf(SCHEDULE_TYPE, r.schedule_type) }, { label: 'Status', render: (r) => labelOf(VISIT_STATUS, r.status) }, owner],
    } },
    { key: 'appointments', label: 'Janji Temu', icon: 'bi-hospital', cfg: {
      table: 'health_appointments', noun: 'janji temu', addLabel: 'Janji Temu Baru', order: [['appointment_date', false]], canEdit: mine,
      actions: [withTable('health_appointments', doneAction)],
      empty: { icon: 'bi-hospital', title: 'Belum ada janji temu', text: 'Catat janji dengan dokter atau fasilitas kesehatan.' },
      fields: [{ name: 'provider_name', label: 'Dokter / fasilitas', required: true, max: 120 }, { name: 'appointment_date', label: 'Waktu', type: 'datetime', required: true, col: 'col-sm-6' },
        { name: 'status', label: 'Status', type: 'select', options: selectOptions(VISIT_STATUS), default: 'scheduled', col: 'col-sm-6' },
        { name: 'purpose', label: 'Keperluan', max: 200 }, { name: 'notes', label: 'Catatan', max: 300 }, shareField],
      columns: [{ label: 'Waktu', cls: 'text-nowrap', render: (r) => esc(fmtDateTime(r.appointment_date)) },
        { label: 'Dokter / fasilitas', render: (r) => `<div class="fw-bold">${esc(r.provider_name)}</div>${sub(r.purpose, r.notes)}` },
        { label: 'Status', render: (r) => labelOf(VISIT_STATUS, r.status) }, owner],
    } },
    { key: 'medications', label: 'Obat', icon: 'bi-capsule', cfg: {
      table: 'medication_records', noun: 'obat', addLabel: 'Obat Baru', order: [['start_date', false], ['created_at', false]], canEdit: mine,
      empty: { icon: 'bi-capsule', title: 'Belum ada catatan obat', text: 'Catat obat atau suplemen beserta dosis dan frekuensinya.' },
      validate: (p) => { if (p.start_date && p.end_date && p.end_date < p.start_date) throw Object.assign(new Error('v'), { userMessage: 'Tanggal selesai tidak boleh sebelum tanggal mulai.' }); },
      fields: [{ name: 'name', label: 'Nama obat', required: true, max: 120 }, { name: 'dosage', label: 'Dosis', col: 'col-sm-6' }, { name: 'frequency', label: 'Frekuensi', placeholder: '2× sehari', col: 'col-sm-6' },
        { name: 'start_date', label: 'Mulai', type: 'date', col: 'col-sm-6' }, { name: 'end_date', label: 'Selesai', type: 'date', col: 'col-sm-6' },
        { name: 'notes', label: 'Catatan', max: 300 }, shareField],
      columns: [{ label: 'Obat', render: (r) => `<div class="fw-bold">${esc(r.name)}</div>${sub(r.dosage, r.frequency)}` },
        { label: 'Periode', render: (r) => `${esc(fmtDate(r.start_date))} – ${esc(r.end_date ? fmtDate(r.end_date) : 'berjalan')}` },
        { label: 'Catatan', render: (r) => esc(r.notes ?? '') }, owner],
    } },
    { key: 'records', label: 'Catatan Medis', icon: 'bi-file-earmark-medical', cfg: {
      table: 'health_records', noun: 'catatan', addLabel: 'Catatan Baru', order: [['record_date', false]], canEdit: mine,
      empty: { icon: 'bi-file-earmark-medical', title: 'Belum ada catatan medis', text: 'Simpan ringkasan diagnosis, hasil lab, alergi, atau tindakan (berkas opsional).' },
      fields: [{ name: 'title', label: 'Judul', required: true, max: 140 }, { name: 'record_type', label: 'Jenis', type: 'select', options: selectOptions(RECORD_TYPE), default: 'other', col: 'col-sm-6' },
        { name: 'record_date', label: 'Tanggal', type: 'date', required: true, default: todayISO(), col: 'col-sm-6' },
        { name: 'description', label: 'Keterangan', type: 'textarea', max: 2000 }, { name: 'document_path', label: 'Berkas (opsional)', type: 'file', area: 'health', help: 'Berkas hanya dapat dilihat pasangan bila catatan ini dibagikan. PDF/JPG/PNG/WebP, maks. 10 MB.' }, shareField],
      columns: [{ label: 'Tanggal', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.record_date)) }, { label: 'Catatan', render: (r) => `<div class="fw-bold">${esc(r.title)}</div>${sub(r.description)}` },
        { label: 'Jenis', render: (r) => labelOf(RECORD_TYPE, r.record_type) }, { label: 'Berkas', render: (r) => fileCell(r.document_path) }, owner],
    } },
  ],
});
