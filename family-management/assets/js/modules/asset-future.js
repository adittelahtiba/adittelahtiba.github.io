// Modul Asset & Future: investasi (modal vs transaksi vs valuasi), rencana masa depan, dokumen aset.
import { renderTabbedPage, mountSection, fileCell, esc, fmtDate, rupiah, num, sub, selectOptions, labelOf, stat, bar } from './crud.js';
import { listRows, updateRow } from '../data/common.js';
import { todayISO } from '../utils.js';

const INV_TYPE = { mutual_fund: 'Reksa dana', stock: 'Saham', gold: 'Emas', bond: 'Obligasi/Sukuk', deposit: 'Deposito', crypto: 'Kripto', property: 'Properti', other: 'Lainnya' };
const INV_STATUS = { active: ['Aktif', 'success'], sold: ['Dijual', 'secondary'], closed: ['Ditutup', 'dark'] };
const TX_TYPE = { deposit: ['Setoran', 'primary'], withdrawal: ['Penarikan', 'warning'], dividend: ['Dividen/Hasil', 'success'] };
const PLAN_STATUS = { planning: ['Perencanaan', 'secondary'], saving: ['Menabung', 'primary'], achieved: ['Tercapai', 'success'], cancelled: ['Dibatalkan', 'dark'] };

const gainCell = (g) => (g == null ? '—' : `<span class="${Number(g) >= 0 ? 'text-success' : 'text-danger'} fw-bold">${Number(g) >= 0 ? '+' : ''}${esc(rupiah(g))}</span>`);
const daysTo = (iso) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${todayISO()}T00:00:00Z`)) / 86400000);

export const renderAssetFuture = (root, ctx) => renderTabbedPage(root, ctx, {
  title: 'Asset & Future', subtitle: 'Investasi, rencana masa depan, dan dokumen aset. Inventaris barang ada di modul Household.',
  tabs: [
    { key: 'investments', label: 'Investasi', icon: 'bi-graph-up-arrow', custom: async (body, env) => {
      const open = env.page.open;
      if (!open) {
        await mountSection(body, {
          table: 'investments', source: 'v_investment_summary', idKey: 'investment_id', noun: 'investasi', addLabel: 'Investasi Baru', order: [['name', true]], size: 'modal-lg',
          intro: 'Modal bersih = modal awal + setoran − penarikan. Keuntungan = nilai pasar terakhir − modal bersih + dividen. Setoran tidak dihitung sebagai keuntungan.',
          empty: { icon: 'bi-graph-up-arrow', title: 'Belum ada investasi', text: 'Tambahkan investasi, lalu catat setoran dan valuasi berkala di halaman detailnya.' },
          deleteNote: 'Transaksi dan valuasi ikut terhapus.',
          actions: [{ action: 'open', icon: 'bi-box-arrow-in-right', cls: 'success', label: 'Buka transaksi & valuasi', run: (r) => { env.page.open = r; env.refresh(); } }],
          summary: (rows) => {
            const active = rows.filter((r) => r.status === 'active'); const valued = active.filter((r) => r.latest_value != null);
            return stat('bi-piggy-bank', 'Modal Bersih (aktif)', rupiah(active.reduce((s, r) => s + Number(r.net_invested), 0)))
              + stat('bi-bar-chart', 'Nilai Pasar Terakhir', rupiah(valued.reduce((s, r) => s + Number(r.latest_value), 0)), `${valued.length} dari ${active.length} sudah dinilai`)
              + stat('bi-graph-up', 'Keuntungan (yang dinilai)', rupiah(valued.reduce((s, r) => s + Number(r.gain), 0)));
          },
          fields: [{ name: 'name', label: 'Nama', required: true, max: 120 }, { name: 'investment_type', label: 'Jenis', type: 'select', options: Object.entries(INV_TYPE).map(([value, label]) => ({ value, label })), default: 'mutual_fund', col: 'col-sm-6' },
            { name: 'provider', label: 'Penyedia / platform', col: 'col-sm-6' }, { name: 'owner_id', label: 'Pemilik', type: 'member', blankLabel: 'Bersama', col: 'col-sm-6' },
            { name: 'status', label: 'Status', type: 'select', options: selectOptions(INV_STATUS), default: 'active', col: 'col-sm-6' },
            { name: 'initial_amount', label: 'Modal awal (Rp)', type: 'number', min: 0, zeroIfEmpty: true, default: 0, col: 'col-sm-6' }, { name: 'purchase_date', label: 'Tanggal beli', type: 'date', col: 'col-sm-6' },
            { name: 'notes', label: 'Catatan', max: 300 }],
          columns: [{ label: 'Investasi', render: (r, e) => `<div class="fw-bold">${esc(r.name)}</div>${sub(INV_TYPE[r.investment_type], r.provider, e.memberName(r.owner_id) !== '—' ? e.memberName(r.owner_id) : 'Bersama')}` },
            { label: 'Modal bersih', render: (r) => esc(rupiah(r.net_invested)) },
            { label: 'Nilai terakhir', render: (r) => (r.latest_value != null ? `${esc(rupiah(r.latest_value))}<br><small class="text-muted">${esc(fmtDate(r.latest_valuation_date))}</small>` : '<span class="text-muted">belum dinilai</span>') },
            { label: 'Keuntungan', render: (r) => gainCell(r.gain) }, { label: 'Status', render: (r) => labelOf(INV_STATUS, r.status) }],
        }, { ...env });
        return;
      }
      body.innerHTML = `<button class="btn btn-outline-secondary mb-3" type="button" data-back><i class="bi bi-arrow-left me-1"></i>Semua investasi</button>
        <div class="card mb-3"><div class="card-body"><h2 class="h4 mb-1">${esc(open.name)}</h2><div class="text-muted">${esc(INV_TYPE[open.investment_type])} · modal awal ${esc(rupiah(open.initial_amount))}</div></div></div>
        <h2 class="section-title">Transaksi</h2><div class="mb-4" data-tx></div><h2 class="section-title">Valuasi Pasar</h2><div data-val></div>`;
      body.querySelector('[data-back]').addEventListener('click', () => { env.page.open = null; env.refresh(); });
      const fixed = { investment_id: open.investment_id };
      await mountSection(body.querySelector('[data-tx]'), {
        table: 'investment_transactions', noun: 'transaksi', addLabel: 'Transaksi Baru', order: [['transaction_date', false], ['created_at', false]],
        empty: { icon: 'bi-arrow-left-right', title: 'Belum ada transaksi', text: 'Catat setoran, penarikan, atau dividen.' },
        fields: [{ name: 'transaction_type', label: 'Jenis', type: 'select', options: selectOptions(TX_TYPE), default: 'deposit', col: 'col-sm-6' }, { name: 'transaction_date', label: 'Tanggal', type: 'date', required: true, default: todayISO(), col: 'col-sm-6' },
          { name: 'amount', label: 'Jumlah (Rp)', type: 'number', min: 0.01, required: true, col: 'col-sm-6' }, { name: 'units', label: 'Unit (opsional)', type: 'number', min: 0, col: 'col-sm-6' }, { name: 'notes', label: 'Catatan', max: 300 }],
        columns: [{ label: 'Tanggal', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.transaction_date)) }, { label: 'Jenis', render: (r) => labelOf(TX_TYPE, r.transaction_type) },
          { label: 'Jumlah', render: (r) => esc(rupiah(r.amount)) }, { label: 'Unit', render: (r) => esc(r.units != null ? num(r.units) : '—') }, { label: 'Catatan', render: (r) => esc(r.notes ?? '') }],
      }, { ...env, fixed });
      await mountSection(body.querySelector('[data-val]'), {
        table: 'investment_valuations', noun: 'valuasi', addLabel: 'Valuasi Baru', order: [['valuation_date', false], ['created_at', false]],
        empty: { icon: 'bi-bar-chart', title: 'Belum ada valuasi', text: 'Catat nilai pasar investasi secara berkala agar keuntungan dapat dihitung.' },
        fields: [{ name: 'valuation_date', label: 'Tanggal', type: 'date', required: true, default: todayISO(), col: 'col-sm-6' }, { name: 'market_value', label: 'Nilai pasar (Rp)', type: 'number', min: 0, required: true, col: 'col-sm-6' }, { name: 'notes', label: 'Catatan', max: 300 }],
        columns: [{ label: 'Tanggal', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.valuation_date)) }, { label: 'Nilai pasar', render: (r) => esc(rupiah(r.market_value)) }, { label: 'Catatan', render: (r) => esc(r.notes ?? '') }],
      }, { ...env, fixed });
    } },
    { key: 'plans', label: 'Rencana Masa Depan', icon: 'bi-signpost-split', cfg: {
      table: 'future_plans', source: 'v_future_plan_progress', idKey: 'plan_id', noun: 'rencana', addLabel: 'Rencana Baru', order: [['target_date', true]], size: 'modal-lg',
      loadOptions: async () => ({ family_goal_id: (await listRows('family_goals', { order: [['title', true]] })).map((g) => ({ value: g.id, label: g.title })) }),
      empty: { icon: 'bi-signpost-split', title: 'Belum ada rencana', text: 'Rumah, pendidikan, pensiun, atau tujuan besar lain beserta target dananya.' },
      summary: (rows) => stat('bi-flag', 'Rencana Berjalan', rows.filter((r) => ['planning', 'saving'].includes(r.status)).length)
        + stat('bi-piggy-bank', 'Dana Terkumpul', rupiah(rows.filter((r) => ['planning', 'saving'].includes(r.status)).reduce((s, r) => s + Number(r.current_amount), 0)), 'Rencana berjalan'),
      fields: [{ name: 'title', label: 'Rencana', required: true, max: 140 }, { name: 'category', label: 'Kategori', placeholder: 'Rumah, Pendidikan, Pensiun', max: 60, col: 'col-sm-6' },
        { name: 'status', label: 'Status', type: 'select', options: selectOptions(PLAN_STATUS), default: 'planning', col: 'col-sm-6' },
        { name: 'target_amount', label: 'Target dana (Rp)', type: 'number', min: 1, col: 'col-sm-6' }, { name: 'current_amount', label: 'Dana terkumpul (Rp)', type: 'number', min: 0, zeroIfEmpty: true, default: 0, col: 'col-sm-6' },
        { name: 'target_date', label: 'Target tanggal', type: 'date', col: 'col-sm-6' }, { name: 'family_goal_id', label: 'Tautkan ke target keluarga', type: 'ref', col: 'col-sm-6' },
        { name: 'description', label: 'Deskripsi', type: 'textarea', max: 800 }],
      formNote: 'Dana terkumpul diperbarui manual (tidak terhubung ke saldo akun).',
      columns: [{ label: 'Rencana', render: (r) => `<div class="fw-bold">${esc(r.title)}</div>${sub(r.category)}` },
        { label: 'Dana', render: (r) => `${esc(rupiah(r.current_amount))}${r.target_amount ? `<br><small class="text-muted">dari ${esc(rupiah(r.target_amount))}</small>` : ''}` },
        { label: 'Progres', render: (r) => (r.progress_pct != null ? bar(r.progress_pct, r.status === 'achieved') : '—') }, { label: 'Target', cls: 'text-nowrap', render: (r) => esc(fmtDate(r.target_date)) },
        { label: 'Status', render: (r) => labelOf(PLAN_STATUS, r.status) }],
    } },
    { key: 'documents', label: 'Dokumen Aset', icon: 'bi-file-earmark-text', cfg: {
      table: 'asset_documents', noun: 'dokumen', addLabel: 'Dokumen Baru', order: [['expiry_date', true], ['created_at', false]], size: 'modal-lg',
      loadOptions: async () => ({ asset_id: (await listRows('assets', { order: [['name', true]] })).map((a) => ({ value: a.id, label: a.name })) }),
      intro: 'Register dokumen: nama, jenis, tanggal kedaluwarsa, lokasi penyimpanan fisik, dan (opsional) berkas digital (PDF/gambar, maks. 10 MB).',
      empty: { icon: 'bi-file-earmark-text', title: 'Belum ada dokumen', text: 'Catat sertifikat, STNK, polis, atau garansi beserta tanggal kedaluwarsanya.' },
      summary: (rows) => stat('bi-exclamation-triangle', 'Segera Berakhir', rows.filter((r) => r.expiry_date && daysTo(r.expiry_date) >= 0 && daysTo(r.expiry_date) <= 60).length, '≤ 60 hari')
        + stat('bi-x-octagon', 'Sudah Kedaluwarsa', rows.filter((r) => r.expiry_date && daysTo(r.expiry_date) < 0).length),
      fields: [{ name: 'document_name', label: 'Nama dokumen', required: true, max: 140 }, { name: 'document_type', label: 'Jenis', placeholder: 'STNK, Polis, Sertifikat, Garansi', max: 60, col: 'col-sm-6' },
        { name: 'asset_id', label: 'Terkait aset (Household)', type: 'ref', col: 'col-sm-6' }, { name: 'expiry_date', label: 'Kedaluwarsa', type: 'date', col: 'col-sm-6' },
        { name: 'storage_path', label: 'Lokasi penyimpanan fisik', placeholder: 'mis. Map biru lemari kamar', max: 300, col: 'col-sm-6' }, { name: 'file_path', label: 'Berkas digital (opsional)', type: 'file', area: 'assets' }, { name: 'notes', label: 'Catatan', max: 300 }],
      columns: [{ label: 'Dokumen', render: (r, env) => `<div class="fw-bold">${esc(r.document_name)}</div>${sub(r.document_type, env.opts.asset_id?.find((o) => o.value === r.asset_id)?.label, r.storage_path)}` },
        { label: 'Berkas', render: (r) => fileCell(r.file_path) },
        { label: 'Kedaluwarsa', render: (r) => { if (!r.expiry_date) return '—'; const d = daysTo(r.expiry_date); return `${esc(fmtDate(r.expiry_date))} ${d < 0 ? '<span class="badge text-bg-danger">Kedaluwarsa</span>' : d <= 60 ? `<span class="badge text-bg-warning">${d} hari lagi</span>` : ''}`; } }],
    } },
  ],
});
