// Scan struk: OCR di browser (Tesseract.js) lalu ekstrak total, tanggal, dan nama toko.
// Gambar TIDAK diunggah dan TIDAK disimpan: diproses di perangkat, lalu dibuang dari memori.

/* ---------- parsing teks struk (fungsi murni, diuji terpisah) ---------- */
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
const NUM_RE = /\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/g;

// Menormalkan "125.000", "125,000", "125.000,50", "1,250.00", "125000" menjadi angka.
export function toNumber(raw) {
  let s = String(raw).replace(/[^\d.,]/g, '');
  if (!s) return NaN;
  const dots = (s.match(/\./g) ?? []).length; const commas = (s.match(/,/g) ?? []).length;
  if (dots && commas) {
    const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    s = s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.');
  } else if (dots + commas > 1) {
    s = s.replace(/[.,]/g, '');                       // beberapa pemisah sejenis => ribuan
  } else if (dots + commas === 1) {
    const sep = dots ? '.' : ','; const tail = s.split(sep)[1];
    s = tail.length === 3 ? s.replace(sep, '') : s.replace(sep, '.');   // 3 digit => ribuan, selain itu desimal
  }
  return Number(s);
}

const numbersIn = (line) => [...line.matchAll(NUM_RE)].map((m) => ({ text: m[0], value: toNumber(m[0]), index: m.index }))
  .filter((n) => Number.isFinite(n.value));

const TOTAL_RULES = [   // [pola, bobot]; bobot lebih besar = lebih meyakinkan
  [/grand\s*total|total\s*(?:bayar|belanja|tagihan|pembayaran|akhir|harga)|jumlah\s*(?:bayar|tagihan|total)|harus\s*dibayar|amount\s*due|total\s*due|net\s*total/i, 4],
  [/(?:^|[^a-z])total(?![a-z])/i, 3],
  [/jumlah(?![a-z])/i, 1],
];
const NOT_TOTAL = /sub\s*-?\s*total|total\s*(?:item|qty|barang|diskon|hemat|potongan)|diskon|potongan|kembali|kembalian|change|tunai|cash|debit|kredit|credit|dibayar|bayar\s*:|ppn|pajak|tax|service|servis|point|poin/i;
const CASHLIKE = /tunai|cash|kembali|change|debit|kredit|credit|dibayar|kartu|card|voucher|ovo|gopay|dana|shopee|qris/i;

/** Mengembalikan { total, candidates:[{value,label}], date, merchant }. today = 'YYYY-MM-DD' (opsional, untuk validasi tanggal). */
export function parseReceipt(text, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const scored = new Map();   // nilai -> skor
  const bump = (v, score) => { if (v >= 100 && v < 1e9) scored.set(v, Math.max(scored.get(v) ?? 0, score)); };

  lines.forEach((line, i) => {
    const rule = TOTAL_RULES.find(([re]) => re.test(line));
    if (!rule) return;
    // "SUBTOTAL"/"TOTAL ITEM" dll. tidak boleh dianggap total, kecuali memang "grand total"/"total bayar".
    if (NOT_TOTAL.test(line) && rule[1] < 4) return;
    let nums = numbersIn(line);
    if (!nums.length && lines[i + 1] && !NOT_TOTAL.test(lines[i + 1])) nums = numbersIn(lines[i + 1]);   // angka di baris berikutnya
    if (nums.length) bump(nums[nums.length - 1].value, rule[1] * 10 + 5);
  });
  // cadangan: angka terbesar di baris yang bukan tunai/kembalian
  const loose = [];
  lines.forEach((line) => { if (!CASHLIKE.test(line) && !/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(line)) numbersIn(line).forEach((n) => { if (n.value >= 1000 && n.value < 1e9) loose.push(n.value); }); });
  [...new Set(loose)].sort((a, b) => b - a).slice(0, 3).forEach((v) => { if (!scored.has(v)) scored.set(v, 1); });

  const ranked = [...scored.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const candidates = ranked.slice(0, 5).map(([value, score]) => ({ value, label: score >= 40 ? 'terdeteksi sebagai total' : score >= 30 ? 'baris "total"' : 'angka besar di struk' }));
  return { total: candidates[0]?.value ?? null, candidates, date: findDate(lines, today), merchant: findMerchant(lines) };
}

function findDate(lines, today) {
  const t = Date.parse(`${today}T00:00:00Z`);
  const valid = (d, m, y) => {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000) return null;
    const ms = Date.UTC(y, m - 1, d);
    if (new Date(ms).getUTCMonth() !== m - 1) return null;
    if (ms > t + 86400000 || ms < t - 5 * 366 * 86400000) return null;
    return new Date(ms).toISOString().slice(0, 10);
  };
  const joined = lines.join('\n');
  for (const m of joined.matchAll(/(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/g)) { const v = valid(+m[3], +m[2], +m[1]); if (v) return v; }
  for (const m of joined.matchAll(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/g)) { const v = valid(+m[1], +m[2], +m[3]); if (v) return v; }
  for (const m of joined.matchAll(/(\d{1,2})\s*([A-Za-z]{3,9})\.?\s*(\d{4}|\d{2})(?!\d)/g)) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()]; if (!mon) continue;
    const v = valid(+m[1], mon, +m[3]); if (v) return v;
  }
  return null;
}

function findMerchant(lines) {
  const skip = /struk|invoice|receipt|kasir|cashier|tel|telp|phone|npwp|jl\.|jalan|no\.|tanggal|date|table|meja|order|nota|www\.|http|@/i;
  for (const line of lines.slice(0, 6)) {
    const letters = (line.match(/[A-Za-z]/g) ?? []).length;
    if (letters >= 3 && letters / line.length > 0.5 && !skip.test(line)) {
      return line.replace(/[^A-Za-z0-9 &'.,-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    }
  }
  return null;
}

/* ---------- OCR di browser ---------- */
const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let loading = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = TESSERACT_URL; s.async = true;
    s.onload = () => resolve(window.Tesseract);
    s.onerror = () => { loading = null; reject(new Error('Tidak dapat memuat mesin OCR. Periksa koneksi internet lalu coba lagi.')); };
    document.head.appendChild(s);
  });
  return loading;
}

/** Perkecil & tingkatkan kontras agar OCR lebih cepat dan akurat; mengikuti orientasi EXIF foto. */
async function preprocess(file, maxSide = 1800) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)); const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const img = ctx.getImageData(0, 0, w, h); const d = img.data;
  let lo = 255; let hi = 0;
  for (let i = 0; i < d.length; i += 4) { const g = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = g; if (g < lo) lo = g; if (g > hi) hi = g; }
  const span = Math.max(hi - lo, 1);
  for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, ((d[i] - lo) / span) * 255)); d[i] = d[i + 1] = d[i + 2] = v; }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Memindai file gambar struk. onProgress(0..1, status). Mengembalikan hasil parseReceipt + teks mentah. */
export async function scanReceipt(file, onProgress = () => {}) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Pilih file gambar (foto struk).');
  if (file.size > 25 * 1024 * 1024) throw new Error('Gambar terlalu besar (maks 25 MB).');
  onProgress(0, 'Memuat mesin OCR…');
  const Tesseract = await loadTesseract();
  const canvas = await preprocess(file);
  const { data } = await Tesseract.recognize(canvas, 'ind', {
    logger: (m) => { if (m.status) onProgress(m.progress ?? 0, m.status === 'recognizing text' ? 'Membaca struk…' : 'Menyiapkan bahasa Indonesia…'); },
  });
  canvas.width = canvas.height = 0;   // lepaskan memori gambar
  return { ...parseReceipt(data.text), text: data.text };
}
