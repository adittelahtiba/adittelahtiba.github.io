// Data access modul Time & Schedule.
import { supabase } from '../supabase.js';

const unwrap = ({ data, error }) => {
  if (error) throw error;
  return data;
};
const crud = (table) => ({
  list: async (order = 'created_at', ascending = false) => unwrap(await supabase.from(table).select('*').order(order, { ascending }).limit(500)),
  create: async (payload) => unwrap(await supabase.from(table).insert(payload).select().single()),
  update: async (id, patch) => unwrap(await supabase.from(table).update(patch).eq('id', id).select().single()),
  remove: async (id) => unwrap(await supabase.from(table).delete().eq('id', id)),
});

export const events = crud('family_events');
export const goals = crud('family_goals');
export const milestones = crud('future_milestones');
export const participants = crud('event_participants');

export const listParticipants = async (eventId) =>
  unwrap(await supabase.from('event_participants').select('*').eq('event_id', eventId).order('created_at'));
export const listGoalProgress = async () => unwrap(await supabase.from('v_family_goal_progress').select('goal_id, progress_pct'));

/** Kartu Dashboard: jumlah agenda 7 hari ke depan + agenda berikutnya. */
export async function getDashboardEvents(now = new Date()) {
  const upcoming = () => supabase.from('family_events').select('id, title, start_at, is_all_day').in('status', ['planned', 'confirmed']).gte('start_at', now.toISOString());
  const weekEnd = new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
  const [next, week] = await Promise.all([
    upcoming().order('start_at').limit(1),
    supabase.from('family_events').select('id', { count: 'exact', head: true }).in('status', ['planned', 'confirmed']).gte('start_at', now.toISOString()).lt('start_at', weekEnd),
  ]);
  if (next.error) throw next.error;
  if (week.error) throw week.error;
  return { next: next.data[0] ?? null, weekCount: week.count ?? 0 };
}
