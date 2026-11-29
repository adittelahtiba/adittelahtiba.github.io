// Data access modul Spiritual.
import { supabase } from '../supabase.js';

const unwrap = ({ data, error }) => {
  if (error) throw error;
  return data;
};

export const activities = {
  listByRange: async (start, next) =>
    unwrap(await supabase.from('spiritual_activities').select('*').gte('activity_date', start).lt('activity_date', next)
      .order('activity_date', { ascending: false }).order('created_at', { ascending: false }).limit(500)),
  create: async (payload) => unwrap(await supabase.from('spiritual_activities').insert(payload).select().single()),
  update: async (id, patch) => unwrap(await supabase.from('spiritual_activities').update(patch).eq('id', id).select().single()),
  remove: async (id) => unwrap(await supabase.from('spiritual_activities').delete().eq('id', id)),
};

// current_value & status dihitung database dari riwayat progres: jangan dikirim dari frontend.
export const goals = {
  list: async () => unwrap(await supabase.from('v_spiritual_goal_progress').select('*').order('goal_id').limit(200)),
  get: async (id) => unwrap(await supabase.from('spiritual_goals').select('*').eq('id', id).single()),
  create: async (payload) => unwrap(await supabase.from('spiritual_goals').insert(payload).select().single()),
  update: async (id, patch) => unwrap(await supabase.from('spiritual_goals').update(patch).eq('id', id).select().single()),
  remove: async (id) => unwrap(await supabase.from('spiritual_goals').delete().eq('id', id)),
};

export const progress = {
  list: async (goalId) => unwrap(await supabase.from('spiritual_goal_progress').select('*').eq('goal_id', goalId)
    .order('progress_date', { ascending: false }).order('created_at', { ascending: false }).limit(500)),
  add: async (payload) => unwrap(await supabase.from('spiritual_goal_progress').insert(payload).select().single()),
  remove: async (id) => unwrap(await supabase.from('spiritual_goal_progress').delete().eq('id', id)),
};
