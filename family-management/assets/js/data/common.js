// Akses data generik (tabel/view) untuk modul berbasis konfigurasi.
import { supabase } from '../supabase.js';

const unwrap = ({ data, error }) => {
  if (error) throw error;
  return data;
};

export async function listRows(source, { select = '*', order, eq = {} } = {}) {
  let q = supabase.from(source).select(select);
  Object.entries(eq).forEach(([k, v]) => { q = q.eq(k, v); });
  (order ?? []).forEach(([col, asc = true]) => { q = q.order(col, { ascending: asc }); });
  return unwrap(await q.limit(500));
}
export const getRow = async (table, id) => unwrap(await supabase.from(table).select('*').eq('id', id).single());
export const createRow = async (table, payload) => unwrap(await supabase.from(table).insert(payload).select().single());
export const updateRow = async (table, id, patch) => unwrap(await supabase.from(table).update(patch).eq('id', id).select().single());
export const deleteRow = async (table, id) => unwrap(await supabase.from(table).delete().eq('id', id));
export { supabase, unwrap };
