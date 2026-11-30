// UI modul Resep: kartu resep sarapan / makan siang / makan malam, cari, favorit, tambah/ubah/hapus.
import { listRows, createRow, updateRow, deleteRow } from '../data/common.js';
import { escapeHtml } from '../utils.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, infoModal, confirmDialog, dbErrorMessage } from '../ui.js';

const MEALS = {
  breakfast: { label: 'Sarapan', icon: 'bi-cup-hot', color: 'warning' },
  lunch: { label: 'Makan Siang', icon: 'bi-brightness-high', color: 'success' },
  dinner: { label: 'Makan Malam', icon: 'bi-moon-stars', color: 'primary' },
  drink: { label: 'Minuman', icon: 'bi-cup-straw', color: 'info' },
  snack: { label: 'Cemilan', icon: 'bi-cookie', color: 'secondary' },
};
const DIFFICULTY = { easy: 'Mudah', medium: 'Sedang', hard: 'Sulit' };

const opt = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
const lineItems = (text) => String(text ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
const totalMin = (r) => (r.prep_minutes || 0) + (r.cook_minutes || 0);
const stars = (n) => (n ? `<span class="text-warning" aria-label="Rating ${n} dari 5">${'★'.repeat(n)}<span class="text-muted">${'★'.repeat(5 - n)}</span></span>` : '<span class="text-muted small">Belum dinilai</span>');
const safeUrl = (u) => (/^https?:\/\//i.test(u ?? '') ? u : null);
const parseTags = (s) => [...new Set(String(s ?? '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 12);
const bad = (msg) => Object.assign(new Error('validasi'), { userMessage: msg });
const intOr = (v, d = 0) => (v === '' || v == null ? d : Number.parseInt(v, 10));

export async function renderRecipes(root) {
  const state = { rows: [], meal: 'all', favOnly: false, q: '' };

  root.innerHTML = `${pageHeader('Resep', 'Kumpulan resep sarapan, makan siang, makan malam, minuman, dan cemilan keluarga.')}
    <div class="d-flex flex-wrap gap-2 align-items-center mb-3">
      <ul class="nav nav-pills fin-tabs" id="rcMeals"></ul>
      <div class="ms-auto d-flex flex-wrap gap-2">
        <button class="btn btn-outline-secondary btn-sm" type="button" id="rcFav"><i class="bi bi-heart me-1"></i>Favorit</button>
        <button class="btn btn-outline-secondary btn-sm" type="button" id="rcRandom"><i class="bi bi-dice-5 me-1"></i>Kejutkan saya</button>
        <button class="btn btn-navy btn-sm" type="button" id="rcAdd"><i class="bi bi-plus-lg me-1"></i>Tambah resep</button>
      </div>
    </div>
    <div class="mb-3"><input type="search" class="form-control" id="rcSearch" placeholder="Cari judul, bahan, atau tag…" aria-label="Cari resep"></div>
    <div id="rcBody"></div>`;
  const body = root.querySelector('#rcBody');

  const visible = () => {
    const q = state.q.trim().toLowerCase();
    return state.rows.filter((r) => (state.meal === 'all' || r.meal_type === state.meal)
      && (!state.favOnly || r.is_favorite)
      && (!q || `${r.title} ${r.ingredients ?? ''} ${(r.tags ?? []).join(' ')}`.toLowerCase().includes(q)));
  };

  function drawPills() {
    const count = (m) => state.rows.filter((r) => m === 'all' || r.meal_type === m).length;
    root.querySelector('#rcMeals').innerHTML = [['all', 'Semua', 'bi-grid'], ...Object.entries(MEALS).map(([k, v]) => [k, v.label, v.icon])]
      .map(([k, label, icon]) => `<li class="nav-item"><button class="nav-link${state.meal === k ? ' active' : ''}" type="button" data-meal="${k}"><i class="bi ${icon} me-1"></i>${label} <span class="badge text-bg-light ms-1">${count(k)}</span></button></li>`).join('');
    const fav = root.querySelector('#rcFav');
    fav.classList.toggle('active', state.favOnly);
    fav.querySelector('i').className = `bi ${state.favOnly ? 'bi-heart-fill' : 'bi-heart'} me-1`;
  }

  function card(r) {
    const m = MEALS[r.meal_type] ?? MEALS.breakfast;
    return `<div class="col-12 col-md-6 col-xl-4"><div class="card h-100 shadow-sm">
      <div class="card-body d-flex flex-column">
        <div class="d-flex justify-content-between align-items-start mb-2">
          <span class="badge text-bg-${m.color}"><i class="bi ${m.icon} me-1"></i>${m.label}</span>
          <button class="btn btn-sm btn-link p-0 text-danger" type="button" data-fav="${escapeHtml(r.id)}" aria-label="${r.is_favorite ? 'Hapus dari favorit' : 'Tandai favorit'}"><i class="bi ${r.is_favorite ? 'bi-heart-fill' : 'bi-heart'}"></i></button>
        </div>
        <h3 class="h6 mb-1"><a href="#" class="stretched-link text-decoration-none text-reset" data-open="${escapeHtml(r.id)}">${escapeHtml(r.title)}</a></h3>
        <p class="small text-muted flex-grow-1 mb-2">${escapeHtml(r.description ?? '')}</p>
        <div class="small mb-2">${stars(r.rating)}</div>
        <div class="small text-muted d-flex flex-wrap gap-3">
          <span><i class="bi bi-clock me-1"></i>${totalMin(r)} mnt</span>
          <span><i class="bi bi-people me-1"></i>${r.servings} porsi</span>
          <span><i class="bi bi-speedometer2 me-1"></i>${DIFFICULTY[r.difficulty] ?? r.difficulty}</span>
        </div>
        ${(r.tags ?? []).length ? `<div class="mt-2 d-flex flex-wrap gap-1">${r.tags.map((t) => `<span class="badge rounded-pill text-bg-light border">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      </div></div></div>`;
  }

  function draw() {
    drawPills();
    const rows = visible();
    if (!state.rows.length) {
      body.innerHTML = emptyState({ icon: 'bi-egg-fried', title: 'Belum ada resep', text: 'Tambahkan resep pertama keluarga Anda.' });
      return;
    }
    if (!rows.length) { body.innerHTML = emptyState({ icon: 'bi-search', title: 'Tidak ada resep yang cocok', text: 'Ubah filter atau kata kunci pencarian.' }); return; }
    body.innerHTML = `<div class="row g-3">${rows.map(card).join('')}</div>`;
  }

  async function load() {
    body.innerHTML = loadingState();
    try {
      state.rows = await listRows('recipes', { order: [['title', true]] });
      draw();
    } catch (error) {
      body.innerHTML = `<div class="alert alert-danger">${escapeHtml(dbErrorMessage(error))}</div>`;
    }
  }

  function form(r = {}) {
    const lbl = 'form-label fw-medium';
    return `<div class="row g-3">
      <div class="col-md-8"><label class="${lbl}" for="rfTitle">Nama resep</label><input class="form-control" id="rfTitle" name="title" required maxlength="150" value="${escapeHtml(r.title ?? '')}"></div>
      <div class="col-md-4"><label class="${lbl}" for="rfMeal">Waktu makan</label><select class="form-select" id="rfMeal" name="meal_type">${Object.entries(MEALS).map(([k, v]) => opt(k, v.label, (r.meal_type ?? 'breakfast') === k)).join('')}</select></div>
      <div class="col-12"><label class="${lbl}" for="rfDesc">Deskripsi singkat</label><input class="form-control" id="rfDesc" name="description" maxlength="300" value="${escapeHtml(r.description ?? '')}"></div>
      <div class="col-6 col-md-3"><label class="${lbl}" for="rfPrep">Persiapan (mnt)</label><input type="number" min="0" max="1440" class="form-control" id="rfPrep" name="prep_minutes" value="${r.prep_minutes ?? 10}"></div>
      <div class="col-6 col-md-3"><label class="${lbl}" for="rfCook">Memasak (mnt)</label><input type="number" min="0" max="1440" class="form-control" id="rfCook" name="cook_minutes" value="${r.cook_minutes ?? 10}"></div>
      <div class="col-6 col-md-3"><label class="${lbl}" for="rfServ">Porsi</label><input type="number" min="1" max="100" class="form-control" id="rfServ" name="servings" value="${r.servings ?? 2}"></div>
      <div class="col-6 col-md-3"><label class="${lbl}" for="rfDiff">Tingkat</label><select class="form-select" id="rfDiff" name="difficulty">${Object.entries(DIFFICULTY).map(([k, v]) => opt(k, v, (r.difficulty ?? 'easy') === k)).join('')}</select></div>
      <div class="col-12"><label class="${lbl}" for="rfIng">Bahan <span class="text-muted fw-normal small">(satu per baris)</span></label><textarea class="form-control" id="rfIng" name="ingredients" rows="6">${escapeHtml(r.ingredients ?? '')}</textarea></div>
      <div class="col-12"><label class="${lbl}" for="rfSteps">Langkah <span class="text-muted fw-normal small">(satu per baris)</span></label><textarea class="form-control" id="rfSteps" name="steps" rows="6">${escapeHtml(r.steps ?? '')}</textarea></div>
      <div class="col-md-8"><label class="${lbl}" for="rfTags">Tag <span class="text-muted fw-normal small">(pisahkan koma)</span></label><input class="form-control" id="rfTags" name="tags" value="${escapeHtml((r.tags ?? []).join(', '))}"></div>
      <div class="col-md-4"><label class="${lbl}" for="rfRate">Rating</label><select class="form-select" id="rfRate" name="rating">${opt('', 'Belum dinilai', !r.rating)}${[1, 2, 3, 4, 5].map((n) => opt(String(n), '★'.repeat(n), r.rating === n)).join('')}</select></div>
      <div class="col-12"><label class="${lbl}" for="rfUrl">Tautan sumber (opsional)</label><input class="form-control" id="rfUrl" name="source_url" placeholder="https://…" value="${escapeHtml(r.source_url ?? '')}"></div>
      <div class="col-12"><label class="${lbl}" for="rfNotes">Catatan</label><textarea class="form-control" id="rfNotes" name="notes" rows="2">${escapeHtml(r.notes ?? '')}</textarea></div>
      <div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" id="rfFav" name="is_favorite"${r.is_favorite ? ' checked' : ''}><label class="form-check-label" for="rfFav">Favorit</label></div></div>
    </div>`;
  }

  function payload(f) {
    const v = (n) => f.elements[n].value.trim();
    const url = v('source_url');
    if (url && !safeUrl(url)) throw bad('Tautan sumber harus diawali http:// atau https://.');
    const prep = intOr(v('prep_minutes')); const cook = intOr(v('cook_minutes')); const serv = intOr(v('servings'), 1);
    if (prep < 0 || cook < 0 || prep > 1440 || cook > 1440) throw bad('Waktu harus antara 0 dan 1440 menit.');
    if (serv < 1 || serv > 100) throw bad('Porsi harus antara 1 dan 100.');
    return {
      title: v('title'), meal_type: v('meal_type'), description: v('description') || null,
      ingredients: v('ingredients') || null, steps: v('steps') || null,
      prep_minutes: prep, cook_minutes: cook, servings: serv, difficulty: v('difficulty'),
      tags: parseTags(v('tags')), rating: v('rating') ? Number(v('rating')) : null,
      source_url: url || null, notes: v('notes') || null, is_favorite: f.elements.is_favorite.checked,
    };
  }

  function openForm(r = null) {
    formModal({
      title: r ? 'Ubah resep' : 'Tambah resep', size: 'modal-lg', bodyHtml: form(r ?? { meal_type: state.meal === 'all' ? 'breakfast' : state.meal }),
      onSubmit: async (f) => {
        const data = payload(f);
        if (r) await updateRow('recipes', r.id, data); else await createRow('recipes', data);
        showToast(r ? 'Resep diperbarui.' : 'Resep ditambahkan.');
        await load();
      },
    });
  }

  async function toggleFav(id) {
    const r = state.rows.find((x) => x.id === id); if (!r) return;
    try { await updateRow('recipes', id, { is_favorite: !r.is_favorite }); r.is_favorite = !r.is_favorite; draw(); }
    catch (error) { showToast(dbErrorMessage(error), 'danger'); }
  }

  function openDetail(id) {
    const r = state.rows.find((x) => x.id === id); if (!r) return;
    const m = MEALS[r.meal_type] ?? MEALS.breakfast;
    const url = safeUrl(r.source_url);
    const ing = lineItems(r.ingredients); const steps = lineItems(r.steps);
    const modal = infoModal({
      title: r.title,
      bodyHtml: `<div class="d-flex flex-wrap gap-3 align-items-center mb-3">
          <span class="badge text-bg-${m.color}"><i class="bi ${m.icon} me-1"></i>${m.label}</span>${stars(r.rating)}
          <span class="small text-muted"><i class="bi bi-clock me-1"></i>Siap ${r.prep_minutes} mnt · masak ${r.cook_minutes} mnt</span>
          <span class="small text-muted"><i class="bi bi-people me-1"></i>${r.servings} porsi</span>
          <span class="small text-muted">${DIFFICULTY[r.difficulty] ?? ''}</span></div>
        ${r.description ? `<p>${escapeHtml(r.description)}</p>` : ''}
        <div class="row g-4"><div class="col-md-5"><h3 class="h6">Bahan</h3>${ing.length ? `<ul class="ps-3">${ing.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>` : '<p class="text-muted small">Belum diisi.</p>'}</div>
        <div class="col-md-7"><h3 class="h6">Langkah</h3>${steps.length ? `<ol class="ps-3">${steps.map((s) => `<li class="mb-1">${escapeHtml(s)}</li>`).join('')}</ol>` : '<p class="text-muted small">Belum diisi.</p>'}</div></div>
        ${r.notes ? `<div class="alert alert-light border small mt-3 mb-0"><i class="bi bi-lightbulb me-1"></i>${escapeHtml(r.notes)}</div>` : ''}
        ${url ? `<p class="small mt-3 mb-0"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><i class="bi bi-box-arrow-up-right me-1"></i>Sumber resep</a></p>` : ''}
        <hr><div class="d-flex gap-2"><button class="btn btn-sm btn-outline-secondary" type="button" data-act="edit"><i class="bi bi-pencil me-1"></i>Ubah</button>
        <button class="btn btn-sm btn-outline-danger" type="button" data-act="delete"><i class="bi bi-trash me-1"></i>Hapus</button></div>`,
    });
    let next = null;
    modal.el.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
      next = act; modal.modal.hide();
    });
    modal.el.addEventListener('closed', async () => {
      if (next === 'edit') openForm(r);
      else if (next === 'delete' && await confirmDialog({ title: 'Hapus resep?', text: `“${r.title}” akan dihapus permanen.` })) {
        try { await deleteRow('recipes', r.id); showToast('Resep dihapus.'); await load(); } catch (error) { showToast(dbErrorMessage(error), 'danger'); }
      }
    }, { once: true });
  }

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-meal],[data-fav],[data-open],#rcFav,#rcRandom,#rcAdd'); if (!t) return;
    if (t.dataset.meal) { state.meal = t.dataset.meal; draw(); }
    else if (t.dataset.fav) toggleFav(t.dataset.fav);
    else if (t.dataset.open) { e.preventDefault(); openDetail(t.dataset.open); }
    else if (t.id === 'rcFav') { state.favOnly = !state.favOnly; draw(); }
    else if (t.id === 'rcAdd') openForm();
    else if (t.id === 'rcRandom') {
      const pool = visible(); if (!pool.length) { showToast('Tidak ada resep untuk dipilih.', 'warning'); return; }
      openDetail(pool[Math.floor(Math.random() * pool.length)].id);
    }
  });
  root.querySelector('#rcSearch').addEventListener('input', (e) => { state.q = e.target.value; draw(); });

  await load();
}
