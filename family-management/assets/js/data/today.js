// Agregator "Hari Ini & Terlambat": semua hal bertenggat/terjadwal hari ini dari seluruh modul.
// Dua jenis sumber:
//  * deadline : tenggat ≤ hari ini dan belum selesai  → "Terlambat" bila sebelum hari ini
//  * today    : hanya yang terjadwal HARI INI (acara, rapat, janji...) — yang lewat tidak dianggap terlambat
// Tiap sumber di-query terpisah; kegagalan satu sumber tidak menggagalkan yang lain.
import { supabase } from '../supabase.js';
import { todayISO } from '../utils.js';
import { daysUntil } from '../modules/family-social.js';

const dayStart = (iso) => `${iso}T00:00:00+07:00`;
const nextDay = (iso) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

const deadline = (module, label, table, col, titleCol, statuses, extra = {}) => ({ kind: 'deadline', module, label, table, col, titleCol, statuses, statusCol: 'status', ...extra });
const todayOnly = (module, label, table, col, titleCol, statuses, extra = {}) => ({ kind: 'today', module, label, table, col, titleCol, statuses, statusCol: 'status', ...extra });

export const SOURCES = [
  deadline('household', 'Tugas rumah', 'household_tasks', 'due_date', 'title', ['todo', 'in_progress'], { timeCol: 'due_time' }),
  deadline('household', 'Perawatan', 'maintenance_schedules', 'scheduled_date', 'title', ['scheduled', 'in_progress'], { timeCol: 'scheduled_time' }),
  deadline('family-meeting', 'Tindak lanjut rapat', 'action_items', 'due_date', 'title', ['todo', 'in_progress']),
  deadline('risk', 'Mitigasi risiko', 'risk_mitigations', 'target_date', 'action_title', ['planned', 'in_progress']),
  deadline('risk', 'Tinjau risiko', 'risk_register', 'review_date', 'title', ['identified', 'mitigating', 'monitoring', 'accepted']),
  deadline('financial', 'Kewajiban', 'financial_obligations', 'due_date', 'name', ['active', 'overdue']),
  deadline('purchasing', 'Rencana beli', 'purchase_requests', 'preferred_purchase_date', 'title', ['approved', 'scheduled']),
  deadline('schedule', 'Milestone', 'future_milestones', 'target_date', 'title', ['planned', 'in_progress']),
  deadline('schedule', 'Target keluarga', 'family_goals', 'target_date', 'title', ['not_started', 'in_progress']),
  deadline('career', 'Target karier', 'career_goals', 'target_date', 'title', ['active']),
  deadline('career', 'Pembelajaran', 'learning_activities', 'end_date', 'title', ['planned', 'in_progress']),
  deadline('parenting', 'Rencana parenting', 'parenting_plans', 'target_date', 'title', ['planned', 'in_progress']),
  deadline('assets-future', 'Rencana masa depan', 'future_plans', 'target_date', 'title', ['planning', 'saving']),
  deadline('assets-future', 'Dokumen aset', 'asset_documents', 'expiry_date', 'document_name', null, { suffix: ' (kedaluwarsa)' }),
  todayOnly('spiritual', 'Ibadah', 'spiritual_activities', 'activity_date', 'activity_name', ['planned'], { dateType: 'date' }),
  todayOnly('parenting', 'Aktivitas parenting', 'parenting_activities', 'activity_date', 'title', ['planned'], { dateType: 'date' }),
  todayOnly('schedule', 'Agenda', 'family_events', 'start_at', 'title', ['planned', 'confirmed'], { dateType: 'ts' }),
  todayOnly('family-meeting', 'Rapat keluarga', 'family_meetings', 'meeting_date', 'title', ['planned'], { dateType: 'ts' }),
  todayOnly('family-social', 'Kegiatan sosial', 'social_activities', 'event_date', 'title', ['planned'], { dateType: 'ts' }),
  todayOnly('health', 'Jadwal kesehatan', 'health_schedules', 'scheduled_at', 'title', ['scheduled'], { dateType: 'ts' }),
  todayOnly('health', 'Janji temu', 'health_appointments', 'appointment_date', 'provider_name', ['scheduled'], { dateType: 'ts' }),
];

async function runSource(s, today) {
  let q = supabase.from(s.table).select(`id, ${s.titleCol}, ${s.col}${s.timeCol ? `, ${s.timeCol}` : ''}`);
  if (s.statuses) q = q.in(s.statusCol, s.statuses);
  if (s.kind === 'deadline') q = q.lte(s.col, today);
  else if (s.dateType === 'ts') q = q.gte(s.col, dayStart(today)).lt(s.col, dayStart(nextDay(today)));
  else q = q.eq(s.col, today);
  const { data, error } = await q.order(s.col, { ascending: true }).limit(50);
  if (error) throw error;
  return data.map((r) => ({
    module: s.module, label: s.label, title: `${r[s.titleCol]}${s.suffix ?? ''}`,
    date: s.dateType === 'ts' ? todayISO(new Date(r[s.col])) : r[s.col],
    at: s.dateType === 'ts' ? r[s.col] : (s.timeCol && r[s.timeCol] ? `${r[s.col]}T${String(r[s.timeCol]).slice(0, 8)}+07:00` : null),
  }));
}

/** @returns {{ overdue: object[], today: object[], failed: number }} */
export async function loadToday() {
  const today = todayISO();
  const results = await Promise.allSettled([
    ...SOURCES.map((s) => runSource(s, today)),
    // Rutinitas pribadi: dihitung dari jadwal (setiap N hari), hanya yang belum dicatat hari ini.
    runRoutines(today),
    // Tanggal penting (ulang tahun, dll.) dihitung di klien karena berulang tahunan.
    supabase.from('important_dates').select('id, title, date, recurring_yearly').then(({ data, error }) => {
      if (error) throw error;
      return data.filter((d) => daysUntil(d.date, d.recurring_yearly) === 0).map((d) => ({ module: 'family-social', label: 'Tanggal penting', title: d.title, date: today, at: null }));
    }),
  ]);
  const items = results.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value);
  const failed = results.filter((r) => r.status === 'rejected').length;
  if (failed) results.filter((r) => r.status === 'rejected').forEach((r) => console.error(r.reason));
  items.sort((a, b) => a.date.localeCompare(b.date) || String(a.at ?? '').localeCompare(String(b.at ?? '')));
  return { overdue: items.filter((i) => i.date < today), today: items.filter((i) => i.date === today), failed, todayISO: today };
}

const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export const routineOccursOn = (r, iso) => r.is_active !== false && iso >= r.start_date && (!r.end_date || iso <= r.end_date) && daysBetween(r.start_date, iso) % r.repeat_every_days === 0;

async function runRoutines(today) {
  const [rt, lg] = await Promise.all([
    supabase.from('routines').select('id, title, start_date, end_date, repeat_every_days, time_of_day, is_active').eq('is_active', true).lte('start_date', today),
    supabase.from('routine_logs').select('routine_id').eq('log_date', today),
  ]);
  if (rt.error) throw rt.error;
  if (lg.error) throw lg.error;
  const logged = new Set(lg.data.map((l) => l.routine_id));
  return rt.data.filter((r) => routineOccursOn(r, today) && !logged.has(r.id))
    .map((r) => ({ module: 'routines', label: 'Rutinitas', title: r.title, date: today, at: `${today}T${String(r.time_of_day).slice(0, 8)}+07:00` }));
}
