// Data access modul Family Meeting & Evaluation.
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

export const meetings = crud('family_meetings');
export const agendas = crud('meeting_agendas');
export const decisions = crud('meeting_decisions');
export const actions = crud('action_items');
export const checkins = crud('relationship_checkins');
export const reviews = crud('family_reviews');

export const listMeetingSummaries = async () => unwrap(await supabase.from('v_meeting_summary').select('*').order('meeting_date', { ascending: false }).limit(500));
export const listAgendas = async (meetingId) => unwrap(await supabase.from('meeting_agendas').select('*').eq('meeting_id', meetingId).order('sort_order').order('created_at'));
export const listDecisions = async (meetingId) => unwrap(await supabase.from('meeting_decisions').select('*').eq('meeting_id', meetingId).order('created_at'));
export const listActionsForMeeting = async (meetingId) => unwrap(await supabase.from('action_items').select('*').eq('meeting_id', meetingId).order('created_at'));
export const listCheckins = async () => unwrap(await supabase.from('relationship_checkins').select('*').order('checkin_date', { ascending: false }).order('created_at', { ascending: false }).limit(200));
