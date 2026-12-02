// UI modul Purchasing: daftar permintaan, prioritas, detail (item & alternatif), tandai dibeli.
import * as api from '../data/purchasing.js';
import { listAccounts, listCategories, listMembers } from '../data/financial.js';
import { escapeHtml, formatRupiah, formatDateID, todayISO } from '../utils.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, infoModal, confirmDialog, dbErrorMessage } from '../ui.js';

const STATUS = {
  requested: ['Diajukan', 'secondary'],
  under_review: ['Ditinjau', 'info'],
  approved: ['Disetujui', 'primary'],
  waiting_budget: ['Menunggu Anggaran', 'warning'],
  scheduled: ['Dijadwalkan', 'primary'],
  purchased: ['Dibeli', 'success'],
  rejected: ['Ditolak', 'danger'],
  cancelled: ['Dibatalkan', 'dark'],
};
const PRIORITY = { critical: ['Kritis', 'danger', 0], high: ['Tinggi', 'warning', 1], medium: ['Sedang', 'info', 2], low: ['Rendah', 'secondary', 3] };
const URGENCY = { immediate: ['Segera', 0], soon: ['Dalam waktu dekat', 1], later: ['Nanti', 2] };
const ACTIVE = ['requested', 'under_review', 'approved', 'waiting_budget', 'scheduled'];
const FINAL = ['purchased', 'rejected', 'cancelled'];
const GROUPS = {
  active: { label: 'Aktif', match: (r) => ACTIVE.includes(r.status) },
  purchased: { label: 'Dibeli', match: (r) => r.status === 'purchased' },
  closed: { label: 'Ditolak/Batal', match: (r) => r.status === 'rejected' || r.status === 'cancelled' },
  all: { label: 'Semua', match: () => true },
};

const opt = (value, label, selected = false) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
const badge = (text, color) => `<span class="badge text-bg-${color}">${escapeHtml(text)}</span>`;
const numOrNull = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const fmtDate = (d) => (d ? formatDateID(d, { weekday: undefined, month: 'short' }) : '—');

export async function renderPurchasing(root, ctx) {
  const state = { requests: [], accounts: [], categories: [], members: [], group: 'active', priority: '' };

  root.innerHTML = `${pageHeader('Purchasing', 'Permintaan dan prioritas pembelian keluarga.')}<div id="purBody"></div>`;
  const body = root.querySelector('#purBody');

  const expenseCategories = (selectedId) => state.categories.filter((c) => c.type === 'expense' && (c.is_active || c.id === selectedId));
  const categoryName = (id) => (id ? state.categories.find((c) => c.id === id)?.name ?? '—' : '—');
  const sorted = (rows) =>
    [...rows].sort((a, b) =>
      PRIORITY[a.priority][2] - PRIORITY[b.priority][2] ||
      URGENCY[a.urgency][1] - URGENCY[b.urgency][1] ||
      String(b.created_at).localeCompare(String(a.created_at)));

  const errorState = (error) =>
    emptyState({
      icon: 'bi-exclamation-octagon', title: 'Data tidak dapat dimuat', text: dbErrorMessage(error),
      actionHtml: '<button class="btn btn-navy" type="button" data-action="retry"><i class="bi bi-arrow-clockwise me-1"></i>Coba lagi</button>',
    });

  async function load() {
    body.innerHTML = loadingState();
    try {
      const [requests, accounts, categories, members] = await Promise.all([api.listRequests(), listAccounts(), listCategories(), listMembers()]);
      Object.assign(state, { requests, accounts, categories, members });
      render();
    } catch (error) {
      body.innerHTML = errorState(error);
    }
  }
  body.addEventListener('click', (e) => { if (e.target.closest('[data-action="retry"]')) load(); });

  function render() {
    const active = state.requests.filter((r) => ACTIVE.includes(r.status));
    const estTotal = active.reduce((s, r) => s + Number(r.estimated_price ?? 0), 0);
    const urgent = active.filter((r) => r.priority === 'critical' || r.urgency === 'immediate').length;
    const waiting = active.filter((r) => r.status === 'waiting_budget').length;
    const stat = (icon, label, value, note = '') => `<div class="col-6 col-xl-3"><div class="card stat-card h-100"><div class="card-body">
      <div class="stat-icon"><i class="bi ${icon}"></i></div><div class="stat-label">${label}</div><div class="stat-value">${escapeHtml(value)}</div>
      <div class="stat-note">${escapeHtml(note)}</div></div></div></div>`;

    const rows = sorted(state.requests.filter((r) => GROUPS[state.group].match(r) && (!state.priority || r.priority === state.priority)));

    body.innerHTML = `
      <div class="row g-3 mb-4">
        ${stat('bi-bag', 'Permintaan Aktif', String(active.length))}
        ${stat('bi-cash-stack', 'Estimasi Total Aktif', formatRupiah(estTotal), 'Hanya yang punya estimasi harga')}
        ${stat('bi-exclamation-triangle', 'Mendesak', String(urgent), 'Kritis atau segera')}
        ${stat('bi-hourglass-split', 'Menunggu Anggaran', String(waiting))}
      </div>
      <div class="card mb-3"><div class="card-body d-flex flex-wrap gap-2 align-items-center justify-content-between">
        <div class="d-flex flex-wrap gap-2">
          <div class="btn-group" role="group" aria-label="Kelompok status">${Object.entries(GROUPS).map(([k, g]) =>
            `<button type="button" class="btn btn-sm ${state.group === k ? 'btn-navy' : 'btn-outline-secondary'}" data-group="${k}">${g.label}</button>`).join('')}</div>
          <select class="form-select form-select-sm w-auto" id="purPriority" aria-label="Filter prioritas">${opt('', 'Semua prioritas', !state.priority)}${Object.entries(PRIORITY).map(([k, v]) => opt(k, v[0], state.priority === k)).join('')}</select>
        </div>
        <button class="btn btn-navy" type="button" data-action="add"><i class="bi bi-plus-lg me-1"></i>Permintaan Baru</button>
      </div></div>
      <div class="card"><div class="card-body">${rows.length ? `<div class="table-responsive"><table class="table align-middle mb-0">
        <thead><tr><th>Barang</th><th>Prioritas</th><th>Urgensi</th><th class="text-end">Estimasi</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
        ${rows.map((r) => `<tr>
          <td><div class="fw-bold">${escapeHtml(r.title)}</div><small class="text-muted">${escapeHtml(categoryName(r.category_id))}${r.preferred_purchase_date ? ` · rencana ${escapeHtml(fmtDate(r.preferred_purchase_date))}` : ''}</small></td>
          <td>${badge(PRIORITY[r.priority][0], PRIORITY[r.priority][1])}</td>
          <td>${escapeHtml(URGENCY[r.urgency][0])}</td>
          <td class="text-end text-nowrap">${escapeHtml(formatRupiah(r.status === 'purchased' && r.actual_price != null ? r.actual_price : r.estimated_price))}</td>
          <td>${badge(STATUS[r.status][0], STATUS[r.status][1])}</td>
          <td class="text-end text-nowrap">
            <button class="btn btn-sm btn-outline-secondary" type="button" data-action="detail" data-id="${escapeHtml(r.id)}" title="Item & alternatif" aria-label="Detail"><i class="bi bi-list-ul"></i></button>
            ${FINAL.includes(r.status) ? '' : `<button class="btn btn-sm btn-outline-success" type="button" data-action="buy" data-id="${escapeHtml(r.id)}" title="Tandai dibeli" aria-label="Tandai dibeli"><i class="bi bi-bag-check"></i></button>`}
            <button class="btn btn-sm btn-outline-secondary" type="button" data-action="edit" data-id="${escapeHtml(r.id)}" aria-label="Ubah"><i class="bi bi-pencil"></i></button>
            <button class="btn btn-sm btn-outline-danger" type="button" data-action="delete" data-id="${escapeHtml(r.id)}" aria-label="Hapus"><i class="bi bi-trash"></i></button></td></tr>`).join('')}
        </tbody></table></div>`
        : emptyState({ icon: 'bi-bag', title: 'Belum ada permintaan', text: state.requests.length ? 'Tidak ada permintaan untuk filter ini.' : 'Catat barang yang ingin dibeli beserta prioritas dan urgensinya.' })}
      </div></div>`;

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { state.group = b.dataset.group; render(); }));
    body.querySelector('#purPriority').addEventListener('change', (e) => { state.priority = e.target.value; render(); });
    body.querySelector('[data-action="add"]').addEventListener('click', () => openRequestForm());
    body.querySelectorAll('tbody [data-action]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const req = state.requests.find((r) => r.id === btn.dataset.id);
        if (!req) return;
        const action = btn.dataset.action;
        if (action === 'edit') openRequestForm(req);
        else if (action === 'detail') openDetail(req);
        else if (action === 'buy') openPurchasedForm(req);
        else if (action === 'delete' && (await confirmDialog({
          title: 'Hapus permintaan?',
          text: 'Item dan alternatif ikut terhapus. Transaksi di Financial (jika ada) tetap tersimpan.',
        }))) {
          try { await api.deleteRequest(req.id); showToast('Permintaan dihapus.'); await load(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); }
        }
      }));
  }

  function openRequestForm(req = null) {
    formModal({
      title: req ? 'Ubah Permintaan' : 'Permintaan Pembelian Baru',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="rTitle">Nama barang</label>
          <input class="form-control" id="rTitle" name="title" maxlength="120" value="${escapeHtml(req?.title ?? '')}" required>
          <div class="invalid-feedback">Nama barang wajib diisi.</div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="rPriority">Prioritas</label>
            <select class="form-select" id="rPriority" name="priority">${Object.entries(PRIORITY).map(([k, v]) => opt(k, v[0], (req?.priority ?? 'medium') === k)).join('')}</select></div>
          <div class="col-sm-6"><label class="form-label" for="rUrgency">Urgensi</label>
            <select class="form-select" id="rUrgency" name="urgency">${Object.entries(URGENCY).map(([k, v]) => opt(k, v[0], (req?.urgency ?? 'later') === k)).join('')}</select></div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="rPrice">Estimasi harga (Rp)</label>
            <input class="form-control" id="rPrice" name="estimated_price" type="number" min="0" step="0.01" inputmode="decimal" value="${escapeHtml(req?.estimated_price ?? '')}"></div>
          <div class="col-sm-6"><label class="form-label" for="rDate">Rencana pembelian</label>
            <input class="form-control" id="rDate" name="preferred_purchase_date" type="date" value="${escapeHtml(req?.preferred_purchase_date ?? '')}"></div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="rCategory">Kategori</label>
            <select class="form-select" id="rCategory" name="category_id">${opt('', 'Tanpa kategori', !req?.category_id)}${expenseCategories(req?.category_id).map((c) => opt(c.id, c.name, c.id === req?.category_id)).join('')}</select></div>
          ${req ? `<div class="col-sm-6"><label class="form-label" for="rStatus">Status</label>
            <select class="form-select" id="rStatus" name="status">${Object.entries(STATUS).filter(([k]) => k !== 'purchased' || req.status === 'purchased').map(([k, v]) => opt(k, v[0], req.status === k)).join('')}</select>
            <div class="form-text">Untuk "Dibeli", gunakan tombol Tandai dibeli.</div></div>` : ''}</div>
        <div class="mb-3"><label class="form-label" for="rDesc">Detail</label><textarea class="form-control" id="rDesc" name="description" rows="2" maxlength="500">${escapeHtml(req?.description ?? '')}</textarea></div>
        <div class="mb-1"><label class="form-label" for="rNotes">Catatan</label><input class="form-control" id="rNotes" name="notes" maxlength="300" value="${escapeHtml(req?.notes ?? '')}"></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = {
          title: d.get('title').trim(),
          description: d.get('description').trim() || null,
          priority: d.get('priority'),
          urgency: d.get('urgency'),
          estimated_price: numOrNull(d.get('estimated_price')),
          preferred_purchase_date: d.get('preferred_purchase_date') || null,
          category_id: d.get('category_id') || null,
          notes: d.get('notes').trim() || null,
        };
        if (req) {
          payload.status = d.get('status');
          await api.updateRequest(req.id, payload);
        } else {
          await api.createRequest(payload);
        }
        showToast(req ? 'Permintaan diperbarui.' : 'Permintaan dicatat.');
        await load();
      },
    });
  }

  async function openPurchasedForm(req) {
    const accounts = state.accounts.filter((a) => a.is_active);
    let suggested = req.estimated_price;
    try {
      const sel = (await api.listAlternatives(req.id)).find((a) => a.is_selected && a.price != null);
      if (sel) suggested = sel.price;
    } catch { /* abaikan: hanya saran harga */ }

    const { form } = formModal({
      title: `Tandai Dibeli — ${req.title}`,
      submitLabel: 'Simpan',
      bodyHtml: `
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="pPrice">Harga aktual (Rp)</label>
            <input class="form-control" id="pPrice" name="actual_price" type="number" min="0.01" step="0.01" inputmode="decimal" value="${escapeHtml(suggested ?? '')}" required>
            <div class="invalid-feedback">Harga harus lebih dari 0.</div></div>
          <div class="col-sm-6"><label class="form-label" for="pDate">Tanggal pembelian</label>
            <input class="form-control" id="pDate" name="purchase_date" type="date" value="${todayISO()}" required></div></div>
        <div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" role="switch" id="pRecord" name="record" ${accounts.length ? 'checked' : 'disabled'}>
          <label class="form-check-label" for="pRecord">Catat sebagai pengeluaran di Financial</label>
          ${accounts.length ? '' : '<div class="form-text">Belum ada akun aktif di Financial.</div>'}</div>
        <div id="pRecordFields" class="${accounts.length ? '' : 'd-none'}"><div class="row g-3">
          <div class="col-sm-6"><label class="form-label" for="pAccount">Dibayar dari akun</label>
            <select class="form-select" id="pAccount" name="account_id" ${accounts.length ? 'required' : ''}>${accounts.map((a) => opt(a.id, a.owner_id ? `${a.name} · ${state.members.find((m) => m.user_id === a.owner_id)?.full_name ?? ''}` : a.name)).join('')}</select></div>
          <div class="col-sm-6"><label class="form-label" for="pCategory">Kategori</label>
            <select class="form-select" id="pCategory" name="category_id">${opt('', 'Tanpa kategori', !req.category_id)}${expenseCategories(req.category_id).map((c) => opt(c.id, c.name, c.id === req.category_id)).join('')}</select></div></div></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const record = f.querySelector('#pRecord').checked;
        await api.markPurchased({
          requestId: req.id,
          actualPrice: Number(d.get('actual_price')),
          purchaseDate: d.get('purchase_date'),
          accountId: record ? d.get('account_id') : null,
          categoryId: record ? d.get('category_id') || null : null,
        });
        showToast(record ? 'Ditandai dibeli dan dicatat di Financial.' : 'Ditandai dibeli.');
        await load();
      },
    });
    form.querySelector('#pRecord').addEventListener('change', (e) => {
      const fields = form.querySelector('#pRecordFields');
      fields.classList.toggle('d-none', !e.target.checked);
      form.querySelector('#pAccount').required = e.target.checked;
    });
  }

  /* ---------- Detail: item & alternatif ---------- */
  async function openDetail(req) {
    const modal = infoModal({ title: req.title, bodyHtml: loadingState() });
    let changed = false;
    modal.el.addEventListener('closed', () => { if (changed) load(); });

    async function draw() {
      try {
        const [items, alts] = await Promise.all([api.listItems(req.id), api.listAlternatives(req.id)]);
        const subtotal = items.reduce((s, i) => s + Number(i.quantity) * Number(i.estimated_unit_price ?? 0), 0);
        modal.setBody(`
          <div class="mb-3">${badge(PRIORITY[req.priority][0], PRIORITY[req.priority][1])} ${badge(STATUS[req.status][0], STATUS[req.status][1])}
            <span class="text-muted ms-2">Estimasi: ${escapeHtml(formatRupiah(req.estimated_price))}</span>
            ${req.description ? `<p class="mt-2 mb-0">${escapeHtml(req.description)}</p>` : ''}</div>

          <h3 class="section-title">Item</h3>
          ${items.length ? `<div class="table-responsive"><table class="table table-sm align-middle"><thead><tr><th>Item</th><th class="text-end">Jumlah</th><th class="text-end">Harga satuan</th><th></th></tr></thead><tbody>
            ${items.map((i) => `<tr><td>${escapeHtml(i.item_name)}</td><td class="text-end">${escapeHtml(String(i.quantity))} ${escapeHtml(i.unit ?? '')}</td>
              <td class="text-end">${escapeHtml(formatRupiah(i.estimated_unit_price))}</td>
              <td class="text-end"><button class="btn btn-sm btn-outline-danger" type="button" data-del-item="${escapeHtml(i.id)}" aria-label="Hapus item"><i class="bi bi-trash"></i></button></td></tr>`).join('')}
            </tbody></table></div><p class="small text-muted">Subtotal estimasi item: ${escapeHtml(formatRupiah(subtotal))}</p>` : '<p class="text-muted small">Belum ada item. Gunakan jika satu permintaan berisi beberapa barang.</p>'}
          <form class="row g-2 mb-4" id="itemForm" novalidate>
            <div class="col-12 col-md-4"><input class="form-control form-control-sm" name="item_name" placeholder="Nama item" maxlength="120" required aria-label="Nama item"></div>
            <div class="col-4 col-md-2"><input class="form-control form-control-sm" name="quantity" type="number" min="0.01" step="0.01" value="1" required aria-label="Jumlah"></div>
            <div class="col-4 col-md-2"><input class="form-control form-control-sm" name="unit" placeholder="Satuan" maxlength="20" aria-label="Satuan"></div>
            <div class="col-4 col-md-2"><input class="form-control form-control-sm" name="estimated_unit_price" data-money type="number" min="0" step="0.01" placeholder="Harga" aria-label="Harga satuan"></div>
            <div class="col-12 col-md-2"><button class="btn btn-sm btn-navy w-100" type="submit">Tambah</button></div></form>

          <h3 class="section-title">Perbandingan Alternatif</h3>
          ${alts.length ? `<div class="table-responsive"><table class="table table-sm align-middle"><thead><tr><th>Produk</th><th>Toko</th><th class="text-end">Harga</th><th></th></tr></thead><tbody>
            ${alts.map((a) => `<tr class="${a.is_selected ? 'table-success' : ''}"><td>${escapeHtml(a.product_name)}${a.brand ? ` <small class="text-muted">${escapeHtml(a.brand)}</small>` : ''}
              ${a.product_url && /^https?:\/\//i.test(a.product_url) ? ` <a href="${escapeHtml(a.product_url)}" target="_blank" rel="noopener noreferrer" aria-label="Buka tautan produk"><i class="bi bi-box-arrow-up-right"></i></a>` : ''}</td>
              <td>${escapeHtml(a.store_name ?? '—')}</td><td class="text-end">${escapeHtml(formatRupiah(a.price))}</td>
              <td class="text-end text-nowrap">${a.is_selected ? '<span class="badge text-bg-success">Dipilih</span>' : `<button class="btn btn-sm btn-outline-success" type="button" data-select-alt="${escapeHtml(a.id)}">Pilih</button>`}
                <button class="btn btn-sm btn-outline-danger" type="button" data-del-alt="${escapeHtml(a.id)}" aria-label="Hapus alternatif"><i class="bi bi-trash"></i></button></td></tr>`).join('')}
            </tbody></table></div>` : '<p class="text-muted small">Belum ada alternatif. Bandingkan beberapa pilihan produk/toko di sini.</p>'}
          <form class="row g-2" id="altForm" novalidate>
            <div class="col-12 col-md-3"><input class="form-control form-control-sm" name="product_name" placeholder="Produk" maxlength="120" required aria-label="Produk"></div>
            <div class="col-6 col-md-2"><input class="form-control form-control-sm" name="brand" placeholder="Merek" maxlength="60" aria-label="Merek"></div>
            <div class="col-6 col-md-2"><input class="form-control form-control-sm" name="store_name" placeholder="Toko" maxlength="60" aria-label="Toko"></div>
            <div class="col-6 col-md-2"><input class="form-control form-control-sm" name="price" data-money type="number" min="0" step="0.01" placeholder="Harga" aria-label="Harga"></div>
            <div class="col-6 col-md-3"><input class="form-control form-control-sm" name="product_url" type="url" placeholder="https://…" aria-label="Tautan produk"></div>
            <div class="col-12"><button class="btn btn-sm btn-navy" type="submit">Tambah alternatif</button></div></form>`);
        bind(items, alts);
      } catch (error) {
        modal.setBody(errorState(error));
      }
    }

    const guard = async (fn, okMsg) => {
      try { await fn(); changed = true; if (okMsg) showToast(okMsg); await draw(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); }
    };

    function bind(items, alts) {
      modal.body.querySelectorAll('[data-del-item]').forEach((b) => b.addEventListener('click', () => guard(() => api.deleteItem(b.dataset.delItem), 'Item dihapus.')));
      modal.body.querySelectorAll('[data-del-alt]').forEach((b) => b.addEventListener('click', () => guard(() => api.deleteAlternative(b.dataset.delAlt), 'Alternatif dihapus.')));
      modal.body.querySelectorAll('[data-select-alt]').forEach((b) =>
        b.addEventListener('click', () => guard(async () => {
          const alt = alts.find((a) => a.id === b.dataset.selectAlt);
          await api.selectAlternative(req.id, alt.id);
          if (alt.price != null) req = await api.updateRequest(req.id, { estimated_price: alt.price });
        }, 'Alternatif dipilih; estimasi harga mengikuti harga alternatif.')));

      const submitOnce = (form, handler, okMsg) => {
        let busy = false;
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (busy) return;
          form.classList.add('was-validated');
          if (!form.checkValidity()) return;
          busy = true;
          await guard(() => handler(new FormData(form)), okMsg);
        });
      };
      submitOnce(modal.body.querySelector('#itemForm'), (d) => api.createItem({
        purchase_request_id: req.id,
        item_name: d.get('item_name').trim(),
        quantity: Number(d.get('quantity') || 1),
        unit: d.get('unit').trim() || null,
        estimated_unit_price: numOrNull(d.get('estimated_unit_price')),
      }), 'Item ditambahkan.');
      submitOnce(modal.body.querySelector('#altForm'), (d) => api.createAlternative({
        purchase_request_id: req.id,
        product_name: d.get('product_name').trim(),
        brand: d.get('brand').trim() || null,
        store_name: d.get('store_name').trim() || null,
        price: numOrNull(d.get('price')),
        product_url: d.get('product_url').trim() || null,
      }), 'Alternatif ditambahkan.');
    }

    await draw();
  }

  await load();
}
