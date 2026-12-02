// Tab perencanaan Financial: Anggaran (+alokasi), Dana Darurat (+kontribusi), Kewajiban (+pembayaran).
// Menggunakan mesin crud.js; semua angka turunan (terpakai, saldo, sisa) dihitung view database.
import { mountSection, esc, fmtDate, rupiah, sub, selectOptions, labelOf, stat, bar, num, bad } from './crud.js';
import { listRows, updateRow } from '../data/common.js';
import { todayISO } from '../utils.js';

const BUDGET_STATUS = { draft: ['Draf', 'secondary'], active: ['Aktif', 'success'], closed: ['Ditutup', 'dark'] };
const PERIOD = { weekly: 'Mingguan', monthly: 'Bulanan', yearly: 'Tahunan', months: 'Per N bulan (2 bulan, 3 bulan sekali, dst.)' };
const periodLabel = (r) => (r.period_type === 'months' ? `Setiap ${r.period_months} bulan` : PERIOD[r.period_type]);
const FUND_STATUS = { active: ['Berjalan', 'primary'], achieved: ['Tercapai', 'success'], paused: ['Dijeda', 'warning'], closed: ['Ditutup', 'dark'] };
const CONTRIB = { deposit: ['Setoran', 'success'], withdrawal: ['Penarikan', 'warning'] };
const OBL_TYPE = { debt: 'Utang', installment: 'Cicilan', bill: 'Tagihan', other: 'Lainnya' };
const OBL_STATUS = { active: ['Aktif', 'primary'], paid: ['Lunas', 'success'], overdue: ['Terlambat', 'danger'], cancelled: ['Dibatalkan', 'dark'] };
const FREQ = { once: 'Sekali', weekly: 'Mingguan', monthly: 'Bulanan', yearly: 'Tahunan' };

const dateOrder = (p) => { if (p.start_date && p.end_date && p.end_date < p.start_date) throw Object.assign(new Error('v'), { userMessage: 'Tanggal akhir tidak boleh sebelum tanggal mulai.' }); };

function detailShell(body, env, title, subtitle) {
  body.innerHTML = `<button class="btn btn-outline-secondary mb-3" type="button" data-back><i class="bi bi-arrow-left me-1"></i>Kembali</button>
    <div class="card mb-3"><div class="card-body"><h2 class="h4 mb-1">${esc(title)}</h2><div class="text-muted">${subtitle}</div></div></div><div data-sub></div>`;
  body.querySelector('[data-back]').addEventListener('click', () => { env.page.open = null; env.refresh(); });
  return body.querySelector('[data-sub]');
}

/* ---------- Anggaran ---------- */
// Total anggaran = jumlah alokasi. Ekuivalen per bulan: bulanan ×1, tahunan ÷12, mingguan ×52÷12, per N bulan ÷N.
const MONTH_FACTOR = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 };
const monthlyFactor = (r) => (r.period_type === 'months' ? 1 / (Number(r.period_months) || 1) : MONTH_FACTOR[r.period_type] ?? 1);
const budgetValidate = (p) => {
  dateOrder(p);
  if (p.period_type === 'months') {
    const n = Number(p.period_months);
    if (!Number.isInteger(n) || n < 2 || n > 120) throw bad('Jumlah bulan per periode harus bilangan bulat 2–120.');
  } else p.period_months = null;
};
const NO_OWNER = '_none';
const ownerKey = (a) => a.owner_id ?? NO_OWNER;
const ownerName = (env, key) => (key === NO_OWNER ? 'Bersama' : env.members.find((m) => m.user_id === key)?.full_name ?? 'Anggota');

/** Map budget_id -> { total, byOwner: Map(ownerKey -> jumlah) } */
function totalsByBudget(allocs) {
  const out = new Map();
  allocs.forEach((a) => {
    const t = out.get(a.budget_id) ?? { total: 0, byOwner: new Map() };
    const amt = Number(a.allocated_amount);
    t.total += amt; t.byOwner.set(ownerKey(a), (t.byOwner.get(ownerKey(a)) ?? 0) + amt);
    out.set(a.budget_id, t);
  });
  return out;
}

/** Kartu total per pemilik. Alokasi "Bersama" dibagi rata ke semua anggota (bagi 2 untuk Adit & Ryka) dan ditambahkan
 *  ke total tiap anggota; kartu "Bersama" tetap tampil sebagai informasi (bukan untuk dijumlahkan lagi). */
function ownerStats(env, byOwner, suffix) {
  const n = Math.max(env.members.length, 1);
  const shared = byOwner.get(NO_OWNER) ?? 0;
  const cards = env.members.map((m) => stat('bi-person', `${ownerName(env, m.user_id)}${suffix}`, rupiah((byOwner.get(m.user_id) ?? 0) + shared / n),
    shared > 0 ? `Pribadi ${rupiah(byOwner.get(m.user_id) ?? 0)} + Bersama ${rupiah(shared)} ÷ ${n}` : ''));
  if (shared > 0) cards.push(stat('bi-people', `Bersama${suffix}`, rupiah(shared), `Dibagi rata ke ${n} anggota (sudah termasuk di atas)`));
  return cards.join('');
}

export async function renderBudgets(body, env) {
  const open = env.page.open;
  if (!open) {
    await mountSection(body, {
      table: 'budgets', noun: 'anggaran', addLabel: 'Anggaran Baru', order: [['start_date', false]], validate: budgetValidate,
      intro: 'Nominal anggaran adalah jumlah alokasi per kategori (dan per pemilik). Isi alokasinya lewat tombol "Buka alokasi". "Terpakai" dihitung otomatis dari transaksi dan transfer tabungan.',
      empty: { icon: 'bi-clipboard-data', title: 'Belum ada anggaran', text: 'Buat anggaran bulanan, lalu bagi ke kategori pengeluaran atau tabungan.' },
      deleteNote: 'Alokasi anggaran ikut terhapus.',
      loadOptions: async () => ({ _totals: totalsByBudget(await listRows('budget_allocations')) }),
      summary: (rows, e) => {
        const today = todayISO();
        const live = rows.filter((r) => r.status === 'active' && r.start_date <= today && today <= r.end_date);
        const monthly = new Map(); let sum = 0;
        live.forEach((r) => {
          const f = monthlyFactor(r);
          (e.opts._totals.get(r.id)?.byOwner ?? new Map()).forEach((amt, k) => { monthly.set(k, (monthly.get(k) ?? 0) + amt * f); sum += amt * f; });
        });
        return stat('bi-calendar-month', 'Total anggaran per bulan', rupiah(sum), `${live.length} anggaran aktif · tahunan ÷ 12`, 'col-12 col-lg-3') + ownerStats(e, monthly, ' / bulan');
      },
      actions: [{ action: 'open', icon: 'bi-box-arrow-in-right', cls: 'success', label: 'Buka alokasi', run: (r) => { env.page.open = r; env.refresh(); } }],
      fields: [{ name: 'name', label: 'Nama', required: true, max: 100, placeholder: 'mis. Anggaran Desember 2026' }, { name: 'period_type', label: 'Periode', type: 'select', options: selectOptions(PERIOD), default: 'monthly', col: 'col-sm-6' },
        { name: 'status', label: 'Status', type: 'select', options: selectOptions(BUDGET_STATUS), default: 'draft', col: 'col-sm-6' },
        { name: 'period_months', label: 'Jumlah bulan per periode', type: 'number', min: 2, maxValue: 120, step: 1, showWhen: { field: 'period_type', equals: 'months' }, col: 'col-sm-6', help: 'Mis. 3 = anggaran untuk 3 bulan sekali. Atur tanggal Mulai–Selesai selama periode itu.' },
        { name: 'start_date', label: 'Mulai', type: 'date', required: true, col: 'col-sm-6' }, { name: 'end_date', label: 'Selesai', type: 'date', required: true, col: 'col-sm-6' }],
      columns: [{ label: 'Anggaran', render: (r) => `<div class="fw-bold">${esc(r.name)}</div>${sub(periodLabel(r))}` },
        { label: 'Nominal', cls: 'text-nowrap', render: (r, e) => {
          const t = e.opts._totals.get(r.id);
          if (!t) return '<span class="text-muted">Belum ada alokasi</span>';
          const owners = [...t.byOwner.entries()].map(([k, v]) => `${ownerName(e, k)} ${rupiah(v)}`).join(' · ');
          const perMonth = r.period_type !== 'monthly' ? `≈ ${rupiah(t.total * monthlyFactor(r))} / bulan` : '';
          return `<div class="fw-bold">${esc(rupiah(t.total))}</div>${perMonth ? `<div class="small text-muted">${esc(perMonth)}</div>` : ''}<div class="small text-muted">${esc(owners)}</div>`;
        } },
        { label: 'Rentang', render: (r) => `${esc(fmtDate(r.start_date))} – ${esc(fmtDate(r.end_date))}` },
        { label: 'Status', render: (r) => labelOf(BUDGET_STATUS, r.status) }],
    }, { ...env });
    return;
  }
  const box = detailShell(body, env, open.name, `${esc(periodLabel(open))} · ${esc(fmtDate(open.start_date))} – ${esc(fmtDate(open.end_date))}`);
  await mountSection(box, {
    table: 'budget_allocations', noun: 'alokasi', addLabel: 'Alokasi Baru', order: [['created_at', true]],
    intro: 'Satu kategori boleh dialokasikan terpisah untuk tiap pemilik (mis. Makanan untuk Adit dan untuk Ryka). Saat mencatat transaksi atau transfer, pilih alokasinya agar terhitung tepat; yang hanya memilih kategori dihitung otomatis bila kategorinya punya satu alokasi saja.',
    loadOptions: async () => {
      const [cats, progress] = await Promise.all([listRows('transaction_categories', { order: [['name', true]] }), listRows('v_budget_progress', { eq: { budget_id: open.id } })]);
      return {
        category_id: cats.filter((c) => (c.type === 'expense' || c.type === 'saving') && c.is_active).map((c) => ({ value: c.id, label: c.type === 'saving' ? `${c.name} (Tabungan)` : c.name })),
        _cats: new Map(cats.map((c) => [c.id, c])), _spent: new Map(progress.map((p) => [p.allocation_id, Number(p.spent_amount)])),
      };
    },
    empty: { icon: 'bi-pie-chart', title: 'Belum ada alokasi', text: 'Tambahkan alokasi per kategori pengeluaran atau tabungan. Buat kategori dulu di tab Kategori bila belum ada.' },
    summary: (rows, e) => {
      const alloc = rows.reduce((t, r) => t + Number(r.allocated_amount), 0); const spent = rows.reduce((t, r) => t + (e.opts._spent.get(r.id) ?? 0), 0);
      const byOwner = new Map(); rows.forEach((r) => byOwner.set(ownerKey(r), (byOwner.get(ownerKey(r)) ?? 0) + Number(r.allocated_amount)));
      return stat('bi-clipboard-data', 'Total Anggaran', rupiah(alloc)) + stat('bi-cash-stack', 'Terpakai', rupiah(spent)) + stat('bi-wallet2', 'Sisa', rupiah(alloc - spent), alloc - spent < 0 ? 'Melebihi anggaran' : '')
        + (rows.length ? ownerStats(e, byOwner, ' (alokasi)') : '');
    },
    fields: [{ name: 'category_id', label: 'Kategori (pengeluaran / tabungan)', type: 'ref', required: true },
      { name: 'owner_id', label: 'Pemilik alokasi', type: 'member', blankLabel: 'Bersama', col: 'col-sm-6' },
      { name: 'allocated_amount', label: 'Alokasi (Rp)', type: 'number', min: 0, required: true, col: 'col-sm-6' }, { name: 'notes', label: 'Catatan', max: 200 }],
    columns: [{ label: 'Kategori', render: (r, e) => { const c = e.opts._cats.get(r.category_id); return `<div class="fw-bold">${esc(c?.name ?? '—')}</div>${c?.type === 'saving' ? '<span class="badge text-bg-info">Tabungan</span> ' : ''}${sub(r.notes)}`; } },
      { label: 'Pemilik', render: (r, e) => esc(r.owner_id ? e.memberName(r.owner_id) : 'Bersama') },
      { label: 'Alokasi', render: (r) => esc(rupiah(r.allocated_amount)) },
      { label: 'Terpakai', render: (r, e) => { const sp = e.opts._spent.get(r.id) ?? 0; const pct = Number(r.allocated_amount) ? Math.round(sp / Number(r.allocated_amount) * 1000) / 10 : 0;
        return `${esc(rupiah(sp))}<div class="${pct > 100 ? 'text-danger' : ''}">${bar(Math.min(pct, 100), false)}${pct > 100 ? ` <small class="text-danger fw-bold">${num(pct)}%</small>` : ''}</div>`; } }],
  }, { ...env, fixed: { budget_id: open.id } });
}

/* ---------- Dana darurat ---------- */
export async function renderFunds(body, env) {
  const open = env.page.open;
  if (!open) {
    await mountSection(body, {
      table: 'emergency_funds', source: 'v_emergency_fund_progress', idKey: 'emergency_fund_id', noun: 'dana darurat', addLabel: 'Dana Darurat Baru', order: [['name', true]],
      intro: 'Saldo dihitung dari setoran dikurangi penarikan pada riwayat kontribusi (tidak diketik manual).',
      empty: { icon: 'bi-safe', title: 'Belum ada dana darurat', text: 'Buat target dana darurat, lalu catat setoran dan penarikan.' },
      deleteNote: 'Dana yang sudah punya riwayat kontribusi tidak dapat dihapus; hapus kontribusinya terlebih dulu atau ubah status menjadi Ditutup.',
      actions: [{ action: 'open', icon: 'bi-box-arrow-in-right', cls: 'success', label: 'Buka kontribusi', run: (r) => { env.page.open = r; env.refresh(); } }],
      summary: (rows) => { const act = rows.filter((r) => r.status !== 'closed'); return stat('bi-safe', 'Total Saldo', rupiah(act.reduce((s, r) => s + Number(r.current_amount), 0))) + stat('bi-bullseye', 'Total Target', rupiah(act.reduce((s, r) => s + Number(r.target_amount), 0))); },
      fields: [{ name: 'name', label: 'Nama', required: true, max: 100 }, { name: 'target_amount', label: 'Target (Rp)', type: 'number', min: 0, required: true, col: 'col-sm-6' }, { name: 'target_date', label: 'Target tanggal', type: 'date', col: 'col-sm-6' },
        { name: 'status', label: 'Status', type: 'select', options: selectOptions(FUND_STATUS), default: 'active' }, { name: 'notes', label: 'Catatan', max: 300 }],
      columns: [{ label: 'Dana', render: (r) => `<div class="fw-bold">${esc(r.name)}</div>${sub(r.target_date ? `target ${fmtDate(r.target_date)}` : '')}` },
        { label: 'Saldo', render: (r) => `${esc(rupiah(r.current_amount))}<br><small class="text-muted">dari ${esc(rupiah(r.target_amount))}</small>` },
        { label: 'Progres', render: (r) => { const p = Number(r.target_amount) ? Math.min(Math.round(Number(r.current_amount) / Number(r.target_amount) * 1000) / 10, 100) : 0; return bar(p, p >= 100); } },
        { label: 'Status', render: (r) => labelOf(FUND_STATUS, r.status) }],
    }, { ...env });
    return;
  }
  const box = detailShell(body, env, open.name, `Target ${esc(rupiah(open.target_amount))}`);
  await mountSection(box, {
    table: 'emergency_fund_contributions', noun: 'kontribusi', addLabel: 'Setoran / Penarikan', order: [['contribution_date', false], ['created_at', false]],
    empty: { icon: 'bi-arrow-left-right', title: 'Belum ada kontribusi', text: 'Catat setoran atau penarikan dana darurat.' },
    formNote: 'Ini pencatatan dana darurat saja; tidak mengubah saldo akun. Catat juga transfer di tab Transaksi bila perlu.',
    fields: [{ name: 'contribution_type', label: 'Jenis', type: 'select', options: selectOptions(CONTRIB), default: 'deposit', col: 'col-sm-6' }, { name: 'contribution_date', label: 'Tanggal', type: 'date', required: true, default: todayISO(), col: 'col-sm-6' },
      { name: 'amount', label: 'Jumlah (Rp)', type: 'number', min: 0.01, required: true }, { name: 'notes', label: 'Catatan', max: 200 }],
    columns: [{ label: 'Tanggal', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.contribution_date)) }, { label: 'Jenis', render: (r) => labelOf(CONTRIB, r.contribution_type) },
      { label: 'Jumlah', render: (r) => esc(rupiah(r.amount)) }, { label: 'Catatan', render: (r) => esc(r.notes ?? '') }],
  }, { ...env, fixed: { emergency_fund_id: open.emergency_fund_id } });
}

/* ---------- Kewajiban ---------- */
export async function renderObligations(body, env) {
  const open = env.page.open;
  if (!open) {
    await mountSection(body, {
      table: 'financial_obligations', source: 'v_obligation_status', idKey: 'obligation_id', noun: 'kewajiban', addLabel: 'Kewajiban Baru', order: [['due_date', true]],
      intro: 'Sisa kewajiban = total − pembayaran yang dicatat. Pembayaran di sini hanya pencatatan; catat juga pengeluarannya di tab Transaksi agar saldo akun berkurang.',
      empty: { icon: 'bi-receipt-cutoff', title: 'Belum ada kewajiban', text: 'Catat utang, cicilan, atau tagihan rutin beserta jatuh temponya.' },
      deleteNote: 'Kewajiban yang sudah punya pembayaran tidak dapat dihapus; hapus pembayarannya dulu atau tandai Dibatalkan.',
      actions: [
        { action: 'open', icon: 'bi-box-arrow-in-right', cls: 'success', label: 'Buka pembayaran', run: (r) => { env.page.open = r; env.refresh(); } },
        { action: 'paid', icon: 'bi-check2-circle', cls: 'primary', label: 'Tandai lunas', when: (r) => ['active', 'overdue'].includes(r.status), run: (r, e) => e.guard(() => updateRow('financial_obligations', r.id, { status: 'paid' }), 'Ditandai lunas.') },
      ],
      summary: (rows) => { const act = rows.filter((r) => ['active', 'overdue'].includes(r.status)); const t = todayISO();
        return stat('bi-receipt-cutoff', 'Kewajiban Aktif', act.length) + stat('bi-cash-stack', 'Total Sisa', rupiah(act.reduce((s, r) => s + Number(r.remaining_amount ?? 0), 0)), 'Hanya yang bertotal')
          + stat('bi-exclamation-triangle', 'Lewat Jatuh Tempo', act.filter((r) => r.due_date && r.due_date < t).length); },
      fields: [{ name: 'name', label: 'Nama', required: true, max: 120 }, { name: 'obligation_type', label: 'Jenis', type: 'select', options: Object.entries(OBL_TYPE).map(([value, label]) => ({ value, label })), default: 'bill', col: 'col-sm-6' },
        { name: 'status', label: 'Status', type: 'select', options: selectOptions(OBL_STATUS), default: 'active', col: 'col-sm-6' },
        { name: 'total_amount', label: 'Total (Rp)', type: 'number', min: 0, col: 'col-sm-6', help: 'Kosongkan untuk tagihan berulang tanpa total.' }, { name: 'installment_amount', label: 'Cicilan per periode (Rp)', type: 'number', min: 0, col: 'col-sm-6' },
        { name: 'due_date', label: 'Jatuh tempo', type: 'date', col: 'col-sm-6' }, { name: 'frequency', label: 'Frekuensi', type: 'select', nullable: true, blankLabel: '—', options: Object.entries(FREQ).map(([value, label]) => ({ value, label })), col: 'col-sm-6' },
        { name: 'notes', label: 'Catatan', max: 300 }],
      columns: [{ label: 'Kewajiban', render: (r) => `<div class="fw-bold">${esc(r.name)}</div>${sub(OBL_TYPE[r.obligation_type], r.frequency ? FREQ[r.frequency] : '')}` },
        { label: 'Jatuh tempo', cls: 'text-nowrap', render: (r) => `${esc(fmtDate(r.due_date))}${['active', 'overdue'].includes(r.status) && r.due_date && r.due_date < todayISO() ? ' <span class="badge text-bg-danger">lewat</span>' : ''}` },
        { label: 'Total / Sisa', render: (r) => (r.total_amount != null ? `${esc(rupiah(r.total_amount))}<br><small class="text-muted">sisa ${esc(rupiah(r.remaining_amount))}</small>` : `<small class="text-muted">${esc(rupiah(r.installment_amount))} / periode</small>`) },
        { label: 'Terbayar', render: (r) => esc(rupiah(r.total_paid)) }, { label: 'Status', render: (r) => labelOf(OBL_STATUS, r.status) }],
    }, { ...env });
    return;
  }
  const box = detailShell(body, env, open.name, `${esc(OBL_TYPE[open.obligation_type])}${open.total_amount != null ? ` · total ${esc(rupiah(open.total_amount))}` : ''}`);
  await mountSection(box, {
    table: 'obligation_payments', noun: 'pembayaran', addLabel: 'Catat Pembayaran', order: [['payment_date', false], ['created_at', false]],
    empty: { icon: 'bi-cash-coin', title: 'Belum ada pembayaran', text: 'Catat setiap pembayaran agar sisa kewajiban terhitung.' },
    fields: [{ name: 'payment_date', label: 'Tanggal', type: 'date', required: true, default: todayISO(), col: 'col-sm-6' }, { name: 'amount', label: 'Jumlah (Rp)', type: 'number', min: 0.01, required: true, col: 'col-sm-6' }, { name: 'notes', label: 'Catatan', max: 200 }],
    columns: [{ label: 'Tanggal', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.payment_date)) }, { label: 'Jumlah', render: (r) => esc(rupiah(r.amount)) }, { label: 'Catatan', render: (r) => esc(r.notes ?? '') }],
  }, { ...env, fixed: { obligation_id: open.obligation_id } });
}
