// Bantuan input nominal:
//  1) enableMoneyInputs(): menampilkan label rupiah real-time (mis. "Rp 1.500.000") DI ATAS setiap input angka
//     bernominal, termasuk di modal yang dibuat belakangan (MutationObserver pada <body>).
//     Input dianggap nominal bila labelnya memuat "(Rp)" atau memiliki atribut data-money.
//  2) allocationPanelHtml()/bindAllocationSlider(): slider 0–100% yang mengisi nominal sebagai persentase alokasi.
const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const formatIDR = (n) => idr.format(Number(n) || 0).replace(/ /g, ' ');

const isMoneyInput = (el) => {
  if (!(el instanceof HTMLInputElement) || el.type !== 'number' || el.dataset.moneyReady || 'noMoney' in el.dataset) return false;
  if ('money' in el.dataset) return true;
  return [...(el.labels ?? [])].some((l) => /\(Rp\)/i.test(l.textContent));
};

function enhance(input) {
  input.dataset.moneyReady = '1';
  const preview = document.createElement('div');
  preview.className = 'money-preview';
  preview.setAttribute('aria-live', 'polite');
  const update = () => {
    const raw = input.value.trim();
    const n = Number(raw);
    preview.textContent = raw === '' || Number.isNaN(n) ? formatIDR(0) : formatIDR(n);
    preview.classList.toggle('is-empty', raw === '' || Number.isNaN(n) || n === 0);
    preview.classList.toggle('is-negative', n < 0);
  };
  input.before(preview);
  input.addEventListener('input', update);
  input.addEventListener('change', update);
  update();
}

const scan = (node) => {
  if (node.nodeType !== 1) return;
  if (isMoneyInput(node)) enhance(node);
  node.querySelectorAll?.('input[type="number"]').forEach((el) => { if (isMoneyInput(el)) enhance(el); });
};

let started = false;
export function enableMoneyInputs() {
  if (started) return;
  started = true;
  scan(document.body);
  new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });
}

/* ---------- slider persentase alokasi ---------- */
export const allocationPanelHtml = () => `<div class="alloc-panel d-none mb-3" data-alloc-panel>
  <div class="d-flex justify-content-between small mb-1"><span>Alokasi: <strong data-alloc-total>—</strong></span><span>Sisa: <strong data-alloc-left>—</strong></span></div>
  <input type="range" class="form-range" min="0" max="100" step="1" value="0" data-alloc-range aria-label="Persentase dari alokasi">
  <div class="d-flex justify-content-between small"><span><strong data-alloc-pct>0</strong>% dari alokasi</span><span class="text-warning-emphasis d-none" data-alloc-warn><i class="bi bi-exclamation-triangle me-1"></i>Melebihi sisa alokasi</span></div>
</div>`;

/**
 * Menghubungkan slider ke input nominal. getAlloc() mengembalikan { total, left } atau null (panel disembunyikan).
 * Geser slider -> nominal = persen × alokasi; ketik nominal -> slider mengikuti (maks 100).
 * Panggil .refresh() setiap pilihan alokasi berubah.
 */
export function bindAllocationSlider({ amountInput, panel, getAlloc }) {
  const range = panel.querySelector('[data-alloc-range]');
  const q = (s) => panel.querySelector(s);
  function refresh() {
    const a = getAlloc();
    panel.classList.toggle('d-none', !a);
    if (!a) return;
    const amount = Number(amountInput.value) || 0;
    const pct = a.total > 0 ? (amount / a.total) * 100 : 0;
    q('[data-alloc-total]').textContent = formatIDR(a.total);
    q('[data-alloc-left]').textContent = formatIDR(a.left);
    range.value = String(Math.min(100, Math.round(pct)));
    q('[data-alloc-pct]').textContent = (Math.round(pct * 10) / 10).toLocaleString('id-ID');
    q('[data-alloc-warn]').classList.toggle('d-none', !(amount > a.left));
  }
  range.addEventListener('input', () => {
    const a = getAlloc();
    if (!a) return;
    amountInput.value = String(Math.round(a.total * Number(range.value)) / 100);
    amountInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  amountInput.addEventListener('input', refresh);
  return { refresh };
}
