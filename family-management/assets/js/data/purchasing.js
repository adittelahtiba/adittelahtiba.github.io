// Data access modul Purchasing.
import { supabase } from '../supabase.js';

const unwrap = ({ data, error }) => {
  if (error) throw error;
  return data;
};

export const listRequests = async () =>
  unwrap(await supabase.from('purchase_requests').select('*').order('created_at', { ascending: false }).limit(500));
export const createRequest = async (payload) => unwrap(await supabase.from('purchase_requests').insert(payload).select().single());
export const updateRequest = async (id, patch) => unwrap(await supabase.from('purchase_requests').update(patch).eq('id', id).select().single());
export const deleteRequest = async (id) => unwrap(await supabase.from('purchase_requests').delete().eq('id', id));

/** Atomik di database: ubah status + (opsional) buat transaksi pengeluaran. */
export const markPurchased = async ({ requestId, actualPrice, purchaseDate, accountId = null, categoryId = null }) =>
  unwrap(
    await supabase.rpc('mark_purchase_purchased', {
      p_request_id: requestId,
      p_actual_price: actualPrice,
      p_purchase_date: purchaseDate,
      p_account_id: accountId,
      p_category_id: categoryId,
    }),
  );

export const listItems = async (requestId) =>
  unwrap(await supabase.from('purchase_items').select('*').eq('purchase_request_id', requestId).order('created_at'));
export const createItem = async (payload) => unwrap(await supabase.from('purchase_items').insert(payload).select().single());
export const deleteItem = async (id) => unwrap(await supabase.from('purchase_items').delete().eq('id', id));

export const listAlternatives = async (requestId) =>
  unwrap(await supabase.from('purchase_alternatives').select('*').eq('purchase_request_id', requestId).order('created_at'));
export const createAlternative = async (payload) => unwrap(await supabase.from('purchase_alternatives').insert(payload).select().single());
export const deleteAlternative = async (id) => unwrap(await supabase.from('purchase_alternatives').delete().eq('id', id));

/** Pilih satu alternatif (batalkan pilihan lama dulu karena hanya boleh satu). */
export async function selectAlternative(requestId, alternativeId) {
  unwrap(await supabase.from('purchase_alternatives').update({ is_selected: false }).eq('purchase_request_id', requestId).eq('is_selected', true));
  return unwrap(await supabase.from('purchase_alternatives').update({ is_selected: true }).eq('id', alternativeId).select().single());
}
