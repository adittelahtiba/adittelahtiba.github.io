// Unggah/baca berkas di Supabase Storage (bucket privat `household-files`).
// Keamanan ditegakkan RLS pada storage.objects (lihat migration 016); validasi di sini hanya untuk UX.
import { supabase } from '../supabase.js';

export const BUCKET = 'household-files';
export const MAX_BYTES = 10 * 1024 * 1024;
export const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
export const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';

const userError = (msg) => Object.assign(new Error('validasi'), { userMessage: msg });

export function validateFile(file) {
  if (!ALLOWED_TYPES.includes(file.type)) throw userError('Jenis berkas tidak didukung. Gunakan PDF, JPG, PNG, atau WebP.');
  if (file.size > MAX_BYTES) throw userError('Ukuran berkas maksimal 10 MB.');
  if (file.size === 0) throw userError('Berkas kosong.');
}

const safeName = (name) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-80) || 'berkas';

/** area: 'assets' | 'children' | 'health' (health disimpan di folder pemilik). Mengembalikan path di bucket. */
export async function uploadFile({ householdId, area, userId, file }) {
  validateFile(file);
  const folder = area === 'health' ? `${householdId}/health/${userId}` : `${householdId}/${area}`;
  const path = `${folder}/${crypto.randomUUID()}-${safeName(file.name)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}

/** Hapus berkas; kegagalan tidak menggagalkan alur utama. */
export async function removeFiles(paths) {
  const list = paths.filter(Boolean);
  if (!list.length) return;
  const { error } = await supabase.storage.from(BUCKET).remove(list);
  if (error) console.error('Gagal menghapus berkas', error);
}

export const fileDisplayName = (path) => String(path ?? '').split('/').pop().replace(/^[0-9a-f-]{36}-/, '');

/** Buka berkas lewat tautan bertanda tangan berumur pendek (2 menit). */
export async function openFile(path) {
  const win = window.open('about:blank', '_blank'); // dibuka sinkron agar tidak diblokir pop-up blocker
  try {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 120);
    if (error) throw error;
    if (win) { win.opener = null; win.location.href = data.signedUrl; } else location.href = data.signedUrl;
  } catch (err) {
    win?.close();
    throw err;
  }
}
