# Checklist Testing — Tahap 1

## A. Konfigurasi
- [ ] Sebelum `config.js` diisi: `login.html` menampilkan peringatan konfigurasi dan tombol Masuk nonaktif.
- [ ] Setelah diisi: peringatan hilang, tombol aktif.

## B. Login — Aditya
- [ ] Email/password kosong atau email tidak valid → pesan validasi, tidak ada request.
- [ ] Password salah → "Email atau password salah." dan field password dikosongkan.
- [ ] Kredensial benar → tombol menampilkan spinner "Memproses…", klik berulang tidak mengirim ganda, lalu masuk ke Dashboard.
- [ ] Dashboard: sapaan sesuai jam, nama **Aditya**, badge **Suami**, keluarga "Ryka & Adit Family".

## C. Login — Ryka
- [ ] Ulangi B dengan akun Ryka: nama **Ryka**, badge **Istri**, household yang sama.

## D. Logout
- [ ] Tombol logout di sidebar (desktop) dan di menu offcanvas (mobile) → kembali ke `login.html`.
- [ ] Setelah logout, tombol Back browser lalu refresh tetap berakhir di login.
- [ ] Logout di satu tab → tab lain yang terbuka diarahkan ke login.

## E. Session & redirect
- [ ] Setelah login, tutup tab lalu buka `index.html` → langsung ke Dashboard.
- [ ] Refresh Dashboard → tetap login (session persisten).
- [ ] Belum login: buka `pages/financial.html` langsung → diarahkan ke `login.html`.
- [ ] Sudah login: buka `login.html` → diarahkan ke Dashboard.
- [ ] Semua 13 halaman di `pages/` dapat dibuka dan menandai menu aktif yang benar.

## F. Responsive & navigasi
- [ ] Desktop (≥992px): sidebar tetap terlihat.
- [ ] Mobile: sidebar hilang, ada tombol menu (offcanvas) dan bottom navigation; konten tidak tertutup bottom nav.
- [ ] Tidak ada tombol dekoratif (semua tombol/tautan berfungsi).
- [ ] Kartu ringkasan menampilkan "—" (placeholder), bukan angka palsu.

## G. GitHub Pages (subpath)
- [ ] Di `https://<user>.github.io/<repo>/` CSS, logo, dan semua tautan menu berfungsi (tidak 404).
- [ ] Redirect login/logout tetap berada di bawah `/<repo>/`.

## H. Keamanan RLS
- [ ] `supabase/tests/001_core_rls.test.sql` → `PASS T1`–`PASS T8`.
- [ ] Akun terdaftar tetapi **belum** ada di `household_members` → Dashboard menampilkan peringatan "belum terhubung ke household".
- [ ] Di DevTools Console (sudah login), `INSERT`/`DELETE` ke `household_members` dan `INSERT`/`UPDATE` ke `households` via supabase-js ditolak (error permission denied).
- [ ] Tanpa login, request REST `GET <SUPABASE_URL>/rest/v1/households` dengan publishable key ditolak/tidak mengembalikan data.
- [ ] Akun nonanggota (user ketiga, household lain) tidak melihat household maupun profil Aditya/Ryka.
- [ ] `grep -ri "service_role\|secret" assets/ *.html` tidak menemukan key rahasia.

## I. Modul Financial (tahap 2)
- [ ] Migration 002 & 003 berhasil; `003_financial.test.sql` → `PASS F1`–`F6`.
- [ ] Tab Akun: tambah akun (mis. BCA saldo awal 1.000.000) → muncul dengan saldo benar; edit & nonaktifkan berfungsi.
- [ ] Tab Kategori: "Buat Kategori Standar" → 9 pengeluaran + 4 pemasukan; tambah/ubah/nonaktifkan kategori.
- [ ] Tambah pengeluaran Rp250.000 → saldo akun berkurang 250.000; muncul di daftar dan di Ringkasan.
- [ ] Login sebagai pasangan (HP lain) → transaksi tadi langsung terlihat; transaksi yang ditambah pasangan terlihat di akun pertama.
- [ ] Ubah dan hapus transaksi → saldo menyesuaikan. Kategori bertipe berbeda tidak muncul pada jenis yang salah.
- [ ] Transfer BCA→Cash 300.000: saldo kedua akun benar, Pemasukan/Pengeluaran bulan itu tidak berubah. Transfer ke akun yang sama ditolak.
- [ ] Filter bulan/jenis/akun dan pagination (isi >20 transaksi) berfungsi.
- [ ] Dashboard: kartu Saldo dan Pengeluaran Bulan Ini menampilkan data nyata ("—" + catatan jika belum ada akun).
- [ ] Akun nonanggota tidak melihat data apa pun (lihat bagian H).

## J. Modul Purchasing (tahap 3)
- [ ] Migration 004 berhasil; `004_purchasing.test.sql` → `PASS P1`–`P7`.
- [ ] Buat permintaan "Kulkas" (Kritis, Segera, estimasi 4.000.000, kategori pengeluaran) dan "Dekorasi" (Rendah, Nanti): Kulkas tampil di atas.
- [ ] Filter prioritas dan kelompok status bekerja; kartu ringkasan sesuai.
- [ ] Detail: tambah/hapus item; tambah dua alternatif dengan harga berbeda; Pilih salah satu → baris hijau dan estimasi berubah; tautan produk hanya http/https.
- [ ] Ubah status ke Disetujui lalu Menunggu Anggaran; status "Dibeli" tidak muncul di form ubah (hanya lewat tombol).
- [ ] Tandai dibeli dengan "Catat di Financial" aktif: saldo akun berkurang, transaksi muncul di Financial dengan keterangan nama barang, kartu Pengeluaran Bulan Ini di dashboard bertambah.
- [ ] Tandai dibeli tanpa mencatat: status Dibeli, tidak ada transaksi baru.
- [ ] Permintaan berstatus final tidak punya tombol Tandai dibeli.
- [ ] Hapus transaksi di Financial → permintaan tetap Dibeli. Hapus permintaan → transaksi tetap ada.
- [ ] Pasangan melihat dan dapat mengubah permintaan yang sama dari akunnya; akun nonanggota tidak melihat apa pun.

## K. Modul Household (tahap 4)
- [ ] Migration 005 berhasil; `005_household.test.sql` → `PASS H1`–`H7`.
- [ ] Tugas: tambah tugas dengan tenggat kemarin → baris merah dan badge "terlambat"; filter Aktif/Selesai dan penanggung jawab bekerja.
- [ ] Tugas mingguan: klik Selesai → tugas lama selesai, tugas baru muncul dengan tenggat +7 hari (atau lebih jika sudah lewat), penanggung jawab sama. Tugas sekali: tidak ada tugas baru.
- [ ] Inventaris: tambah barang; ubah kondisi; kartu jumlah dan total nilai sesuai.
- [ ] Dari Purchasing, tandai satu permintaan Dibeli → di Inventaris > Tambah Barang muncul pilihan permintaan tersebut; memilihnya mengisi nama/harga/tanggal. Setelah disimpan, permintaan itu tidak muncul lagi di pilihan.
- [ ] Perawatan: tambah jadwal terkait barang; jadwal lewat tanggal ditandai terlambat; Selesaikan mengisi tanggal dan biaya aktual. Hapus barang → jadwal tetap ada.
- [ ] Belanja: buat daftar, tambah item, centang/uncheck, hapus item; kartu menampilkan progres dan estimasi; Selesai/Aktifkan dan hapus daftar bekerja.
- [ ] Dashboard: kartu Tugas Rumah Aktif menampilkan jumlah nyata dan catatan terlambat.
- [ ] Pasangan melihat/mengubah data yang sama; akun nonanggota tidak melihat apa pun.

## L. Nama akun per pemilik (migration 006)
- [ ] Buat akun "BCA" dengan pemilik Aditya, lalu "BCA" dengan pemilik Ryka → keduanya berhasil; di pilihan transaksi/transfer tampil "BCA · Aditya" dan "BCA · Ryka".
- [ ] Buat "BCA" kedua dengan pemilik Aditya → ditolak ("Data dengan nama/nilai yang sama sudah ada").

## M. Modul Time & Schedule (tahap 5)
- [ ] Migration 007 berhasil; `007_schedule.test.sql` → `PASS S1`–`S4`.
- [ ] Agenda: buat acara berjam (mis. 5 Des 10.00–13.00) dan acara seharian; jam tampil benar (WIB) setelah dibuka kembali di form Ubah. Selesai < Mulai ditolak.
- [ ] Filter Mendatang/Lalu; Tandai selesai memindahkan acara ke "Lalu".
- [ ] Peserta: tambah Ryka (anggota) dan satu tamu; ubah kehadiran; anggota tidak bisa ditambahkan dua kali; hapus acara → peserta ikut hilang.
- [ ] Target: buat target nominal 50.000.000 capaian 12.500.000 → progres 25%; Perbarui progres ke ≥ target → status Selesai otomatis.
- [ ] Milestone: tautkan ke target; hapus target → milestone tetap ada; Tandai tercapai bekerja; tanggal lewat ditandai merah.
- [ ] Dashboard: kartu Agenda menampilkan jumlah 7 hari ke depan dan agenda berikutnya.
- [ ] Pasangan melihat/mengubah data yang sama; akun nonanggota tidak melihat apa pun.

## N. Modul Family Meeting (tahap 6)
- [ ] Migration 008 berhasil; `008_family_meeting.test.sql` → `PASS M1`–`M5`.
- [ ] Buat rapat; tambah agenda, keputusan, dan tindak lanjut; buka kembali detail rapat dan semuanya muncul.
- [ ] Tab Tindak Lanjut menampilkan action item lintas rapat; tandai selesai bekerja.
- [ ] Check-in Pasangan: catatan tanpa tanda dibagikan TIDAK terlihat oleh pasangan; dengan tanda dibagikan terlihat.
- [ ] Evaluasi tersimpan dan dapat diubah/dihapus.
- [ ] Akun nonanggota tidak melihat data apa pun.

## O. Modul Risk (tahap 7)
- [ ] Migration 009 berhasil; `009_risk.test.sql` → `PASS R1`–`R4`.
- [ ] Buat risiko kemungkinan 4 × dampak 4 → skor 16 "Kritis"; pratinjau skor di form sesuai; peta risiko menampilkan angka di sel yang benar.
- [ ] Tambah mitigasi; Selesai mengubah hitungan "x/y" di tabel; target lewat ditandai merah.
- [ ] Tinjau Ulang: turunkan ke 2 × 3 → skor 6; riwayat menampilkan 16 → 6 dan catatan.
- [ ] Risiko "Ditutup" tidak dihitung di kartu/peta; filter Aktif/Ditutup/Semua bekerja.
- [ ] Kontak darurat: tautan telepon terbentuk; ubah/hapus bekerja.
- [ ] Rencana darurat: tandai ditinjau; ubah/hapus bekerja.
- [ ] Pasangan melihat/mengubah data yang sama; akun nonanggota tidak melihat apa pun.

## P. Modul Spiritual (tahap 8)
- [ ] Migration 010 berhasil; `010_spiritual.test.sql` → `PASS SP1`–`SP4`.
- [ ] Aktivitas: catat "Tilawah" 30 menit untuk Aditya dan satu aktivitas Bersama; filter bulan dan filter "Untuk" bekerja; kartu ringkasan sesuai.
- [ ] Aktivitas berstatus Direncanakan → tombol Tandai selesai memindahkannya ke Selesai.
- [ ] Target: buat "Khatam Al-Quran" 604 halaman; tambah progres 302 → 50%; tambah 302 lagi → status otomatis Tercapai.
- [ ] Hapus salah satu progres → capaian turun dan status kembali Berjalan.
- [ ] Target tanpa angka target menampilkan "Terkumpul" tanpa persen.
- [ ] Pasangan melihat/mengubah data yang sama; akun nonanggota tidak melihat apa pun.

## Q. Health — privat per pemilik (tahap 9)
- [ ] Migration 011 berhasil; `011_health.test.sql` → `PASS HL1`–`HL3`.
- [ ] Login Aditya: tambah aktivitas, jadwal, janji, obat, catatan medis (status "pribadi"). Login Ryka: **tidak melihat satu pun**.
- [ ] Aditya menyalakan "Bagikan ke pasangan" pada satu catatan → Ryka melihatnya (label "dibagikan"), tanpa tombol ubah/hapus.
- [ ] Jadwal/Janji: Tandai selesai bekerja; periode obat terbalik ditolak.

## R. Family & Social
- [ ] Migration 012 berhasil; `012_family_social.test.sql` → `PASS FS1`–`FS3`.
- [ ] Kontak: tambah dengan telepon dan tanggal lahir; tautan telepon terbentuk.
- [ ] Tanggal Penting: ulang tahun berulang menampilkan "N hari lagi"/"Hari ini"; kartu "Dalam 30 Hari" sesuai; hapus kontak → tanggal tetap ada.
- [ ] Kegiatan Sosial: isi anggaran lalu biaya aktual; tombol Peserta menyimpan status per kontak; Tandai selesai bekerja.

## S. Career
- [ ] Migration 013 berhasil; `013_career.test.sql` → `PASS CR1`–`CR3`.
- [ ] Tambah target untuk Aditya dan untuk Ryka; filter pemilik bekerja; progres 100 → status Tercapai.
- [ ] Pembelajaran: tautan sertifikat hanya `http(s)`; Keahlian ganda (nama sama, pemilik sama) ditolak; Riwayat kerja tanpa kolom gaji.

## T. Parenting
- [ ] Migration 014 berhasil; `014_parenting.test.sql` → `PASS PA1`–`PA2`.
- [ ] Rencana dan Aktivitas (tautkan ke rencana); hapus rencana → aktivitas tetap ada.
- [ ] Tab Anak: tambah anak, buka, tambah catatan perkembangan; hapus anak → catatannya ikut hilang.

## U. Asset & Future + Dashboard
- [ ] Migration 015 berhasil; `015_asset_future.test.sql` → `PASS AF1`–`AF3`.
- [ ] Investasi: modal awal 10.000.000, setoran 2.000.000, penarikan 500.000, dividen 100.000, valuasi 12.000.000 → modal bersih 11.500.000, keuntungan +600.000. Investasi tanpa valuasi: "belum dinilai".
- [ ] Rencana Masa Depan: target 200 jt, terkumpul 50 jt → 25%; tautkan ke Target Keluarga; hapus target keluarga → rencana tetap ada.
- [ ] Dokumen Aset: kedaluwarsa ≤ 60 hari bertanda kuning, lewat bertanda merah.
- [ ] Dashboard: kartu Tanggal Penting dan Risiko Tinggi/Kritis terisi; semua kartu menampilkan "—" bukan error bila tabel kosong.

## V. Dashboard "Hari Ini & Terlambat"
- [ ] Buat tugas rumah bertenggat **hari ini** → muncul di bagian "Hari ini" (badge biru); tugas bertenggat kemarin (belum selesai) muncul di "Terlambat N hari".
- [ ] Tandai tugas selesai → hilang dari daftar setelah muat ulang.
- [ ] Agenda hari ini, rapat hari ini, tindak lanjut rapat bertenggat hari ini, kewajiban jatuh tempo hari ini, dan ulang tahun hari ini ikut tampil; klik baris membuka modulnya.
- [ ] Jadwal kesehatan Aditya hari ini tampil untuk Aditya, **tidak** tampil untuk Ryka (kecuali dibagikan).
- [ ] Agenda kemarin yang belum ditandai selesai TIDAK muncul sebagai terlambat.
- [ ] Tanpa item: tampil "Tidak ada yang bertenggat hari ini".

## W. Financial: Anggaran, Dana Darurat, Kewajiban
- [ ] Anggaran Desember (1–31 Des) + alokasi Makanan 2.000.000; catat pengeluaran Makanan 500.000 bertanggal Desember → Terpakai 500.000 (25%); lewat alokasi → penanda merah.
- [ ] Dana Darurat: target 30.000.000; setoran 5.000.000 dan penarikan 1.000.000 → saldo 4.000.000; menghapus dana ber-kontribusi ditolak dengan pesan jelas.
- [ ] Kewajiban: cicilan total 6.000.000, bayar 1.000.000 dua kali → sisa 4.000.000; jatuh tempo lewat bertanda "lewat"; Tandai lunas bekerja.

## X. Unggah berkas (migration 016)
- [ ] Migration 016 berhasil (bucket `household-files` muncul di Storage, Public = off); `016_storage.test.sql` → `PASS ST1`–`ST3` (di Supabase tabel `storage.objects` sudah ada; jangan jalankan stub).
- [ ] Dokumen Aset: unggah PDF → tombol Buka membuka berkas; ganti berkas; centang hapus berkas; file > 10 MB atau .exe ditolak dengan pesan jelas.
- [ ] Catatan Medis (Aditya) dengan berkas: Ryka tidak bisa melihat catatan maupun berkas; setelah dibagikan, Ryka bisa membuka berkas tapi tidak bisa menghapusnya.
- [ ] Perkembangan Anak: unggah dokumen, buka, hapus catatan → berkas terhapus dari bucket.

## Y. Reset password
- [ ] Redirect URLs Supabase memuat `.../reset-password.html`.
- [ ] Login → "Lupa password?" → email → pesan sukses netral; email tiba; tautan membuka halaman password baru; simpan → diarahkan ke login; login dengan password baru berhasil, password lama ditolak.
- [ ] Membuka `reset-password.html` langsung (tanpa tautan) → pesan "Tautan tidak valid atau sudah kedaluwarsa".

## Z. Pencarian tabel
- [ ] Di tiap modul (Financial: akun/kategori/transfer/anggaran…, Purchasing, Household, Schedule, Meeting, Risk, Spiritual, Health, dst.) tabel punya kotak cari; mengetik menyaring baris, menampilkan "N dari M", dan "Tidak ada hasil" bila kosong; Esc/× mengosongkan.
- [ ] Pencarian tanpa memedulikan huruf besar/kecil dan aksen; dua kata harus cocok keduanya.
- [ ] Transaksi: kolom "Cari keterangan" mencari di seluruh bulan (bukan hanya halaman ini) dan tetap fokus saat mengetik.

## AA. Notifikasi (migration 017)
- [ ] Migration 017 berhasil; `017_notifications.test.sql` → `PASS NT1`–`NT5` (lokal: jalankan `tests/stubs/roles_stub.sql` dulu; di Supabase jangan).
- [ ] Buat tugas bertenggat hari ini dan besok → buka aplikasi → lonceng menampilkan badge; daftar berisi "Hari ini"/"Besok"; klik membuka Household dan menandai dibaca; "Tandai semua dibaca" menghapus badge.
- [ ] Notifikasi pasangan sama (tugas, agenda) muncul di akun Ryka; jadwal kesehatan Aditya hanya muncul di akun Aditya.
- [ ] Tugas selesai tidak dinotifikasi; membuka aplikasi berulang kali tidak menggandakan notifikasi.
- [ ] (Setelah setup server) ⚙ → Aktifkan push → izinkan → "Kirim notifikasi uji" muncul sebagai notifikasi sistem; klik membuka dashboard. Matikan push → uji tidak lagi terkirim.
- [ ] (Opsional) Nyalakan "ringkasan email" → pada pengiriman terjadwal berikutnya email diterima; dengan push mati di preferensi, push tidak dikirim.
- [ ] Setelah cron_dispatch dijadwalkan: `select * from cron.job_run_details order by start_time desc limit 5;` menunjukkan status succeeded.

## AB. Resep (migration 018)
- [ ] Migration 018 berhasil; `018_recipes.test.sql` → `PASS RC1`–`RC3`.
- [ ] `seed_recipes_breakfast.sql` → 7 resep sarapan muncul; menjalankannya lagi tidak menggandakan.
- [ ] Menu **Resep** muncul di navigasi dan dashboard; tab Semua/Sarapan/Makan Siang/Makan Malam menampilkan jumlah yang benar.
- [ ] Kotak cari menyaring berdasarkan judul, bahan, dan tag; tombol Favorit hanya menampilkan favorit; ikon hati pada kartu menyalakan/mematikan favorit.
- [ ] Klik kartu → detail (bahan, langkah bernomor, catatan, tautan sumber); "Ubah" membuka formulir terisi; "Hapus" meminta konfirmasi.
- [ ] Tambah resep makan siang dan makan malam; nama ganda (huruf besar/kecil berbeda), rating di luar 1–5, atau tautan bukan http(s) ditolak dengan pesan jelas.
- [ ] "Kejutkan saya" membuka resep acak sesuai filter aktif.
- [ ] Ryka melihat dan dapat mengubah resep yang dibuat Aditya (dan sebaliknya).

## AC. Resep minuman (migration 019)
- [ ] Migration 019 berhasil; `019_recipes_drinks.test.sql` → `PASS RC1`–`RC3`.
- [ ] `seed_recipes_more.sql` → total 43 resep (sarapan 10, makan siang 9, makan malam 11, minuman 13); dijalankan ulang tidak menggandakan.
- [ ] Tab **Minuman** muncul dengan jumlah benar; menambah resep bertipe Minuman berhasil.
- [ ] Dashboard tidak lagi menampilkan "Akses Cepat"; "Hari Ini & Terlambat" tetap tampil, navigasi tetap lewat menu.

## AD. Resep cemilan (migration 020)
- [ ] Migration 020 berhasil; `020_recipes_snacks.test.sql` → `PASS RC1`–`RC3`.
- [ ] `seed_recipes_snacks.sql` → 12 resep cemilan; dijalankan ulang tidak menggandakan. Tab **Cemilan** menampilkan semuanya (Cimol Kentang, Pisang Goreng, Tempe Mendoan, dst.).

## AE. Jam pada Household (migration 021)
- [ ] Migration 021 berhasil; `021_household_time.test.sql` → `PASS HT1`–`HT3`; `005_household.test.sql` tetap lolos.
- [ ] Tugas Baru punya kolom **Jam** (opsional); tersimpan dan tampil di bawah tanggal tenggat. Mengisi jam tanpa tenggat ditolak dengan pesan jelas.
- [ ] Jadwal Perawatan punya kolom **Jam**; tampil di daftar.
- [ ] Tugas harian bertenggat hari ini jam 07.30 → saat diselesaikan, tugas berikutnya (besok) ikut berjam 07.30.
- [ ] Dashboard "Hari Ini & Terlambat" menampilkan jam pada tugas/perawatan yang berjam dan mengurutkannya.

## AF. Rutinitas (migration 022)
- [ ] Migration 022 berhasil; `022_routines.test.sql` → `PASS RT1`–`RT5`.
- [ ] Menu **Rutinitas** muncul di navigasi dan dashboard. Tab Jadwal → "Template rotasi 4 hari" membuat Leg Day, Upper Body Day, Cardio Day, Rest Day (masing-masing tiap 4 hari, berurutan harinya, jam sesuai pilihan).
- [ ] Tab Hari Ini menampilkan rutinitas hari ini berurutan jam, dan 7 hari ke depan benar (satu jenis per hari pada rotasi).
- [ ] Tombol Selesai / Lewati mencatat; Batalkan menghapus catatan; beberapa hari berturut-turut "Selesai" memunculkan lencana berturut-turut.
- [ ] Rutinitas baru tiap 1 hari dan tiap 3 hari muncul pada hari yang tepat; Jeda menyembunyikannya dari Hari Ini dan dashboard.
- [ ] Rutinitas yang belum dicatat muncul di dashboard "Hari ini" lengkap dengan jam; yang sudah selesai/dilewati hilang.
- [ ] **Privasi:** akun pasangan tidak melihat rutinitas maupun catatan Anda, juga tidak di dashboard-nya.

## AG. Anggaran per pemilik, Tabungan, alokasi, label rupiah (migration 023)
- [ ] Migration 023 berhasil (aman dijalankan ulang); `023_budget_allocations.test.sql` → `PASS FA1`–`FA5`; test 003 dan 017 tetap lolos.
- [ ] **Anggaran:** daftar menampilkan kolom **Nominal** (total alokasi, rincian per pemilik, dan "≈ per bulan" untuk tahunan/mingguan). Di atas tabel: **Total anggaran per bulan** (bulanan + tahunan ÷ 12; hanya anggaran *Aktif* yang rentangnya mencakup hari ini) beserta total per pemilik. Total Adit/Ryka sudah **termasuk alokasi Bersama ÷ 2** (keterangan pada kartu: "Pribadi … + Bersama … ÷ 2"); kartu Bersama hanya informasi.
- [ ] **Alokasi:** form punya **Pemilik alokasi** (Bersama/anggota) dan kategori Pengeluaran **atau** Tabungan. Kategori yang sama dapat dialokasikan terpisah untuk Adit dan Ryka; duplikat pemilik+kategori ditolak. Ringkasan alokasi memuat total per pemilik.
- [ ] **Kategori:** tab Kategori punya kolom **Tabungan**; kategori tabungan hanya muncul di transfer, bukan di transaksi.
- [ ] **Transaksi:** pilih berdasarkan **Kategori** atau **Alokasi anggaran**. Mode Alokasi: kategori mengikuti alokasi; slider 0–100% mengisi nominal sebagai persen alokasi; mengetik nominal menggerakkan slider; peringatan bila melebihi sisa. Pemasukan hanya bisa memilih kategori. Alokasi yang tanggalnya di luar rentang anggaran tidak tampil.
- [ ] **Transfer:** kategori tabungan atau alokasi tabungan (opsional); transfer biasa tanpa kategori tetap bisa. Transfer berkategori/berlaokasi menambah "Terpakai" pada alokasi tabungan, dan tidak masuk Pemasukan/Pengeluaran di Ringkasan.
- [ ] "Terpakai" per alokasi benar: transaksi yang ditautkan dihitung ke alokasinya; yang hanya memilih kategori dihitung otomatis bila kategori itu punya satu alokasi pada anggaran tersebut.
- [ ] **Label rupiah:** semua input bernominal (transaksi, transfer, akun, alokasi, Household, Purchasing, Asset & Future, dll.) menampilkan "Rp …" real-time di atas kolom; ikut berubah saat slider digeser; hilang-muncul benar di modal baru.

## AH. Anggaran per N bulan (migration 024)
- [ ] Migration 024 berhasil (aman diulang); `024_budget_period_months.test.sql` → `PASS BM1`–`BM2`; test 003 dan 023 tetap lolos.
- [ ] Form Anggaran: pilihan Periode memuat **Per N bulan**; kolom "Jumlah bulan per periode" hanya muncul saat itu dipilih; nilai di luar 2–120 ditolak.
- [ ] Anggaran 3 bulan sekali bernominal Rp 900.000 tampil "Setiap 3 bulan", dengan "≈ Rp 300.000 / bulan", dan ikut menambah **Total anggaran per bulan** sebesar Rp 300.000 (total ÷ jumlah bulan).
- [ ] Anggaran lama (mingguan/bulanan/tahunan) tidak berubah.

## AI. Scan struk
- [ ] `node tests/receipt-parse.test.mjs` → semua uji lulus.
- [ ] Tambah Transaksi → **Foto struk** (di HP: kamera belakang) atau **Pilih dari galeri**: muncul progres "Membaca struk…"; pemakaian pertama lebih lama karena mengunduh mesin OCR.
- [ ] Total, tanggal, dan nama toko terisi; label rupiah ikut berubah; jenis otomatis Pengeluaran; keterangan yang sudah Anda ketik tidak ditimpa.
- [ ] Tombol "Total lain?" menampilkan angka alternatif; mengkliknya mengganti nominal.
- [ ] Struk buram/bukan struk → pesan "Struk tidak terbaca…", form tetap bisa diisi manual. File non-gambar ditolak.
- [ ] Tab Network (DevTools): tidak ada permintaan yang mengirim gambar ke Supabase; di database tidak ada kolom/berkas gambar.
- [ ] Tanpa internet: pesan "Tidak dapat memuat mesin OCR…" dan form tetap berfungsi.
