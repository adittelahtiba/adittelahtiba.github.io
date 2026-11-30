-- =============================================================================
-- seed_recipes_breakfast.sql — 7 resep sarapan contoh. Idempotent (aman dijalankan ulang).
-- Jalankan di Supabase SQL Editor SETELAH migrasi 018. Memakai household pertama.
-- =============================================================================
do $$
declare hh uuid;
begin
  select id into hh from public.households order by created_at limit 1;
  if hh is null then raise exception 'Belum ada household. Jalankan setup_household.sql dulu.'; end if;

  insert into public.recipes (household_id, title, meal_type, description, ingredients, steps, prep_minutes, cook_minutes, servings, difficulty, tags, rating, is_favorite, notes)
  values
  (hh, 'Nasi Goreng Kampung', 'breakfast', 'Nasi goreng sederhana berbumbu bawang dan cabai, cocok untuk memanfaatkan nasi semalam.',
   E'3 piring nasi putih dingin\n3 siung bawang putih, cincang\n4 siung bawang merah, iris tipis\n3 buah cabai rawit\n2 sdm kecap manis\n1 sdt garam\n2 butir telur\n1 batang daun bawang, iris\nMinyak goreng secukupnya',
   E'Panaskan minyak, tumis bawang putih dan bawang merah hingga harum.\nMasukkan cabai, tumis sebentar.\nTambahkan telur, orak-arik hingga setengah matang.\nMasukkan nasi, aduk rata dengan api besar.\nTambahkan kecap manis dan garam, aduk hingga merata.\nTaburkan daun bawang, angkat dan sajikan.',
   10, 10, 3, 'easy', array['nasi', 'cepat', 'pedas'], 5, true, 'Tambah kerupuk dan acar untuk pelengkap.'),
  (hh, 'Bubur Ayam Sederhana', 'breakfast', 'Bubur nasi gurih dengan suwiran ayam dan taburan pelengkap.',
   E'1 cangkir beras\n8 cangkir air kaldu ayam\n200 g dada ayam rebus, suwir\n2 sdm bawang goreng\n1 batang daun bawang, iris\n2 sdm kecap asin\n1 sdt garam\nKerupuk dan kecap manis untuk sajian',
   E'Masak beras dengan kaldu ayam di api kecil sambil sesekali diaduk hingga lembut menjadi bubur (sekitar 45 menit).\nBumbui dengan garam.\nTata bubur di mangkuk, beri suwiran ayam.\nTaburi bawang goreng dan daun bawang.\nSajikan dengan kecap asin, kecap manis, dan kerupuk.',
   15, 45, 4, 'medium', array['bubur', 'hangat', 'ayam'], 4, false, 'Bubur bisa dimasak di slow cooker semalaman.'),
  (hh, 'Omelet Sayur dan Roti Panggang', 'breakfast', 'Sarapan tinggi protein dengan sayuran segar.',
   E'3 butir telur\n2 sdm susu cair\n1/2 buah paprika, cincang\n1 buah tomat kecil, cincang\n2 sdm bawang bombay cincang\n1 sdm mentega\nGaram dan lada secukupnya\n4 lembar roti tawar',
   E'Kocok telur dengan susu, garam, dan lada.\nPanaskan mentega, tumis bawang bombay, paprika, dan tomat 2 menit.\nTuang telur kocok, masak dengan api kecil hingga set.\nLipat omelet menjadi dua.\nPanggang roti dan sajikan bersama omelet.',
   10, 8, 2, 'easy', array['telur', 'sayur', 'protein', 'cepat'], 4, true, null),
  (hh, 'Oatmeal Pisang Madu', 'breakfast', 'Oatmeal hangat yang mengenyangkan dan manis alami.',
   E'1/2 cangkir oat instan\n1 cangkir susu atau air\n1 buah pisang matang, iris\n1 sdm madu\n1 sdm kacang cincang\nKayu manis bubuk secukupnya',
   E'Rebus oat dengan susu di api kecil sambil diaduk sekitar 5 menit.\nTuang ke mangkuk.\nTata irisan pisang di atasnya.\nSiram madu, taburi kacang dan kayu manis.',
   3, 5, 1, 'easy', array['sehat', 'manis', 'cepat', 'vegetarian'], 3, false, 'Bisa diganti buah beri atau apel.'),
  (hh, 'Pancake Pisang', 'breakfast', 'Pancake empuk dengan pisang tumbuk, favorit anak-anak.',
   E'1 cangkir tepung terigu\n1 sdt baking powder\n1 sdm gula pasir\n1 buah pisang matang, tumbuk\n1 butir telur\n3/4 cangkir susu cair\n2 sdm mentega cair\nMadu atau sirup untuk sajian',
   E'Campur tepung, baking powder, dan gula.\nKocok telur dengan susu, pisang tumbuk, dan mentega cair.\nTuang ke campuran kering, aduk rata secukupnya (jangan berlebihan).\nPanaskan teflon anti lengket, tuang satu sendok sayur adonan.\nBalik saat gelembung muncul, masak hingga keemasan.\nSajikan dengan madu.',
   10, 15, 3, 'easy', array['manis', 'anak', 'pisang'], 5, true, 'Adonan tidak perlu halus, sedikit bergerindil lebih empuk.'),
  (hh, 'Yogurt Parfait Buah dan Granola', 'breakfast', 'Sarapan dingin tanpa memasak, segar dan ringan.',
   E'1 cangkir yogurt plain\n1/2 cangkir granola\n1/2 cangkir potongan buah (stroberi, pisang, atau mangga)\n1 sdm madu',
   E'Masukkan setengah yogurt ke gelas.\nTambahkan sebagian granola dan buah.\nUlangi lapisan yogurt, granola, dan buah.\nSiram madu di atasnya dan sajikan segera.',
   5, 0, 1, 'easy', array['sehat', 'tanpa masak', 'cepat', 'vegetarian'], 4, false, 'Sajikan segera agar granola tetap renyah.'),
  (hh, 'Mie Goreng Telur Sayur', 'breakfast', 'Mie goreng rumahan dengan telur dan sawi.',
   E'2 bungkus mie instan (rebus, tiriskan)\n2 butir telur\n1 ikat sawi hijau, potong\n3 siung bawang putih, cincang\n2 sdm kecap manis\n1 sdm saus tiram\nMinyak goreng secukupnya\nBawang goreng untuk taburan',
   E'Tumis bawang putih hingga harum.\nMasukkan telur, orak-arik.\nTambahkan sawi, tumis sebentar.\nMasukkan mie, kecap manis, saus tiram, dan bumbu mie instan sesuai selera.\nAduk rata, taburi bawang goreng, sajikan.',
   10, 10, 2, 'easy', array['mie', 'cepat', 'telur'], 3, false, null)
  on conflict (household_id, lower(btrim(title))) do nothing;
end $$;
