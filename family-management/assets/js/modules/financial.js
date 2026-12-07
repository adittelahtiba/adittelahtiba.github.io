// UI modul Financial: Ringkasan, Transaksi (+ transfer), Akun, Kategori.
import * as api from '../data/financial.js';
import { escapeHtml, formatRupiah, formatDateID, currentMonth, todayISO } from '../utils.js';
import { renderBudgets, renderFunds, renderObligations } from './financial-plan.js';
import { allocationPanelHtml, bindAllocationSlider } from '../money.js';
import { scanReceipt } from '../receipt-ocr.js';
import { emptyState, loadingState, pageHeader, showToast, formModal, confirmDialog, dbErrorMessage } from '../ui.js';

const ACCOUNT_TYPES = { bank: 'Bank', cash: 'Tunai', e_wallet: 'E-Wallet', other: 'Lainnya' };
const TYPE_LABEL = { income: 'Pemasukan', expense: 'Pengeluaran', saving: 'Tabungan' };

// Kategori standar (opsional, dibuat hanya jika pengguna menekan tombolnya).
const STANDARD_CATEGORIES = [
  ...['Makanan & Belanja', 'Transportasi', 'Tagihan & Utilitas', 'Rumah Tangga', 'Kesehatan', 'Pendidikan', 'Hiburan', 'Sedekah & Donasi', 'Lainnya']
    .map((name) => ({ name, type: 'expense' })),
  ...['Gaji', 'Bonus', 'Usaha', 'Lainnya'].map((name) => ({ name, type: 'income' })),
  ...['Tabungan Umum', 'Dana Liburan', 'Dana Pendidikan', 'Investasi'].map((name) => ({ name, type: 'saving' })),
];

const TABS = [
  { key: 'summary', label: 'Ringkasan', icon: 'bi-pie-chart' },
  { key: 'transactions', label: 'Transaksi', icon: 'bi-receipt' },
  { key: 'accounts', label: 'Akun', icon: 'bi-bank' },
  { key: 'categories', label: 'Kategori', icon: 'bi-tags' },
  { key: 'budgets', label: 'Anggaran', icon: 'bi-clipboard-data' },
  { key: 'funds', label: 'Dana Darurat', icon: 'bi-safe' },
  { key: 'obligations', label: 'Kewajiban', icon: 'bi-receipt-cutoff' },
];

const opt = (value, label, selected = false) =>
  `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;

const errorState = (error) =>
  emptyState({
    icon: 'bi-exclamation-octagon',
    title: 'Data tidak dapat dimuat',
    text: dbErrorMessage(error),
    actionHtml: '<button class="btn btn-navy" type="button" data-action="retry"><i class="bi bi-arrow-clockwise me-1"></i>Coba lagi</button>',
  });

export async function renderFinancial(root, ctx) {
  const state = {
    tab: 'summary',
    month: currentMonth(),
    filter: { type: '', accountId: '', q: '' },
    page: 1,
    pageSize: 20,
    accounts: [],
    balances: [],
    categories: [],
    allocations: [],
    members: [],
    planPage: { open: null },
    planUi: {},
  };

  root.innerHTML = `${pageHeader('Financial', 'Pemasukan, pengeluaran, akun, dan kondisi keuangan keluarga.')}
    <ul class="nav nav-pills fin-tabs mb-3" id="finTabs">
      ${TABS.map((t) => `<li class="nav-item"><button class="nav-link" type="button" data-tab="${t.key}"><i class="bi ${t.icon} me-1"></i>${t.label}</button></li>`).join('')}
    </ul>
    <div id="finBody"></div>`;
  const body = root.querySelector('#finBody');
  const tabs = root.querySelector('#finTabs');

  /* ---------- util ---------- */
  const activeAccounts = () => state.accounts.filter((a) => a.is_active);
  const accountLabel = (a) => (a.owner_id ? `${a.name} · ${memberName(a.owner_id)}` : a.name);
  const accountName = (id) => { const a = state.accounts.find((x) => x.id === id); return a ? accountLabel(a) : '—'; };
  const categoryName = (id) => (id ? state.categories.find((c) => c.id === id)?.name ?? '—' : 'Tanpa kategori');
  const memberName = (id) => state.members.find((m) => m.user_id === id)?.full_name ?? '—';
  const fmtDate = (d) => formatDateID(d, { weekday: undefined, month: 'short' });

  async function loadRefs() {
    const [accounts, balances, categories, members, allocations] = await Promise.all([
      api.listAccounts(), api.listBalances(), api.listCategories(), api.listMembers(), api.listAllocations(),
    ]);
    Object.assign(state, { accounts, balances, categories, members, allocations });
  }

  const monthInput = (id) =>
    `<input type="month" class="form-control" id="${id}" value="${escapeHtml(state.month)}" aria-label="Bulan" required>`;

  async function reloadAll() {
    try {
      await loadRefs();
    } catch (error) {
      showToast(dbErrorMessage(error), 'danger');
    }
    await show();
  }

  /* ---------- tab router ---------- */
  async function show() {
    tabs.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
    body.innerHTML = loadingState();
    const planEnv = { members: state.members, userId: ctx.user?.id, state: state.planUi, ctx, page: state.planPage, refresh: show };
    const renderers = {
      summary: renderSummary, transactions: renderTransactions, accounts: renderAccounts, categories: renderCategories,
      budgets: () => renderBudgets(body, planEnv), funds: () => renderFunds(body, planEnv), obligations: () => renderObligations(body, planEnv),
    };
    try {
      await renderers[state.tab]();
    } catch (error) {
      body.innerHTML = errorState(error);
    }
  }
  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="retry"]')) reloadAll();
  });
  tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn || btn.dataset.tab === state.tab) return;
    state.tab = btn.dataset.tab;
    state.planPage.open = null;
    state.page = 1;
    show();
  });

  /* ---------- Ringkasan ---------- */
  async function renderSummary() {
    const [cash, byCategory] = await Promise.all([api.getMonthlyCashflow(state.month), api.getExpenseByCategory(state.month)]);
    const active = state.balances.filter((b) => b.is_active);
    const total = active.reduce((s, b) => s + Number(b.current_balance), 0);
    const net = cash.income - cash.expense;
    const expenseTotal = byCategory.reduce((s, r) => s + Number(r.total_amount), 0);

    const stat = (icon, label, value, cls = '') =>
      `<div class="col-6 col-xl-3"><div class="card stat-card h-100"><div class="card-body">
        <div class="stat-icon"><i class="bi ${icon}"></i></div><div class="stat-label">${label}</div>
        <div class="stat-value ${cls}">${escapeHtml(value)}</div></div></div></div>`;

    body.innerHTML = `
      <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
        <label class="fw-bold me-1" for="sumMonth">Periode</label><div style="max-width:200px">${monthInput('sumMonth')}</div>
      </div>
      <div class="row g-3 mb-4">
        ${stat('bi-wallet2', 'Total Saldo (akun aktif)', active.length ? formatRupiah(total) : '—')}
        ${stat('bi-arrow-down-circle', 'Pemasukan', formatRupiah(cash.income), 'text-success')}
        ${stat('bi-arrow-up-circle', 'Pengeluaran', formatRupiah(cash.expense), 'text-danger')}
        ${stat('bi-calculator', 'Selisih', formatRupiah(net), net < 0 ? 'text-danger' : '')}
      </div>
      <div class="row g-3">
        <div class="col-lg-6"><div class="card h-100"><div class="card-body">
          <h2 class="section-title">Saldo per Akun</h2>
          ${active.length
            ? `<ul class="list-group list-group-flush">${active.map((b) => `<li class="list-group-item d-flex justify-content-between px-0">
                <span>${escapeHtml(b.owner_id ? `${b.name} · ${memberName(b.owner_id)}` : b.name)} <small class="text-muted">${escapeHtml(ACCOUNT_TYPES[b.account_type] ?? '')}</small></span>
                <strong>${escapeHtml(formatRupiah(b.current_balance))}</strong></li>`).join('')}</ul>`
            : emptyState({ icon: 'bi-bank', title: 'Belum ada akun', text: 'Tambahkan akun (bank, tunai, e-wallet) di tab Akun.' })}
        </div></div></div>
        <div class="col-lg-6"><div class="card h-100"><div class="card-body">
          <h2 class="section-title">Pengeluaran per Kategori</h2>
          ${byCategory.length
            ? byCategory.map((r) => {
                const pct = expenseTotal ? (Number(r.total_amount) / expenseTotal) * 100 : 0;
                return `<div class="mb-3"><div class="d-flex justify-content-between small"><span>${escapeHtml(categoryName(r.category_id))}</span>
                  <span>${escapeHtml(formatRupiah(r.total_amount))} · ${pct.toFixed(0)}%</span></div>
                  <div class="progress" style="height:8px"><div class="progress-bar bg-gold" style="width:${pct.toFixed(1)}%"></div></div></div>`;
              }).join('')
            : emptyState({ icon: 'bi-pie-chart', title: 'Belum ada pengeluaran', text: 'Tidak ada pengeluaran pada periode ini.' })}
        </div></div></div>
      </div>`;

    body.querySelector('#sumMonth').addEventListener('change', (e) => {
      if (!e.target.value) return;
      state.month = e.target.value;
      show();
    });
  }

  /* ---------- Transaksi ---------- */
  async function renderTransactions() {
    body.innerHTML = `
      <div class="card mb-3"><div class="card-body"><div class="row g-2 align-items-end">
        <div class="col-6 col-md-3"><label class="form-label small mb-1" for="txMonth">Bulan</label>${monthInput('txMonth')}</div>
        <div class="col-6 col-md-3"><label class="form-label small mb-1" for="txType">Jenis</label>
          <select class="form-select" id="txType">${opt('', 'Semua', !state.filter.type)}${opt('income', 'Pemasukan', state.filter.type === 'income')}${opt('expense', 'Pengeluaran', state.filter.type === 'expense')}</select></div>
        <div class="col-12 col-md-3"><label class="form-label small mb-1" for="txQuery">Cari keterangan</label>
          <input type="search" class="form-control" id="txQuery" placeholder="mis. listrik" value="${escapeHtml(state.filter.q)}" autocomplete="off"></div>
        <div class="col-12 col-md-3"><label class="form-label small mb-1" for="txAccount">Akun</label>
          <select class="form-select" id="txAccount">${opt('', 'Semua akun', !state.filter.accountId)}${state.accounts.map((a) => opt(a.id, accountLabel(a), state.filter.accountId === a.id)).join('')}</select></div>
        <div class="col-12 col-md-3 d-flex gap-2 justify-content-md-end">
          <button class="btn btn-navy" type="button" data-action="add-tx"><i class="bi bi-plus-lg me-1"></i>Transaksi</button>
          <button class="btn btn-outline-secondary" type="button" data-action="add-transfer"><i class="bi bi-arrow-left-right me-1"></i>Transfer</button>
        </div></div></div></div>
      <div id="txList"></div>`;

    body.querySelector('#txMonth').addEventListener('change', (e) => { if (e.target.value) { state.month = e.target.value; state.page = 1; loadTransactions(); } });
    body.querySelector('#txType').addEventListener('change', (e) => { state.filter.type = e.target.value; state.page = 1; loadTransactions(); });
    let txTimer = null;
    body.querySelector('#txQuery').addEventListener('input', (e) => { clearTimeout(txTimer); txTimer = setTimeout(() => { state.filter.q = e.target.value; state.page = 1; loadTransactions(); }, 350); });
    body.querySelector('#txAccount').addEventListener('change', (e) => { state.filter.accountId = e.target.value; state.page = 1; loadTransactions(); });
    body.querySelector('[data-action="add-tx"]').addEventListener('click', () => openTransactionForm());
    body.querySelector('[data-action="add-transfer"]').addEventListener('click', () => openTransferForm());
    await loadTransactions();
  }

  async function loadTransactions() {
    const list = body.querySelector('#txList');
    if (!list) return;
    list.innerHTML = loadingState();
    try {
      const [{ rows, count }, transfers] = await Promise.all([
        api.listTransactions({ month: state.month, ...state.filter, page: state.page, pageSize: state.pageSize }),
        api.listTransfers(state.month),
      ]);
      const pages = Math.max(1, Math.ceil(count / state.pageSize));

      const txTable = rows.length
        ? `<div class="table-responsive"><table class="table align-middle mb-0" data-no-search>
            <thead><tr><th>Tanggal</th><th>Keterangan</th><th>Kategori</th><th>Akun</th><th class="text-end">Nominal</th><th class="text-end">Aksi</th></tr></thead>
            <tbody>${rows.map((t) => `<tr>
              <td class="text-nowrap">${escapeHtml(fmtDate(t.transaction_date))}</td>
              <td>${escapeHtml(t.description || '—')}</td>
              <td>${escapeHtml(categoryName(t.category_id))}${t.allocation_id ? `<div class="small text-muted">${escapeHtml(allocInfo(t.allocation_id))}</div>` : ''}</td>
              <td>${escapeHtml(accountName(t.account_id))}</td>
              <td class="text-end text-nowrap fw-bold ${t.transaction_type === 'income' ? 'text-success' : 'text-danger'}">${t.transaction_type === 'income' ? '+' : '−'} ${escapeHtml(formatRupiah(t.amount))}</td>
              <td class="text-end text-nowrap">
                <button class="btn btn-sm btn-outline-secondary" type="button" data-action="edit-tx" data-id="${escapeHtml(t.id)}" aria-label="Ubah"><i class="bi bi-pencil"></i></button>
                <button class="btn btn-sm btn-outline-danger" type="button" data-action="delete-tx" data-id="${escapeHtml(t.id)}" aria-label="Hapus"><i class="bi bi-trash"></i></button></td></tr>`).join('')}</tbody></table></div>
          <div class="d-flex justify-content-between align-items-center mt-3">
            <small class="text-muted">${count} transaksi · halaman ${state.page}/${pages}</small>
            <div class="btn-group">
              <button class="btn btn-sm btn-outline-secondary" type="button" data-action="prev" ${state.page <= 1 ? 'disabled' : ''}><i class="bi bi-chevron-left"></i></button>
              <button class="btn btn-sm btn-outline-secondary" type="button" data-action="next" ${state.page >= pages ? 'disabled' : ''}><i class="bi bi-chevron-right"></i></button></div></div>`
        : emptyState({
            icon: 'bi-receipt',
            title: 'Belum ada transaksi',
            text: activeAccounts().length ? 'Tidak ada transaksi untuk filter ini.' : 'Tambahkan minimal satu akun di tab Akun sebelum mencatat transaksi.',
          });

      const transferTable = transfers.length
        ? `<h2 class="section-title mt-4">Transfer Antar Akun</h2><div class="card"><div class="table-responsive"><table class="table align-middle mb-0">
            <thead><tr><th>Tanggal</th><th>Dari</th><th>Ke</th><th>Tabungan</th><th>Keterangan</th><th class="text-end">Nominal</th><th class="text-end">Aksi</th></tr></thead>
            <tbody>${transfers.map((x) => `<tr><td class="text-nowrap">${escapeHtml(fmtDate(x.transfer_date))}</td>
              <td>${escapeHtml(accountName(x.from_account_id))}</td><td>${escapeHtml(accountName(x.to_account_id))}</td>
              <td>${x.category_id ? `${escapeHtml(categoryName(x.category_id))}${x.allocation_id ? `<div class="small text-muted">${escapeHtml(allocInfo(x.allocation_id))}</div>` : ''}` : '—'}</td>
              <td>${escapeHtml(x.description || '—')}</td><td class="text-end text-nowrap fw-bold">${escapeHtml(formatRupiah(x.amount))}</td>
              <td class="text-end"><button class="btn btn-sm btn-outline-danger" type="button" data-action="delete-transfer" data-id="${escapeHtml(x.id)}" aria-label="Hapus transfer"><i class="bi bi-trash"></i></button></td></tr>`).join('')}</tbody></table></div></div>`
        : '';

      list.innerHTML = `<div class="card"><div class="card-body">${txTable}</div></div>${transferTable}`;

      list.onclick = async (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id } = btn.dataset;
        if (action === 'prev') { state.page -= 1; loadTransactions(); }
        else if (action === 'next') { state.page += 1; loadTransactions(); }
        else if (action === 'edit-tx') openTransactionForm(rows.find((r) => r.id === id));
        else if (action === 'delete-tx') {
          if (await confirmDialog({ title: 'Hapus transaksi?', text: 'Saldo akun akan menyesuaikan. Tindakan ini tidak dapat dibatalkan.' })) {
            try { await api.deleteTransaction(id); showToast('Transaksi dihapus.'); await reloadAll(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); }
          }
        } else if (action === 'delete-transfer') {
          if (await confirmDialog({ title: 'Hapus transfer?', text: 'Saldo kedua akun akan menyesuaikan.' })) {
            try { await api.deleteTransfer(id); showToast('Transfer dihapus.'); await reloadAll(); } catch (err) { showToast(dbErrorMessage(err), 'danger'); }
          }
        }
      };
    } catch (error) {
      list.innerHTML = errorState(error);
    }
  }

  const categoryOptions = (type, selectedId) =>
    opt('', 'Tanpa kategori', !selectedId) +
    state.categories.filter((c) => c.type === type && (c.is_active || c.id === selectedId)).map((c) => opt(c.id, c.name, c.id === selectedId)).join('');

  /* ---------- pilih berdasarkan Kategori / Alokasi (+ slider persentase) ---------- */
  const catType = (id) => state.categories.find((c) => c.id === id)?.type;
  const ownerLabel = (id) => (id ? memberName(id) : 'Bersama');
  const allocLabel = (a) => `${a.budget_name} · ${categoryName(a.category_id)} · ${ownerLabel(a.owner_id)} · ${formatRupiah(a.allocated_amount)}`;
  const allocInfo = (id) => { const a = state.allocations.find((x) => x.allocation_id === id); return a ? `${a.budget_name} · ${ownerLabel(a.owner_id)}` : ''; };
  const bad = (userMessage) => Object.assign(new Error('validasi'), { userMessage });

  const pickerHtml = ({ allocationId, categoryLabel }) => `
    <div data-pick-toggle class="mb-3"><label class="form-label d-block">Pilih berdasarkan</label>
      <div class="btn-group w-100" role="group" aria-label="Pilih berdasarkan">
        <input type="radio" class="btn-check" name="pick_by" id="pickCat" value="category"${allocationId ? '' : ' checked'}><label class="btn btn-outline-secondary" for="pickCat"><i class="bi bi-tag me-1"></i>Kategori</label>
        <input type="radio" class="btn-check" name="pick_by" id="pickAlloc" value="allocation"${allocationId ? ' checked' : ''}><label class="btn btn-outline-secondary" for="pickAlloc"><i class="bi bi-pie-chart me-1"></i>Alokasi anggaran</label></div></div>
    <div data-pane="category" class="mb-3"><label class="form-label" for="fCategory">${categoryLabel}</label><select class="form-select" id="fCategory" name="category_id"></select></div>
    <div data-pane="allocation" class="mb-3 d-none"><label class="form-label" for="fAlloc">Alokasi</label><select class="form-select" id="fAlloc" name="allocation_id"></select>
      <div class="form-text" data-alloc-hint></div></div>
    ${allocationPanelHtml()}`;

  /** getType(): 'income' | 'expense' | 'saving' (transfer). current: { allocation_id, category_id, amount } saat mengubah. */
  function wirePicker(form, { getType, dateName, current = null }) {
    const q = (sel) => form.querySelector(sel);
    const catSel = q('#fCategory'); const allocSel = q('#fAlloc'); const hint = q('[data-alloc-hint]');
    const amount = form.elements.amount; const dateEl = form.elements[dateName];
    const mode = () => form.elements.pick_by.value;
    const allocKind = () => { const t = getType(); return t === 'income' ? null : t === 'saving' ? 'saving' : 'expense'; };
    const findAlloc = () => state.allocations.find((a) => a.allocation_id === allocSel.value);
    const original = current?.allocation_id ?? null;
    let selected = original ?? '';

    const slider = bindAllocationSlider({
      amountInput: amount, panel: q('[data-alloc-panel]'),
      getAlloc: () => {
        if (!allocKind() || mode() !== 'allocation') return null;
        const a = findAlloc(); if (!a) return null;
        const total = Number(a.allocated_amount);
        const own = original && current?.allocation_id === a.allocation_id ? Number(current.amount) : 0;
        return { total, left: total - Number(a.spent_amount) + own };
      },
    });

    function renderCategory(sel) { catSel.innerHTML = categoryOptions(getType(), sel); }
    function renderAllocations() {
      const kind = allocKind(); const day = dateEl.value;
      const items = state.allocations.filter((a) => kind && catType(a.category_id) === kind
        && (a.allocation_id === original || (a.status === 'active' && (!day || (day >= a.start_date && day <= a.end_date)))));
      if (!items.some((a) => a.allocation_id === selected)) selected = '';
      allocSel.innerHTML = opt('', '— Pilih alokasi —', !selected) + items.map((a) => opt(a.allocation_id, allocLabel(a), a.allocation_id === selected)).join('');
      allocSel.value = selected;
      hint.textContent = items.length ? 'Kategori mengikuti alokasi yang dipilih. Geser slider untuk mengisi nominal sebagai persen dari alokasi.'
        : 'Belum ada alokasi aktif untuk tanggal ini. Buat anggaran dan alokasi di tab Anggaran.';
    }
    function applyMode() {
      const noAlloc = allocKind() === null;
      if (noAlloc && mode() === 'allocation') form.elements.pick_by.value = 'category';
      q('[data-pick-toggle]').classList.toggle('d-none', noAlloc);
      const byAlloc = mode() === 'allocation';
      q('[data-pane="category"]').classList.toggle('d-none', byAlloc);
      q('[data-pane="allocation"]').classList.toggle('d-none', !byAlloc);
      allocSel.required = byAlloc;
      slider.refresh();
    }

    form.querySelectorAll('[name="pick_by"]').forEach((r) => r.addEventListener('change', applyMode));
    allocSel.addEventListener('change', () => { selected = allocSel.value; slider.refresh(); });
    dateEl.addEventListener('change', () => { renderAllocations(); slider.refresh(); });
    renderCategory(current?.category_id);
    renderAllocations();
    applyMode();

    return {
      onTypeChange() { renderCategory(null); selected = ''; renderAllocations(); applyMode(); },
      read() {
        if (allocKind() && mode() === 'allocation') {
          const a = findAlloc();
          if (!a) throw bad('Pilih alokasi anggaran.');
          return { allocation_id: a.allocation_id, category_id: a.category_id };
        }
        return { allocation_id: null, category_id: catSel.value || null };
      },
    };
  }

  function openTransactionForm(tx = null) {
    if (!activeAccounts().length && !tx) {
      showToast('Tambahkan akun terlebih dahulu di tab Akun.', 'warning');
      return;
    }
    const type = tx?.transaction_type ?? 'expense';
    const accountOptions = state.accounts.filter((a) => a.is_active || a.id === tx?.account_id).map((a) => opt(a.id, accountLabel(a), a.id === tx?.account_id)).join('');
    let picker = null;
    const { form } = formModal({
      title: tx ? 'Ubah Transaksi' : 'Tambah Transaksi',
      bodyHtml: `
        ${tx ? '' : scanBoxHtml()}
        <div class="mb-3"><label class="form-label" for="fType">Jenis</label>
          <select class="form-select" id="fType" name="transaction_type" required>${opt('expense', 'Pengeluaran', type === 'expense')}${opt('income', 'Pemasukan', type === 'income')}</select></div>
        ${pickerHtml({ allocationId: tx?.allocation_id, categoryLabel: 'Kategori' })}
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="fAmount">Nominal (Rp)</label>
            <input class="form-control" id="fAmount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" value="${escapeHtml(tx?.amount ?? '')}" required>
            <div class="invalid-feedback">Nominal harus lebih dari 0.</div></div>
          <div class="col-sm-6"><label class="form-label" for="fDate">Tanggal</label>
            <input class="form-control" id="fDate" name="transaction_date" type="date" value="${escapeHtml(tx?.transaction_date ?? todayISO())}" required></div></div>
        <div class="mb-3"><label class="form-label" for="fAccount">Akun</label>
          <select class="form-select" id="fAccount" name="account_id" required>${accountOptions}</select></div>
        <div class="mb-1"><label class="form-label" for="fDesc">Keterangan</label>
          <input class="form-control" id="fDesc" name="description" maxlength="200" value="${escapeHtml(tx?.description ?? '')}"></div>`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = {
          transaction_type: d.get('transaction_type'),
          amount: Number(d.get('amount')),
          transaction_date: d.get('transaction_date'),
          account_id: d.get('account_id'),
          description: d.get('description').trim() || null,
          ...picker.read(),
        };
        if (tx) await api.updateTransaction(tx.id, payload);
        else await api.createTransaction(payload);
        showToast(tx ? 'Transaksi diperbarui.' : 'Transaksi dicatat.');
        await reloadAll();
      },
    });
    picker = wirePicker(form, { getType: () => form.querySelector('#fType').value, dateName: 'transaction_date', current: tx });
    form.querySelector('#fType').addEventListener('change', () => picker.onTypeChange());
    if (!tx) wireScan(form);
  }

  /* ---------- scan struk (OCR di perangkat; gambar tidak disimpan) ---------- */
  const scanBoxHtml = () => `<div class="scan-box mb-3" data-scan>
      <div class="d-flex flex-wrap gap-2 align-items-center">
        <label class="btn btn-outline-secondary btn-sm mb-0"><i class="bi bi-camera me-1"></i>Foto struk<input type="file" accept="image/*" capture="environment" hidden data-scan-input></label>
        <label class="btn btn-outline-secondary btn-sm mb-0"><i class="bi bi-image me-1"></i>Pilih dari galeri<input type="file" accept="image/*" hidden data-scan-input></label>
        <span class="small text-muted">Dibaca di perangkat ini; gambar tidak diunggah dan tidak disimpan.</span></div>
      <div class="progress mt-2 d-none" style="height:.4rem" data-scan-progress><div class="progress-bar" style="width:0%"></div></div>
      <div class="small mt-2" data-scan-status aria-live="polite"></div></div>`;

  function wireScan(form) {
    const box = form.querySelector('[data-scan]');
    const status = box.querySelector('[data-scan-status]'); const bar = box.querySelector('[data-scan-progress]');
    const inputs = [...box.querySelectorAll('[data-scan-input]')];
    const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
    const setAmount = (v) => { form.elements.amount.value = String(v); fire(form.elements.amount, 'input'); };
    const busy = (on) => { inputs.forEach((i) => { i.disabled = on; }); bar.classList.toggle('d-none', !on); };

    inputs.forEach((input) => input.addEventListener('change', async () => {
      const file = input.files?.[0]; input.value = '';
      if (!file) return;
      busy(true); status.className = 'small mt-2 text-muted'; status.textContent = 'Memulai…';
      try {
        const r = await scanReceipt(file, (p, msg) => { bar.firstElementChild.style.width = `${Math.round(p * 100)}%`; status.textContent = `${msg} ${Math.round(p * 100)}%`; });
        if (!form.isConnected) return;
        const type = form.querySelector('#fType');
        if (type.value !== 'expense') { type.value = 'expense'; fire(type, 'change'); }
        const found = [];
        if (r.total) { setAmount(r.total); found.push(`total ${formatRupiah(r.total)}`); }
        if (r.date) { form.elements.transaction_date.value = r.date; fire(form.elements.transaction_date, 'change'); found.push(`tanggal ${fmtDate(r.date)}`); }
        if (r.merchant && !form.elements.description.value.trim()) { form.elements.description.value = r.merchant; found.push(`toko ${r.merchant}`); }
        status.className = `small mt-2 ${found.length ? 'text-success' : 'text-warning-emphasis'}`;
        status.innerHTML = found.length
          ? `<i class="bi bi-check-circle me-1"></i>Terbaca: ${found.map(escapeHtml).join(', ')}. <strong>Periksa kembali sebelum menyimpan.</strong>`
          : '<i class="bi bi-exclamation-triangle me-1"></i>Struk tidak terbaca. Coba foto lebih terang, lurus, dan tidak buram, atau isi manual.';
        const others = r.candidates.filter((c) => c.value !== r.total);
        if (others.length) {
          status.insertAdjacentHTML('beforeend', `<div class="mt-1">Total lain? ${others.map((c) => `<button type="button" class="btn btn-sm btn-outline-secondary py-0 me-1" data-scan-cand="${c.value}">${escapeHtml(formatRupiah(c.value))}</button>`).join('')}</div>`);
          status.querySelectorAll('[data-scan-cand]').forEach((b) => b.addEventListener('click', () => setAmount(b.dataset.scanCand)));
        }
      } catch (error) {
        if (form.isConnected) { status.className = 'small mt-2 text-danger'; status.textContent = error.message || 'Gagal membaca struk.'; }
      } finally { if (form.isConnected) busy(false); }
    }));
  }

  function openTransferForm() {
    const accounts = activeAccounts();
    if (accounts.length < 2) {
      showToast('Transfer membutuhkan minimal dua akun aktif.', 'warning');
      return;
    }
    const options = () => accounts.map((a) => opt(a.id, accountLabel(a))).join('');
    let picker = null;
    const { form } = formModal({
      title: 'Transfer Antar Akun',
      bodyHtml: `
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="tFrom">Dari akun</label><select class="form-select" id="tFrom" name="from_account_id" required>${options()}</select></div>
          <div class="col-sm-6"><label class="form-label" for="tTo">Ke akun</label>
            <select class="form-select" id="tTo" name="to_account_id" required>${accounts.map((a, i) => opt(a.id, accountLabel(a), i === 1)).join('')}</select></div></div>
        ${pickerHtml({ allocationId: null, categoryLabel: 'Kategori tabungan (opsional)' })}
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="tAmount">Nominal (Rp)</label>
            <input class="form-control" id="tAmount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required>
            <div class="invalid-feedback">Nominal harus lebih dari 0.</div></div>
          <div class="col-sm-6"><label class="form-label" for="tDate">Tanggal</label>
            <input class="form-control" id="tDate" name="transfer_date" type="date" value="${todayISO()}" required></div></div>
        <div class="mb-1"><label class="form-label" for="tDesc">Keterangan</label><input class="form-control" id="tDesc" name="description" maxlength="200"></div>
        <p class="small text-muted mt-3 mb-0">Transfer tidak dihitung sebagai pemasukan atau pengeluaran keluarga. Bila memakai kategori atau alokasi Tabungan, jumlahnya dihitung sebagai "terpakai" pada anggaran.</p>`,
      submitLabel: 'Transfer',
      onSubmit: async (f) => {
        const d = new FormData(f);
        if (d.get('from_account_id') === d.get('to_account_id')) {
          throw bad('Akun asal dan tujuan tidak boleh sama.');
        }
        await api.createTransfer({
          from_account_id: d.get('from_account_id'),
          to_account_id: d.get('to_account_id'),
          amount: Number(d.get('amount')),
          transfer_date: d.get('transfer_date'),
          description: d.get('description').trim() || null,
          ...picker.read(),
        });
        showToast('Transfer dicatat.');
        await reloadAll();
      },
    });
    picker = wirePicker(form, { getType: () => 'saving', dateName: 'transfer_date' });
  }

  /* ---------- Akun ---------- */
  async function renderAccounts() {
    const balanceOf = (id) => state.balances.find((b) => b.account_id === id)?.current_balance;
    body.innerHTML = `
      <div class="d-flex justify-content-between align-items-center mb-3"><h2 class="section-title mb-0">Daftar Akun</h2>
        <button class="btn btn-navy" type="button" data-action="add-account"><i class="bi bi-plus-lg me-1"></i>Tambah Akun</button></div>
      <div class="card"><div class="card-body">${state.accounts.length
        ? `<div class="table-responsive"><table class="table align-middle mb-0"><thead><tr><th>Nama</th><th>Jenis</th><th>Pemilik</th>
            <th class="text-end">Saldo Saat Ini</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>
            ${state.accounts.map((a) => `<tr><td class="fw-bold">${escapeHtml(a.name)}</td><td>${escapeHtml(ACCOUNT_TYPES[a.account_type])}</td>
              <td>${escapeHtml(a.owner_id ? memberName(a.owner_id) : 'Bersama')}</td>
              <td class="text-end">${escapeHtml(formatRupiah(balanceOf(a.id)))}</td>
              <td>${a.is_active ? '<span class="badge text-bg-success">Aktif</span>' : '<span class="badge text-bg-secondary">Nonaktif</span>'}</td>
              <td class="text-end"><button class="btn btn-sm btn-outline-secondary" type="button" data-action="edit-account" data-id="${escapeHtml(a.id)}" aria-label="Ubah"><i class="bi bi-pencil"></i></button></td></tr>`).join('')}
            </tbody></table></div>`
        : emptyState({ icon: 'bi-bank', title: 'Belum ada akun', text: 'Tambahkan rekening bank, dompet tunai, atau e-wallet untuk mulai mencatat transaksi.' })}</div></div>`;

    body.querySelector('[data-action="add-account"]').addEventListener('click', () => openAccountForm());
    body.querySelectorAll('[data-action="edit-account"]').forEach((btn) =>
      btn.addEventListener('click', () => openAccountForm(state.accounts.find((a) => a.id === btn.dataset.id))));
  }

  function openAccountForm(account = null) {
    formModal({
      title: account ? 'Ubah Akun' : 'Tambah Akun',
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="aName">Nama akun</label>
          <input class="form-control" id="aName" name="name" maxlength="80" placeholder="mis. BCA, Cash, GoPay" value="${escapeHtml(account?.name ?? '')}" required>
          <div class="invalid-feedback">Nama akun wajib diisi.</div></div>
        <div class="row g-3 mb-3">
          <div class="col-sm-6"><label class="form-label" for="aType">Jenis</label>
            <select class="form-select" id="aType" name="account_type" required>${Object.entries(ACCOUNT_TYPES).map(([v, l]) => opt(v, l, account?.account_type === v)).join('')}</select></div>
          <div class="col-sm-6"><label class="form-label" for="aOwner">Pemilik</label>
            <select class="form-select" id="aOwner" name="owner_id">${opt('', 'Bersama', !account?.owner_id)}${state.members.map((m) => opt(m.user_id, m.full_name ?? 'Tanpa nama', account?.owner_id === m.user_id)).join('')}</select></div></div>
        <div class="mb-3"><label class="form-label" for="aBalance">Saldo awal (Rp)</label>
          <input class="form-control" id="aBalance" name="initial_balance" type="number" step="0.01" inputmode="decimal" value="${escapeHtml(account?.initial_balance ?? 0)}" required>
          ${account ? '<div class="form-text">Mengubah saldo awal ikut mengubah saldo saat ini.</div>' : ''}</div>
        ${account ? `<div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="aActive" name="is_active" ${account.is_active ? 'checked' : ''}>
          <label class="form-check-label" for="aActive">Akun aktif</label></div>` : ''}`,
      onSubmit: async (f) => {
        const d = new FormData(f);
        const payload = {
          name: d.get('name').trim(),
          account_type: d.get('account_type'),
          owner_id: d.get('owner_id') || null,
          initial_balance: Number(d.get('initial_balance') || 0),
        };
        if (account) {
          payload.is_active = f.querySelector('#aActive').checked;
          await api.updateAccount(account.id, payload);
        } else {
          await api.createAccount(payload);
        }
        showToast(account ? 'Akun diperbarui.' : 'Akun ditambahkan.');
        await reloadAll();
      },
    });
  }

  /* ---------- Kategori ---------- */
  async function renderCategories() {
    const column = (type) => {
      const items = state.categories.filter((c) => c.type === type);
      return `<div class="col-md-4"><div class="card h-100"><div class="card-body">
        <div class="d-flex justify-content-between align-items-center mb-2"><h2 class="section-title mb-0">${TYPE_LABEL[type]}</h2>
          <button class="btn btn-sm btn-outline-secondary" type="button" data-action="add-category" data-type="${type}"><i class="bi bi-plus-lg me-1"></i>Tambah</button></div>
        ${type === 'saving' ? '<p class="small text-muted">Dipakai pada transfer antar akun; jumlahnya dihitung sebagai bagian anggaran.</p>' : ''}
        ${items.length
          ? `<ul class="list-group list-group-flush">${items.map((c) => `<li class="list-group-item d-flex justify-content-between align-items-center px-0">
              <span class="${c.is_active ? '' : 'text-muted text-decoration-line-through'}">${escapeHtml(c.name)}</span>
              <button class="btn btn-sm btn-outline-secondary" type="button" data-action="edit-category" data-id="${escapeHtml(c.id)}" aria-label="Ubah"><i class="bi bi-pencil"></i></button></li>`).join('')}</ul>`
          : '<p class="text-muted mb-0">Belum ada kategori.</p>'}
      </div></div></div>`;
    };

    body.innerHTML = `${state.categories.length ? '' : `<div class="card mb-3"><div class="card-body">${emptyState({
        icon: 'bi-tags', title: 'Belum ada kategori',
        text: 'Buat kategori standar sebagai titik awal (bisa diubah kapan saja), atau tambahkan sendiri.',
        actionHtml: '<button class="btn btn-gold" type="button" data-action="seed-categories"><i class="bi bi-magic me-1"></i>Buat Kategori Standar</button>',
      })}</div></div>`}
      <div class="row g-3">${column('expense')}${column('income')}${column('saving')}</div>`;

    body.querySelector('[data-action="seed-categories"]')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        await api.createCategories(STANDARD_CATEGORIES);
        showToast('Kategori standar dibuat.');
        await reloadAll();
      } catch (error) {
        showToast(dbErrorMessage(error), 'danger');
        e.currentTarget.disabled = false;
      }
    });
    body.querySelectorAll('[data-action="add-category"]').forEach((b) => b.addEventListener('click', () => openCategoryForm(null, b.dataset.type)));
    body.querySelectorAll('[data-action="edit-category"]').forEach((b) =>
      b.addEventListener('click', () => openCategoryForm(state.categories.find((c) => c.id === b.dataset.id))));
  }

  function openCategoryForm(category = null, type = 'expense') {
    formModal({
      title: category ? 'Ubah Kategori' : `Tambah Kategori ${TYPE_LABEL[type]}`,
      bodyHtml: `
        <div class="mb-3"><label class="form-label" for="cName">Nama kategori</label>
          <input class="form-control" id="cName" name="name" maxlength="60" value="${escapeHtml(category?.name ?? '')}" required>
          <div class="invalid-feedback">Nama kategori wajib diisi.</div></div>
        ${category ? `<div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="cActive" name="is_active" ${category.is_active ? 'checked' : ''}>
          <label class="form-check-label" for="cActive">Kategori aktif</label></div>
          <p class="small text-muted mt-2 mb-0">Kategori yang sudah dipakai tidak dihapus agar histori tetap utuh; nonaktifkan saja.</p>` : ''}`,
      onSubmit: async (f) => {
        const name = new FormData(f).get('name').trim();
        if (category) await api.updateCategory(category.id, { name, is_active: f.querySelector('#cActive').checked });
        else await api.createCategories([{ name, type }]);
        showToast(category ? 'Kategori diperbarui.' : 'Kategori ditambahkan.');
        await reloadAll();
      },
    });
  }

  /* ---------- start ---------- */
  body.innerHTML = loadingState();
  try {
    await loadRefs();
  } catch (error) {
    body.innerHTML = errorState(error);
    return;
  }
  await show();
}
