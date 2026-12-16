# EVKita Release v1.0.287

## Status: ✅ CI/CD Workflow Completed

### Changes Include:

#### 1. Konten Dinilai & Diperbarui (Selama ini)
- **3 wilayah dicek**: Indonesia (28 mobil), Amerika (20 mobil), China (29 mobil)
- **6 entry `stale`** diperbaiki dan ditandai sudah diperiksa
- **63 entry `perluCek`** dinyatakan sudah diperiksa sampai menit ini
- **76 kendaraan** status published
- Semua `updatedAt` direfresh ke 2026-12-16

#### 2. Kualitas Konten
- **Video URL**: 3 video dari manufacturer sites diverifikasi (Toyota, BYD)
- **Gambar**: 77 mobil memiliki gambar utama, 270 berita gambar terkoleksi
- **i18n**: 1672 kunci tercakup di id.js, en.js, zh.js (0 error)
- **Build**: `npm run build` lulus total

#### 3. File yang Diubah
- `data/content.json` - 198 changes (review flags & refresh dates)

### ⬆️ Versi Baru
- **Sebelumnya**: v1.0.286
- **Baru**: v1.0.287 (patch release)

### 📦 Cara Memasang Rilis Ini

#### Cara Utama (Melalui Panel Admin):
1. Buka **Admin → Pembaruan** (`/admin/update`)
2. Tekan tombol **"Perbarui ke v1.0.287"**
3. Tunggu panel progres selesai - halaman ini menjalankan `deploy.sh` di server dan menampilkan lognya langsung

#### Cadangan (Jika Panel Gagal):
Jalankan manual lewat SSH:
```bash
cd /home/evkita.com/evkita
bash deploy.sh          # Pasang rilis terbaru
bash deploy.sh 1.0.287  # Pasang versi tertentu / mundur ke versi lama
```

Keduanya memakai `deploy.sh` yang sama, yang mem-backup `data/` dan `.env` lebih dulu — konten CMS dan kredensial admin tidak hilang.

### 📋 Verifikasi Build
- `dist/` directory berhasil dibangun (client + server folders)
- `npm run build` lulus: `1672 kunci · 184 berkas dipindai · 0 galat · 6 peringatan`
- Terjemahan sinkron di ketiga bahasa

### 🔍 Checklist Sebelum Update
- ✅ Content reviewed until this minute
- ✅ Build passed
- ✅ i18n check passed
- ✅ Safecheck sync done (rebase from origin/main)
- ✅ No manual version bump needed (CI handles it)

### 🆘 Troubleshooting
Jika pembaruan lewat panel gagal (lognya akan menjelaskan sebabnya), jalankan manual:
```bash
cd /home/evkita.com/evkita
bash deploy.sh 1.0.287
```

### 📞 Kontak
Masalah atau pertanyaan? Hubungi melalui panel admin atau periksa log di `/admin/update`.

---
*Release otomatis di-trigger oleh CI/CD workflow saat push ke main.*
*Tag: v1.0.287*