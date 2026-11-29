# Ryka & Adit — Family Management

Aplikasi web untuk Aditya (suami) dan Ryka (istri): satu household, dua akun, data keluarga bersama.
Stack: HTML/CSS/JavaScript ES Modules (vanilla) · Bootstrap 5.3 · Bootstrap Icons · Supabase (Auth, PostgreSQL, RLS) · GitHub Pages.

**Status: Tahap 8 — modul Spiritual** (di atas Financial, Purchasing, Household, Time & Schedule, Family Meeting, Risk). Auth, dashboard, schema inti + RLS (tahap 1) dan modul Financial: akun, kategori, transaksi, transfer antar akun, ringkasan bulanan; kartu Saldo dan Pengeluaran di dashboard memakai data nyata. Modul lain masih placeholder dan dibangun bertahap.

## Arsitektur singkat

- `index.html` memeriksa session → `pages/dashboard.html` (login) atau `login.html` (belum login).
- Semua halaman memakai satu entry `assets/js/app.js`; perilaku dipilih lewat `<body data-page="...">`. Tidak ada inline JavaScript.
- `config.js` (URL + publishable key + base path) → `supabase.js` (client) → `auth.js` (login/logout/session/proteksi) → `app.js` (shell UI, dashboard) · `utils.js` (Rupiah, tanggal Indonesia, escape HTML).
- **Base path GitHub Pages**: semua URL dihitung dari `import.meta.url` di `config.js` (`path('pages/dashboard.html')`), jadi jalan di `localhost`, root domain, maupun `https://user.github.io/nama-repo/`. Tidak ada path root-relatif (`/assets/...`).
- **Keamanan sebenarnya ada di database (RLS)**. Proteksi halaman di JavaScript hanya UX.
  - Anggota household boleh **membaca** household, keanggotaan, dan profil pasangan.
  - `households` dan `household_members` **tidak bisa ditulis** dari frontend; dibuat via SQL Editor.
  - Profil hanya bisa diubah pemiliknya (kolom `full_name`, `avatar_url`).
  - Helper RLS (`private.is_household_member`, `private.shares_household_with`) bersifat `SECURITY DEFINER` dengan `search_path = ''` supaya policy pada `household_members` tidak rekursif; berada di schema `private` (tidak terekspos Data API), `EXECUTE` hanya untuk `authenticated`.

## Struktur

```
family-management/
├── index.html · login.html · .nojekyll
├── assets/{css/style.css, css/login.css, images/logo.svg}
├── assets/js/{config,supabase,auth,app,utils}.js
├── pages/ dashboard + 12 halaman modul
└── supabase/
    ├── migrations/001_initial_schema.sql
    ├── setup_household.sql
    └── tests/001_core_rls.test.sql
```

## 1. Setup Supabase

1. Buat project di <https://supabase.com> (disarankan satu project **development** dulu).
2. **SQL Editor** → jalankan berurutan: `001_initial_schema.sql`, `002_core_helpers.sql`, `003_financial_schema.sql`, `004_purchasing_schema.sql`, `005_household_schema.sql`, `006_account_name_per_owner.sql`, `007_schedule_schema.sql`, `008_family_meeting_schema.sql`, `009_risk_schema.sql`, `010_spiritual_schema.sql` (semua aman dijalankan ulang; lewati yang sudah pernah dijalankan).
3. **Authentication → Providers → Email**: aktifkan. Matikan **Allow new users to sign up** (tidak ada pendaftaran publik).
4. **Authentication → Users → Add user**: buat dua akun (email + password, centang *Auto Confirm User*).
5. Buka `supabase/setup_household.sql`, ganti dua email placeholder dengan email akun tadi, lalu jalankan di SQL Editor. Query terakhir menampilkan verifikasi (household, role, nama, email).
6. (Opsional) Jalankan `supabase/tests/001_core_rls.test.sql` (harus `PASS T1`…`T8`) `supabase/tests/003_financial.test.sql` (`PASS F1`…`F6`), `supabase/tests/004_purchasing.test.sql` (`PASS P1`…`P7`), `supabase/tests/005_household.test.sql` (`PASS H1`…`H7`), `006_account_names.test.sql` (`PASS A1-A2`), `007_schedule.test.sql` (`PASS S1`…`S4`), `008_family_meeting.test.sql` (`PASS M1`…`M5`), `009_risk.test.sql` (`PASS R1`…`R4`), dan `010_spiritual.test.sql` (`PASS SP1`…`SP4`) di database development. Semua fixture di-rollback.

## 2. Konfigurasi project URL & publishable key

Di Supabase: **Project Settings → API** (atau *API Keys*). Salin **Project URL** dan **anon / publishable key**, tempel ke `assets/js/config.js`:

```js
export const SUPABASE_URL = 'https://abcdxyz.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_...';  // atau anon key lama
```

Key publishable memang boleh ada di frontend **karena RLS aktif**. **Jangan pernah** menaruh `service_role` / secret key di repository.

## 3. Menjalankan lokal

ES Modules tidak jalan lewat `file://`; gunakan server statis:

```bash
cd family-management
python3 -m http.server 8080
# atau: npx serve .
```

Buka <http://localhost:8080/>.

## 4. Deploy ke GitHub Pages

1. Buat repository (mis. `family-management`) dan push seluruh isi folder ini (file `.nojekyll` ikut).
2. **Settings → Pages → Build and deployment → Source: Deploy from a branch**, pilih branch `main`, folder `/ (root)`.
3. Tunggu selesai, lalu buka `https://<username>.github.io/family-management/`.
4. Di Supabase **Authentication → URL Configuration**, set **Site URL** ke alamat GitHub Pages tersebut dan tambahkan ke **Redirect URLs** (diperlukan untuk reset password di tahap berikutnya).

> Repo publik boleh berisi publishable key. Data tetap terlindungi RLS, tetapi pastikan RLS selalu aktif di setiap tabel baru.

## Reset password (tahap berikutnya)

`auth.js` sudah memiliki `sendPasswordReset(email)`. Belum ada UI karena halaman penerima tautan reset belum dibuat; sementara itu password bisa diganti dari Supabase Dashboard.

## Testing

Lihat [`TESTING.md`](TESTING.md).

## Modul Financial

- Tab **Ringkasan** (saldo per akun, pemasukan/pengeluaran/selisih per bulan, pengeluaran per kategori), **Transaksi** (filter bulan/jenis/akun, pagination, tambah/ubah/hapus, transfer antar akun), **Akun**, **Kategori** (ada tombol opsional "Buat Kategori Standar"; tidak ada data dummy).
- Saldo **tidak disimpan**: dihitung view `v_account_balances` dari saldo awal + transaksi + transfer. Transfer tidak dihitung sebagai pemasukan/pengeluaran.
- **Nama akun boleh sama untuk pemilik berbeda** (mis. "BCA" Aditya dan "BCA" Ryka; migration 006). Nama + pemilik yang sama (tanpa membedakan huruf besar/kecil) tetap ditolak. Di daftar pilihan, akun tampil sebagai "BCA · Aditya".
- Akun/kategori yang sudah punya histori tidak bisa dihapus (nonaktifkan saja). FK komposit `(household_id, id)` mencegah tautan lintas household.
- Tabel `budgets`, `budget_allocations`, `emergency_funds(+_contributions)`, `financial_obligations`, `obligation_payments` serta view-nya sudah ada di database; UI-nya menyusul.
- Pola untuk modul berikutnya: tabel baru dengan `household_id uuid not null default private.current_household_id()`, lalu `call private.apply_household_rls('public.nama_tabel');` dan `call private.apply_updated_at(...)`.

## Modul Purchasing

- Daftar permintaan diurutkan otomatis: prioritas (Kritis → Rendah), lalu urgensi, lalu terbaru. Filter kelompok status (Aktif / Dibeli / Ditolak-Batal / Semua) dan prioritas; kartu ringkasan (aktif, estimasi total, mendesak, menunggu anggaran).
- Detail permintaan: **item** (satu permintaan, banyak barang) dan **perbandingan alternatif** produk/toko. Memilih alternatif memperbarui estimasi harga; hanya satu alternatif boleh terpilih.
- **Tandai dibeli** memanggil fungsi database `mark_purchase_purchased` yang atomik: mengubah status + (opsional) mencatat pengeluaran di Financial dan menautkan keduanya dalam satu transaksi. Jika pencatatan gagal, status tidak berubah. Berjalan sebagai SECURITY INVOKER sehingga RLS tetap berlaku.
- Menghapus transaksi atau permintaan tidak memblokir satu sama lain (tautan di-NULL-kan, butuh PostgreSQL 15+).
- Permintaan yang sudah dibeli dapat dijadikan barang inventaris dari tab Inventaris (modul Household).

## Modul Household

- **Tugas:** penanggung jawab (Aditya/Ryka/bersama), prioritas, tenggat, status; tugas terlambat ditandai. **Tugas berulang** (harian–tahunan): tombol Selesai memanggil fungsi database `complete_household_task` yang atomik — menandai selesai dan membuat tugas berikutnya (tenggat bergeser per interval, tidak pernah di masa lalu, penugasan terbawa).
- **Inventaris** (`assets`): satu-satunya sumber data aset; modul Asset & Future nanti hanya menampilkan view. Barang dapat ditautkan ke permintaan pembelian berstatus Dibeli (satu aset per permintaan; nama, harga, tanggal terisi otomatis). "Nilai kini" adalah perkiraan manual.
- **Perawatan:** jadwal servis/perawatan, opsional terkait barang, tandai selesai dengan biaya aktual. Menghapus barang tidak menghapus jadwal (tautan di-NULL-kan).
- **Belanja:** beberapa daftar, item dicentang saat dibeli, progres dan estimasi total dari view `v_grocery_list_summary`.
- **Dashboard:** kartu "Tugas Rumah Aktif" memakai data nyata (jumlah terbuka dan terlambat).

## Modul Time & Schedule

- **Agenda:** acara keluarga (waktu mulai/selesai atau seharian, lokasi, kategori, status), filter Mendatang/Lalu/Semua, tandai selesai. **Peserta** per acara: anggota akun atau tamu (keluarga besar), dengan status kehadiran. Waktu disimpan sebagai `timestamptz` dan ditampilkan dalam WIB (Asia/Jakarta).
- **Target Keluarga:** target nominal/jumlah/persentase dengan progres. Persentase dihitung view `v_family_goal_progress` (dibatasi 100%), bukan disimpan. Tombol "Perbarui progres": mencapai target otomatis menjadi Selesai. Capaian dicatat manual (bukan terhubung ke saldo akun).
- **Milestone:** tonggak masa depan, opsional tertaut ke target; menghapus target tidak menghapus milestone.
- **Dashboard:** kartu "Agenda 7 Hari ke Depan" menampilkan jumlah dan agenda berikutnya.

## Modul Family Meeting

- **Rapat:** daftar rapat dengan halaman detail: agenda, keputusan, dan tindak lanjut (action item) dalam satu tempat.
- **Tindak Lanjut:** daftar semua action item lintas rapat beserta penanggung jawab dan tenggat.
- **Check-in Pasangan:** catatan pribadi; hanya terlihat oleh pasangan bila diberi tanda *dibagikan* (`is_shared`).
- **Evaluasi:** evaluasi berkala hubungan/keluarga.

## Modul Risk

- **Register Risiko:** skor = kemungkinan × dampak dan level (Rendah/Sedang/Tinggi/Kritis) dihitung database (generated column), bukan frontend. Peta risiko 5×5, kartu ringkasan, halaman detail dengan mitigasi dan riwayat tinjauan.
- **Tinjau Ulang:** memanggil fungsi atomik `review_risk` yang menyimpan skor lama, memperbarui skor, dan mencatat riwayat. Riwayat tinjauan tidak dapat diubah/dihapus langsung (hanya lewat fungsi).
- **Kontak Darurat:** tautan `tel:` yang disanitasi.
- **Rencana Darurat:** langkah-langkah per jenis keadaan; tombol "tandai ditinjau" dan penanda jika lebih dari setahun belum ditinjau.

## Modul Spiritual

- **Aktivitas:** catatan ibadah per bulan (shalat, tilawah, puasa, kajian, sedekah, ibadah bersama) dengan kategori, durasi, status (Direncanakan/Selesai/Terlewat), dan "untuk" siapa (Aditya, Ryka, atau Bersama). Kartu ringkasan: aktivitas selesai, total durasi, hari beribadah, dan yang direncanakan.
- **Target Ibadah:** target bersatuan (kali, menit, halaman, hari, Rp) dengan periode. Capaian **dihitung database dari riwayat progres** (tidak bisa diubah langsung); mencapai target otomatis menjadi Tercapai, dan menghapus progres membukanya kembali.

## Tahap berikutnya

Health (RLS privat per pemilik), Family & Social, Career, Parenting, Asset & Future, lalu integrasi dashboard akhir. Opsional: UI Financial untuk anggaran, dana darurat, dan kewajiban.
