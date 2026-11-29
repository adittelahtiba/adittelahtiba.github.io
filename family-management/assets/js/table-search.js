// Pencarian tabel generik: menambahkan kotak cari di atas setiap <table class="table"> pada halaman,
// termasuk tabel yang dirender ulang belakangan (MutationObserver). Penyaringan dilakukan di klien
// pada baris yang sedang ditampilkan. Tabel dengan paginasi server memakai atribut data-no-search
// dan menyediakan pencarian server sendiri.
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

function setup(table) {
  table.dataset.searchReady = '1';
  const tbody = table.tBodies[0];
  if (!tbody) return;
  const colCount = table.tHead?.rows[0]?.cells.length ?? 1;

  const box = document.createElement('div');
  box.className = 'table-search d-flex align-items-center gap-2 mb-2';
  box.innerHTML = `<div class="input-group input-group-sm" style="max-width:20rem">
      <span class="input-group-text"><i class="bi bi-search"></i></span>
      <input type="search" class="form-control" placeholder="Cari di tabel ini…" aria-label="Cari di tabel ini" autocomplete="off">
      <button class="btn btn-outline-secondary d-none" type="button" aria-label="Hapus pencarian"><i class="bi bi-x-lg"></i></button></div>
    <small class="text-muted" data-count aria-live="polite"></small>`;
  (table.closest('.table-responsive') ?? table).before(box);

  const input = box.querySelector('input');
  const clear = box.querySelector('button');
  const count = box.querySelector('[data-count]');
  const empty = document.createElement('tr');
  empty.className = 'no-results';
  empty.hidden = true;
  empty.innerHTML = `<td colspan="${colCount}" class="text-center text-muted py-3"></td>`;
  tbody.append(empty);

  const apply = () => {
    const words = norm(input.value).split(' ').filter(Boolean);
    const rows = [...tbody.rows].filter((r) => r !== empty);
    let shown = 0;
    rows.forEach((r) => {
      const hit = !words.length || words.every((w) => norm(r.textContent).includes(w));
      r.hidden = !hit;
      if (hit) shown += 1;
    });
    clear.classList.toggle('d-none', !words.length);
    count.textContent = words.length ? `${shown} dari ${rows.length}` : '';
    empty.hidden = shown > 0 || !words.length;
    empty.firstElementChild.textContent = `Tidak ada hasil untuk "${input.value.trim()}".`;
  };
  input.addEventListener('input', apply);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; apply(); } });
  clear.addEventListener('click', () => { input.value = ''; apply(); input.focus(); });
}

export function enableTableSearch(root) {
  const run = () => root.querySelectorAll('table.table:not([data-search-ready]):not([data-no-search])').forEach(setup);
  let timer = null;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(run, 30); }).observe(root, { childList: true, subtree: true });
  run();
}
