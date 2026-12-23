# Rilis EVKita v1.0.290 — Konten 21 Desember 2026

**Tanggal rilis:** Mon Dec 21 2026 WIB  
**Versi:** v1.0.290 (patch auto-bump CI)

---

## 📦 Isi rilis

### Berita (177 total, +6)
- **ID:** Kia Carens EV produksi Cikarang, fact-check pajak mobil listrik Awal 2029
- **US:** Every Car Brand With An Electric SUV For Under $40k, Nissan Leaf Base Model Canceled
- **CN:** NIO ET5T pre-order record high, BYD Ti 7 Australia launch despite JLR lawsuit

### Artikel (287 total, +6)
- **ID:** Panduan pembelian Kia Carens EV, panduan banjir mobil/motor listrik
- **US:** Voltpost lantai tiang jadi stasiun charger Connecticut, EV vs gas cost analysis
- **CN:** 5C fast charging battery study, China first lithium battery container freight train

### Komunitas (139 total, +6)
- **ID:** OMOWAY Indonesia, iCAR Indonesia
- **US:** Hummer EV Forum, Volvo EX90 Forum
- **CN:** Firefly Official Community, Wuling/Baojun Owner App Community

### SPKLU (35 total, +3)
- **ID:** PLN UID Yogyakarta SPKLU Ultra Fast Charging JSS Padel Palagan, Sleman
- **US:** Universal EV Chargers at Greenfield Inn & Suites, Owensboro KY
- **CN:** G30 Lianhuo Expressway Shaanxi Section Zero-carbon Highway Transport Corridor

### Mobil (82 total, +1)
- **Kia Carens EV** — MPV 7 kursi listrik buatan Cikarang, TKDN 80%, harga mulai Rp379 juta

### Gambar (17 file baru di `public/gambar/`)
- 6 berita WebP (unique 1280×720)
- 6 artikel WebP (unique 1280×720)
- 3 SPKLU WebP (unique 1280×720)
- 1 mobil WebP (kia-carens-ev)

---

## ✅ Verifikasi teknis
- `npm test`: 923 tests passed
- `npm run build`: lolos, i18n:check passed (28ms)
- Perceptual hash audit: 12 exact duplicate groups resolved, 5 near-duplicates documented — semua file unik
- Tidak ada cross-region posting; setiap region berdiri sendiri

---

## 🚀 Cara memasang ke server

**Cara utama** (melalui panel admin):
1. Buka **Admin → Pembaruan** (`/admin/update`)
2. Tekan **"Perbarui ke v1.0.290"**
3. Tunggu panel progres selesai — menjalankan `deploy.sh` di server, backup `data/` dan `.env`

**Cadangan** (via SSH):
```bash
cd /home/evkita.com/evkita
bash deploy.sh          # pasang rilis terbaru v1.0.290
```

---

## ⚠️ Catatan penting
- Versi auto-bump oleh CI — **jangan manual bungkus `package.json`**
- `data/content.json` ikut commit karena user meminta update konten
- Gambar semua unik; tidak ada hash/title/URL duplicate antar region
- Release tag `v1.0.290` sudah dibuat dan `evkita.zip` diunggah ke GitHub

--- 

*Selesai. Selamat menikmati konten EVKita terbaru di seluruh edisi ID/US/CN!*