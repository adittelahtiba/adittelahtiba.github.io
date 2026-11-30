-- =============================================================================
-- seed_recipes_snacks.sql — 12 resep cemilan / jajanan khas Indonesia. Idempotent.
-- Jalankan di Supabase SQL Editor SETELAH migrasi 020.
-- =============================================================================
do $$
declare hh uuid;
begin
  select id into hh from public.households order by created_at limit 1;
  if hh is null then raise exception 'Belum ada household. Jalankan setup_household.sql dulu.'; end if;

  insert into public.recipes (household_id, title, meal_type, description, ingredients, steps, prep_minutes, cook_minutes, servings, difficulty, tags, rating, is_favorite, notes)
  values
  (hh, 'Cimol Kentang', 'snack', 'Bola kentang goreng kenyal gurih, jajanan favorit anak sekolah.',
   E'3 buah kentang sedang\n5 sdm tepung tapioka\n2 siung bawang putih, haluskan\n1 batang daun bawang, iris halus\n1/2 sdt garam\n1/4 sdt kaldu bubuk\nMinyak goreng\nBumbu tabur (balado atau keju) secukupnya',
   E'Kukus atau rebus kentang hingga empuk, kupas dan haluskan selagi hangat.\nCampur dengan tapioka, bawang putih, daun bawang, garam, dan kaldu bubuk hingga bisa dibentuk.\nBulatkan seukuran kelereng.\nGoreng dalam minyak banyak api sedang hingga keemasan dan mengapung.\nTiriskan, kocok dengan bumbu tabur selagi panas.',
   20, 15, 4, 'easy', array['kentang', 'goreng', 'jajanan'], 5, true, 'Goreng dengan api sedang agar bagian dalam matang dan tidak meletus.'),
  (hh, 'Cireng Bumbu Rujak', 'snack', 'Aci goreng renyah di luar, kenyal di dalam, dicocol sambal rujak.',
   E'200 g tepung tapioka\n50 g tepung terigu\n1 batang daun bawang, iris\n2 siung bawang putih, haluskan\n1/2 sdt garam\n150 ml air panas\nMinyak goreng\nSambal rujak: 5 cabai rawit, 3 sdm gula merah, 1 sdm asam jawa, garam',
   E'Campur tapioka, terigu, daun bawang, bawang putih, dan garam.\nTuang air panas sedikit demi sedikit sambil diuleni hingga kalis.\nBentuk pipih atau bulat.\nGoreng hingga kuning keemasan.\nUlek bahan sambal, sajikan sebagai cocolan.',
   15, 15, 4, 'easy', array['aci', 'goreng', 'pedas', 'jajanan'], 4, false, null),
  (hh, 'Pisang Goreng Krispi', 'snack', 'Pisang goreng bertepung renyah yang tahan lama.',
   E'6 buah pisang kepok atau raja, belah\n100 g tepung terigu\n50 g tepung beras\n1 sdm gula\n1/4 sdt garam\n1 sdm tepung maizena\n150 ml air es\nMinyak goreng',
   E'Campur terigu, tepung beras, maizena, gula, dan garam.\nTuang air es sedikit demi sedikit hingga adonan encer seperti krim kental.\nCelup pisang ke adonan.\nGoreng di minyak panas api sedang hingga keemasan dan renyah.\nTiriskan, sajikan hangat.',
   10, 15, 4, 'easy', array['pisang', 'goreng', 'manis', 'jajanan'], 5, true, 'Air es membuat kulit pisang goreng lebih renyah.'),
  (hh, 'Tempe Mendoan', 'snack', 'Tempe tipis berbalut tepung berbumbu, digoreng setengah matang.',
   E'1 papan tempe, iris tipis\n100 g tepung terigu\n2 sdm tepung beras\n2 siung bawang putih, haluskan\n1 batang daun bawang, iris\n1/2 sdt ketumbar bubuk\n1/2 sdt garam\n150 ml air\nMinyak goreng\nSambal kecap untuk cocolan',
   E'Campur semua bahan tepung, bawang putih, daun bawang, dan bumbu dengan air hingga kental.\nCelup tempe ke adonan.\nGoreng sebentar, sekitar 1 sampai 2 menit tiap sisi, hingga setengah matang dan lembek.\nSajikan hangat dengan cabai rawit dan sambal kecap.',
   10, 10, 4, 'easy', array['tempe', 'goreng', 'vegetarian', 'jajanan'], 4, false, 'Jangan digoreng terlalu kering, kelembutan khas mendoan.'),
  (hh, 'Bakwan Sayur', 'snack', 'Gorengan sayur renyah dengan wortel, kol, dan tauge.',
   E'100 g kol, iris tipis\n1 buah wortel, parut\n50 g tauge\n1 batang daun bawang, iris\n100 g tepung terigu\n2 sdm tepung beras\n1 siung bawang putih, haluskan\n1/2 sdt garam\n1/2 sdt kaldu bubuk\n120 ml air\nMinyak goreng',
   E'Campur sayuran dengan tepung, bawang putih, garam, dan kaldu bubuk.\nTuang air secukupnya hingga adonan kental dan menyatu.\nSendokkan adonan ke minyak panas.\nGoreng hingga keemasan dan renyah, tiriskan.',
   15, 15, 4, 'easy', array['sayur', 'goreng', 'vegetarian', 'jajanan'], 4, false, null),
  (hh, 'Tahu Isi Sayur', 'snack', 'Tahu goreng berisi sayuran bumbu, dimakan dengan cabai rawit.',
   E'8 buah tahu pong atau tahu putih\n100 g wortel, parut\n100 g tauge\n50 g kol, iris\n2 siung bawang putih\n1 batang daun bawang\n1 sdm tepung terigu\n1/2 sdt garam\n1/2 sdt lada\nMinyak goreng\nCabai rawit untuk pelengkap',
   E'Tumis bawang putih hingga harum, masukkan wortel, kol, dan tauge.\nBeri garam dan lada, masak sebentar hingga layu, dinginkan.\nBelah tahu, isi dengan tumisan sayur.\nCelup ke adonan tepung encer (tepung dan air), goreng hingga keemasan.',
   20, 15, 4, 'medium', array['tahu', 'sayur', 'goreng', 'jajanan'], 4, false, null),
  (hh, 'Risoles Ragout Ayam', 'snack', 'Kulit dadar gurih berisi ragout ayam dan sayur, dibalur tepung roti.',
   E'Kulit: 125 g tepung terigu, 1 butir telur, 300 ml susu cair, 1 sdm minyak, 1/4 sdt garam\nIsi: 150 g ayam cincang, 1 buah wortel, 50 g kentang, 2 sdm tepung terigu, 200 ml susu cair, 1 siung bawang putih, garam dan lada\nPelapis: 2 butir telur kocok, tepung roti\nMinyak goreng',
   E'Kocok bahan kulit hingga halus, dadar tipis di teflon anti lengket hingga jadi beberapa lembar.\nUntuk isi, tumis bawang putih, ayam, wortel, dan kentang.\nTuang susu dan tepung, aduk hingga kental, beri garam dan lada, dinginkan.\nIsi kulit, lipat menjadi amplop dan gulung.\nCelup ke telur, balur tepung roti.\nGoreng hingga keemasan.',
   40, 25, 8, 'hard', array['ayam', 'goreng', 'jajanan'], 5, true, 'Bisa dibekukan sebelum digoreng sebagai stok camilan.'),
  (hh, 'Dadar Gulung Kelapa', 'snack', 'Dadar hijau berisi kelapa manis gula merah.',
   E'Kulit: 100 g tepung terigu, 1 butir telur, 250 ml santan encer, sedikit pasta pandan, 1 sdm minyak, sejumput garam\nIsi: 150 g kelapa parut, 80 g gula merah sisir, 1 lembar daun pandan, 50 ml air',
   E'Kocok bahan kulit, saring, lalu dadar tipis di teflon.\nMasak gula merah, air, dan daun pandan hingga larut.\nMasukkan kelapa parut, masak hingga kering dan lengket.\nIsi satu sendok kelapa di tiap kulit, gulung.',
   20, 20, 6, 'medium', array['manis', 'kelapa', 'tradisional', 'jajanan'], 5, false, null),
  (hh, 'Kue Cubit', 'snack', 'Kue mungil empuk setengah matang dengan taburan cokelat.',
   E'100 g tepung terigu\n50 g gula pasir\n1 butir telur\n1/2 sdt baking powder\n100 ml susu cair\n1 sdm mentega cair\n1/4 sdt vanili\nCokelat meises atau keju parut',
   E'Kocok telur dengan gula hingga larut.\nMasukkan tepung dan baking powder bergantian dengan susu, aduk rata.\nTambahkan mentega cair dan vanili.\nPanaskan cetakan kue cubit, olesi mentega, tuang adonan.\nBeri meises, tutup, masak api kecil hingga permukaan berlubang dan matang.',
   10, 15, 4, 'easy', array['manis', 'anak', 'jajanan'], 5, true, 'Tanpa cetakan khusus, bisa pakai teflon kecil atau cetakan telur.'),
  (hh, 'Klepon', 'snack', 'Bola ketan hijau berisi gula merah, ditaburi kelapa parut.',
   E'150 g tepung ketan\n50 ml air hangat + pasta pandan\n1 sdm tepung tapioka\n1/4 sdt garam\n60 g gula merah, serut kasar\n100 g kelapa parut\nSejumput garam untuk kelapa',
   E'Campur tepung ketan, tapioka, dan garam, tuang air pandan sedikit demi sedikit, uleni hingga kalis.\nAmbil sedikit adonan, pipihkan, isi gula merah, bulatkan rapat.\nRebus dalam air mendidih hingga mengapung, angkat.\nKukus kelapa parut dengan sejumput garam selama 10 menit.\nGuling klepon di kelapa.',
   25, 15, 4, 'medium', array['manis', 'tradisional', 'ketan', 'jajanan'], 4, false, 'Bulatkan dengan rapat agar gula merah tidak bocor.'),
  (hh, 'Martabak Telur Mini', 'snack', 'Martabak telur kecil dengan isian daging cincang dan daun bawang.',
   E'4 lembar kulit lumpia\n3 butir telur\n100 g daging sapi atau ayam cincang\n1/2 buah bawang bombay, cincang\n2 batang daun bawang, iris\n1 sdt garam\n1/2 sdt lada\n1/2 sdt kunyit atau kari bubuk\nMinyak goreng',
   E'Tumis bawang bombay dan daging dengan kari bubuk, garam, dan lada hingga matang, dinginkan.\nCampur dengan telur dan daun bawang.\nLetakkan satu lembar kulit, tuang sepertiga isian di tengah, lipat membentuk amplop.\nPanggang di teflon dengan sedikit minyak hingga keemasan kedua sisi.\nPotong dan sajikan dengan acar.',
   15, 15, 4, 'medium', array['telur', 'gurih', 'jajanan'], 4, false, null),
  (hh, 'Pisang Molen Cokelat', 'snack', 'Pisang dan cokelat dibalut kulit renyah dan digoreng.',
   E'4 buah pisang kepok, belah\n4 lembar kulit lumpia atau kulit molen\n4 sdm cokelat meses atau cokelat batang\nSedikit air untuk merekatkan\nMinyak goreng',
   E'Letakkan pisang di atas kulit, beri cokelat.\nGulung rapat, rekatkan ujung dengan sedikit air.\nGoreng hingga kulit keemasan dan renyah.\nTiriskan dan potong, sajikan hangat.',
   10, 10, 4, 'easy', array['pisang', 'manis', 'cokelat', 'jajanan'], 4, false, null)
  on conflict (household_id, lower(btrim(title))) do nothing;
end $$;
