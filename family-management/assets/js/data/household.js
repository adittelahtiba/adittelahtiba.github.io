// Data access modul Household.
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

export const tasks = crud('household_tasks');
/** Atomik di database: tandai selesai + buat tugas berikutnya jika berulang. */
export const completeTask = async (id) => unwrap(await supabase.rpc('complete_household_task', { p_task_id: id }));

export const assets = crud('assets');
export const maintenance = crud('maintenance_schedules');
export const groceryLists = crud('grocery_lists');
export const groceryItems = crud('grocery_items');

export const listGroceryItems = async (listId) =>
  unwrap(await supabase.from('grocery_items').select('*').eq('grocery_list_id', listId).order('is_purchased').order('created_at'));
export const listGrocerySummaries = async () =>
  unwrap(await supabase.from('v_grocery_list_summary').select('*').order('created_at', { ascending: false }));

/** Permintaan pembelian berstatus "dibeli" yang belum menjadi aset. */
export async function listPurchasedWithoutAsset() {
  const [requests, linked] = await Promise.all([
    supabase.from('purchase_requests').select('id, title, actual_price, purchased_at, category_id').eq('status', 'purchased').order('purchased_at', { ascending: false }),
    supabase.from('assets').select('purchase_request_id').not('purchase_request_id', 'is', null),
  ]);
  const taken = new Set(unwrap(linked).map((a) => a.purchase_request_id));
  return unwrap(requests).filter((r) => !taken.has(r.id));
}

/** Untuk kartu Dashboard: tugas terbuka dan terlambat. */
export async function getDashboardTasks(todayISO) {
  const base = () => supabase.from('household_tasks').select('id', { count: 'exact', head: true }).in('status', ['todo', 'in_progress']);
  const [open, overdue] = await Promise.all([base(), base().lt('due_date', todayISO)]);
  if (open.error) throw open.error;
  if (overdue.error) throw overdue.error;
  return { open: open.count ?? 0, overdue: overdue.count ?? 0 };
}
