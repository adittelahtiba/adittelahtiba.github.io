// Data access modul Risk Management.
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

// risk_score & risk_level dihitung database (generated column): jangan dikirim dari frontend.
export const risks = crud('risk_register');
export const mitigations = crud('risk_mitigations');
export const contacts = crud('emergency_contacts');
export const plans = crud('emergency_plans');

export const listRiskOverview = async () => unwrap(await supabase.from('v_risk_overview').select('*').order('risk_score', { ascending: false }).limit(500));
export const listMitigations = async (riskId) => unwrap(await supabase.from('risk_mitigations').select('*').eq('risk_id', riskId).order('created_at'));
export const listReviews = async (riskId) => unwrap(await supabase.from('risk_reviews').select('*').eq('risk_id', riskId).order('created_at', { ascending: false }));

/** Atomik di database: simpan skor lama, perbarui skor, catat riwayat. */
export const reviewRisk = async ({ riskId, likelihood, impact, notes, nextReviewDate }) =>
  unwrap(await supabase.rpc('review_risk', {
    p_risk_id: riskId, p_likelihood: likelihood, p_impact: impact, p_notes: notes ?? null, p_next_review_date: nextReviewDate ?? null,
  }));
