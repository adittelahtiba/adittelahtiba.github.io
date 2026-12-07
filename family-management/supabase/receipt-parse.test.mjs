// Uji parser struk (node tests/receipt-parse.test.mjs). Teks OCR nyata (Tesseract 'ind') + kasus tepi.
import assert from 'node:assert/strict';
import { parseReceipt, toNumber } from '../assets/js/receipt-ocr.js';
const T = '2026-12-07';
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok  ', name); };

t('toNumber: format Indonesia & Inggris', () => {
  assert.equal(toNumber('125.000'), 125000); assert.equal(toNumber('125,000'), 125000);
  assert.equal(toNumber('125.000,50'), 125000.5); assert.equal(toNumber('1,250.00'), 1250);
  assert.equal(toNumber('Rp 98.175'), 98175); assert.equal(toNumber('125000'), 125000); assert.equal(toNumber('4,50'), 4.5);
  assert.equal(toNumber('1.250.000'), 1250000);
});

const indomaret = `INDOMARET SUDIRMAN\n\nJL. Jend. Sudirman No. 12\n\nTelp 021-5551234\n\n05/12/2026 18:42 Kasir: Rina\nINDOMIE GORENG 3x 3.509 109.500\nAGUA 600ML 2x 4.090 8.009\nSUSU UHT COKLAT 6.500 6.500\nROTI TAWAR 16.000 16.000\nSUBTOTAL 41.000\n\nDISKON 1.000\n\nTOTAL 40.000\n\nTUNAI 50.000\n\nKEMBALI 10.000`;
t('Indomaret (OCR nyata): total 40.000, bukan tunai/subtotal/angka salah baca', () => {
  const r = parseReceipt(indomaret, { today: T });
  assert.equal(r.total, 40000); assert.equal(r.date, '2026-12-05'); assert.equal(r.merchant, 'INDOMARET SUDIRMAN');
  assert.ok(r.candidates.length >= 1 && r.candidates[0].value === 40000);
});
const resto = `WARUNG MAKAN SEDERHANA\nJl. Melati 5 Bandung\nMeja 7 03 Des 2026\nNasi Goreng Spesial 35.000\nEs Teh Manis 2x 12.000\nAyam Bakar 38.000\n\nSub Total 85.000\nService 56 4.250\n\nPPN 108 8.925\n\nGRAND TOTAL Rp 98.175\nBayar Tunai 100.000\nKembali 1.825`;
t('Restoran (OCR nyata): GRAND TOTAL 98.175, tanggal "03 Des 2026"', () => {
  const r = parseReceipt(resto, { today: T });
  assert.equal(r.total, 98175); assert.equal(r.date, '2026-12-03'); assert.equal(r.merchant, 'WARUNG MAKAN SEDERHANA');
});
t('angka total di baris berikutnya', () => {
  assert.equal(parseReceipt('TOKO ABC\nTOTAL\n125.000\nTUNAI 150.000', { today: T }).total, 125000);
});
t('tanpa kata total: angka terbesar non-tunai', () => {
  const r = parseReceipt('KEDAI KOPI\nKopi Susu 22.000\nRoti Bakar 18.000\nTunai 100.000', { today: T });
  assert.equal(r.total, 22000); assert.ok(r.candidates.some((c) => c.value === 18000));
});
t('format tanggal: yyyy-mm-dd, dd.mm.yy, bulan Inggris, tanggal tak valid/masa depan diabaikan', () => {
  assert.equal(parseReceipt('X\n2026-11-30 10:00\nTOTAL 5.000', { today: T }).date, '2026-11-30');
  assert.equal(parseReceipt('X\n30.11.26\nTOTAL 5.000', { today: T }).date, '2026-11-30');
  assert.equal(parseReceipt('X\n9 Dec 2026\nTOTAL 5.000', { today: T }).date, null);   // masa depan (> besok)
  assert.equal(parseReceipt('X\n31/02/2026\nTOTAL 5.000', { today: T }).date, null);   // 31 Feb tidak ada
  assert.equal(parseReceipt('X\n12 Okt 2026\nTOTAL 5.000', { today: T }).date, '2026-10-12');
});
t('struk kosong/sampah tidak melempar error', () => {
  const r = parseReceipt('', { today: T }); assert.equal(r.total, null); assert.equal(r.date, null); assert.equal(r.merchant, null);
  assert.equal(parseReceipt('@@ ## 12', { today: T }).total, null);
});
t('total ber-desimal & ribuan koma', () => { assert.equal(parseReceipt('MART\nTotal 1,250,000.00', { today: T }).total, 1250000); });
console.log(`\n${n} uji lulus`);
