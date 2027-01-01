import fs from "node:fs";
import path from "node:path";
import { readContent, writeContent } from "./store";
import { SUMBER_BERITA, relevanBerita, judulBersih } from "./berita-sumber.js";
import { normalizeWilayah } from "./region.js";
import { gabungBerita, parseFeed, pangkasBeritaLama, urlKunci } from "./berita-rss.js";
import { perluDiselesaikan, selesaikanTautanGoogle } from "./berita-tautan";

/**
 * Penarik berita harian.
 *
 * Berita Terkini diisi dari RSS resmi tiap penerbit sekali sehari. Yang
 * tersimpan hanyalah judul, ringkasan, tanggal, dan TAUTAN ke halaman
 * aslinya — tidak ada satu paragraf pun isi berita yang disalin, karena
 * gunanya justru mengantar pembaca ke sana.
 *
 * Dua hal yang membuat ini aman dijalankan sendiri:
 *
 *   1. **Sekali sehari.** Tanggal (WIB) terakhir dijalankan disimpan di
 *      `data/berita-jadwal.json`. Muat ulang server tidak memicu penarikan
 *      kedua, dan satu penarikan tidak pernah berjalan dua kali bersamaan.
 *   2. **Tidak pernah menggagalkan permintaan.** `jadwalkanBerita()` dipanggil
 *      middleware dan sengaja tidak ditunggu: kegagalan jaringan penerbit
 *      tidak boleh membuat halaman pembaca lambat atau error.
 */

const JADWAL = path.resolve(process.cwd(), "data/berita-jadwal.json");
/** Batas kewajaran jumlah kartu di Berita Terkini Indonesia.
 *  Dinaikkan ke 50 karena sumber bertambah dari 4 menjadi 7 (Oktober 2026). */
const MAKS_BERITA = 50;
/** Edisi Amerika dan China kini punya masing-masing 4 dan 3 sumber —
 *  dinaikkan ke 20 agar tiap sumber punya jatah yang adil. */
const MAKS_BERITA_US = 20;
const UA = "Mozilla/5.0 (compatible; EVKitaBot/1.0; +https://evkita.com)";


/** Tanggal menurut WIB, bukan zona waktu server (produksi berjalan di UTC). */
export function tanggalWib(d: Date = new Date()): string {
  return new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Senin (WIB) dari minggu berjalan — dipakai sebagai kunci rotasi sorotan
 *  mingguan per edisi. */
function seninMingguIni(tanggal: string): string {
  const d = new Date(tanggal + "T00:00:00+07:00");
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function bacaJadwal(): any {
  try {
    return JSON.parse(fs.readFileSync(JADWAL, "utf8"));
  } catch {
    return {};
  }
}

function tulisJadwal(v: any): void {
  try {
    fs.mkdirSync(path.dirname(JADWAL), { recursive: true });
    fs.writeFileSync(JADWAL, JSON.stringify(v));
  } catch {
    /* Jadwal bersifat best-effort; kegagalan menulisnya tidak fatal. */
  }
}

/** Mengambil satu feed, menyaring yang relevan, memetakan ke bentuk berita. */
async function ambilSumber(sumber: { id: string; nama: string; feed: string; stripJudul?: string; wilayah?: string }): Promise<{ items: any[]; error: string }> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(sumber.feed, {
      headers: {
        "user-agent": UA,
        accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
      },
      signal: c.signal,
    });
    if (!r.ok) return { items: [], error: `http${r.status}` };
    const xml = await r.text();
    const items = parseFeed(xml)
      .filter((it) => relevanBerita(`${it.title} ${it.link}`))
      .map((it) => ({
        id: "",
        title: judulBersih(sumber, it.title),
        source: sumber.nama,
        url: it.link,
        date: it.date || tanggalWib(),
        /* Foto bawaan feed (enclosure/media:content) ditampung dulu sebagai
           alamat sumber; sebelum disimpan, `perbaruiBerita()` mengunduhnya
           ke `data/berita-gambar/` supaya tidak ada hotlink di content. */
        image: /^https?:\/\//i.test(String(it.image || "").trim()) ? String(it.image).trim() : "",
        video: /^https?:\/\//i.test(String(it.video || "").trim()) ? String(it.video).trim() : "",
        excerpt: it.excerpt,
        featured: false,
        status: "published",
        publishAt: "",
        /* Edisi berita mengikuti edisi sumbernya — satu tarikan mengisi
           Indonesia, Amerika, dan China sekaligus. */
        wilayah: ((sumber as any).wilayah === "us" ? "us" : (sumber as any).wilayah === "cn" ? "cn" : "id") as string,
        updatedAt: new Date().toISOString(),
        updatedBy: "",
      }));

    /*
     * Alamat perantara Google News ditukar dengan alamat penerbit aslinya.
     * Dibatasi dua belas per sumber per putaran: satu feed pencarian bisa
     * berisi puluhan tautan, dan tiap penukaran berarti dua permintaan HTTP.
     * Yang gagal tetap memakai alamat Google News — beritanya tidak hilang,
     * hanya kartunya tetap tanpa foto.
     */
    const perlu = items.filter((b) => perluDiselesaikan(b.url)).slice(0, 12);
    if (perlu.length) {
      await Promise.all(
        perlu.map(async (b) => {
          const asli = await selesaikanTautanGoogle(b.url);
          if (asli) b.url = asli;
        })
      );
    }

    return { items, error: "" };
  } catch {
    return { items: [], error: "jaringan" };
  } finally {
    clearTimeout(t);
  }
}

let sedangJalan = false;

/**
 * Apakah hasil tarikan terakhir masih ada di konten?
 *
 * "Sudah berhasil hari ini" di berkas jadwal tidak menjamin beritanya masih
 * ada: `content.json` bisa ditimpa sesudahnya — dipulihkan dari cadangan, atau
 * disalin dari paket rilis oleh `deploy.sh` saat `EVKITA_SYNC_CONTENT=1`.
 * Tanpa pemeriksaan ini Berita Terkini kembali ke isi lama dan baru ditarik
 * ulang esok pagi. Penanda = kunci alamat berita terbaru hasil tarikan.
 */
function penandaMasihAda(penanda: unknown): boolean {
  const k = String(penanda || "");
  if (!k) return false;
  // "*" = tarikan berhasil tapi daftar memang kosong; tidak ada yang bisa hilang.
  if (k === "*") return true;
  try {
    return (readContent().berita || []).some((b: any) => urlKunci(b && b.url) === k);
  } catch {
    return true;
  }
}

/**
 * Menarik seluruh sumber dan menggabungkannya ke `content.berita`.
 *
 * @param paksa `true` untuk mengabaikan penjaga "sekali sehari" (tombol panel).
 */
export async function perbaruiBerita({ paksa = false }: { paksa?: boolean } = {}) {
  const hariIni = tanggalWib();
  const jadwal = bacaJadwal();
  /* Hari ini dilewati hanya bila putaran terakhir BERHASIL. Gagal — semua
     sumber mati atau tak ada yang bisa diambil — boleh dicoba lagi di
     kunjungan berikutnya, bukan hangus sehari penuh. Sebelumnya tanggal
     ditandai SEBELUM menarik, jadi satu kegagalan sesaat menghanguskan
     seluruh harinya tanpa jejak. */
  if (!paksa && jadwal.tanggal === hariIni && jadwal.hasil && jadwal.hasil.ok && penandaMasihAda(jadwal.penanda)) {
    return { dilewati: true, tanggal: hariIni };
  }
  if (sedangJalan) return { dilewati: true, tanggal: hariIni };

  sedangJalan = true;

  try {
    const hasil = await Promise.all(SUMBER_BERITA.map((s) => ambilSumber(s)));
    const gagal = SUMBER_BERITA.filter((_, i) => hasil[i].error).map((s) => s.nama);
    /* Gabung per edisi supaya jatah Indonesia tidak dimakan Amerika atau
       China dan sebaliknya — masing-masing punya batasnya sendiri. */
    const baruId: any[] = [];
    const baruUs: any[] = [];
    const baruCn: any[] = [];
    hasil.forEach((h, i) => {
      const w = (SUMBER_BERITA[i] as any)?.wilayah;
      for (const b of h.items || []) (w === "us" ? baruUs : w === "cn" ? baruCn : baruId).push(b);
    });
    const content = readContent();
    const lama = content.berita || [];
    const lamaId = lama.filter((b: any) => normalizeWilayah(b && b.wilayah) === "id");
    const lamaUs = lama.filter((b: any) => normalizeWilayah(b && b.wilayah) === "us");
    const lamaCn = lama.filter((b: any) => normalizeWilayah(b && b.wilayah) === "cn");
    const gId = gabungBerita(lamaId, baruId, MAKS_BERITA);
    const gUs = gabungBerita(lamaUs, baruUs, MAKS_BERITA_US);
    const gCn = gabungBerita(lamaCn, baruCn, MAKS_BERITA_US);
    /* Batas dua bulan diterapkan SESUDAH penggabungan: berita lama yang masih
       tersimpan dari tarikan sebelumnya ikut dibersihkan pada putaran hari
       ini, bukan menunggu batas jumlah mendorongnya keluar. */
    const pId = pangkasBeritaLama(gId.daftar);
    const pUs = pangkasBeritaLama(gUs.daftar);
    const pCn = pangkasBeritaLama(gCn.daftar);
    const daftar = [...pId.daftar, ...pUs.daftar, ...pCn.daftar].sort((a: any, b: any) =>
      String((b && b.date) || "").localeCompare(String((a && a.date) || ""))
    );
    const ditambah = gId.ditambah + gUs.ditambah + gCn.ditambah;
    const dipangkas = pId.dipangkas + pUs.dipangkas + pCn.dipangkas;
    /* Sorotan mingguan: pilih satu berita (heuristik: ringkasan terpanjang
       di 7 hari terakhir) per edisi, diputar sekali per minggu. Hanya
       berita tarikan (updatedBy kosong) yang dikelola otomatis — sorotan
       redaksi (updatedBy terisi) tidak pernah disentuh. */
    const weekKey = seninMingguIni(hariIni);
    const jadwalLama = bacaJadwal();
    let featuredBerubah = false;
    if (jadwalLama.featuredWeek !== weekKey) {
      // Satu sorotan per edisi: sorotan lama (termasuk pilihan redaksi
      // sebelumnya) menjadi berita biasa, lalu yang paling baru di edisi itu
      // diangkat sebagai sorotan tunggal.
      for (const b of daftar) {
        if (b && b.featured) {
          b.featured = false;
          b.autoFeatured = false;
          featuredBerubah = true;
        }
      }
      for (const w of ["id", "us", "cn"]) {
        const kandidat = daftar
          .filter((b: any) => normalizeWilayah(b && b.wilayah) === w)
          .sort((a: any, b: any) => String((b && b.date) || "").localeCompare(String((a && a.date) || "")));
        if (kandidat.length) {
          const pilih = kandidat[0];
          pilih.featured = true;
          pilih.autoFeatured = true;
          featuredBerubah = true;
        }
      }
    }
    /* Foto berita tidak boleh di-hotlink. Foto dari feed dan hasil og:image
       diunduh ke `data/berita-gambar/` lalu dirujuk lewat
       `/api/berita-gambar/<hash>.<ext>`; gambar dengan isi yang sama tidak
       dipakai dua entri. Foto yang ditetapkan redaksi (`updatedBy` terisi)
       tidak disentuh. */
    const sebelumGambar = new Map<any, string>();
    for (const b of daftar) sebelumGambar.set(b, String((b && b.image) || ""));
    try {
      const { kumpulkanHashGambarDipakai, lokalkanGambarBerita } = await import("./berita-media");
      const { petaGambarBerita, kunciKanonik } = await import("./berita-gambar.js");
      const dipakai = kumpulkanHashGambarDipakai({ ...content, berita: daftar });
      const antrean: Array<{ b: any; url: string }> = [];
      const perluGambar = daftar.filter(
        (b: any) => b && !b.updatedBy && !String(b.image || "").trim() && b.url
      );
      for (const b of daftar) {
        if (!b || b.updatedBy) continue;
        const img = String(b.image || "").trim();
        if (/^https?:\/\//i.test(img)) {
          /* Dibuang dulu supaya kegagalan mengunduh tidak meninggalkan URL
             luar di content.json. */
          b.image = "";
          antrean.push({ b, url: img });
        }
      }
      if (perluGambar.length) {
        const kurangGambar = perluGambar.map((b: any) => String(b.url));
        try {
          const nodeFs = await import("node:fs");
          const nodePath = await import("node:path");
          const cacheFile = nodePath.join(nodePath.resolve(process.cwd(), "data"), "berita-gambar.json");
          const cache = JSON.parse(nodeFs.readFileSync(cacheFile, "utf8") || "{}");
          let del = 0;
          for (const u of kurangGambar) {
            const k = kunciKanonik(u);
            if (k && cache[k] && !cache[k].image) { delete cache[k]; del++; }
          }
          if (del) nodeFs.writeFileSync(cacheFile, JSON.stringify(cache));
        } catch {
          /* cache tidak ada atau rusak — abaikan */
        }
        try {
          const peta = await petaGambarBerita(kurangGambar, 24);
          for (const b of perluGambar) {
            const img = peta[kunciKanonik(String(b.url))];
            if (img && /^https?:\/\//i.test(img)) antrean.push({ b, url: img });
          }
        } catch {
          /* pengayaan foto best-effort */
        }
      }
      /* Batasi jumlah unduhan per putaran supaya satu tarikan penuh tidak
         menahan proses terlalu lama; sisanya dicoba lagi besok. */
      const kandidat = antrean.slice(0, 48);
      let posisi = 0;
      await Promise.all(
        Array.from({ length: Math.min(6, kandidat.length) }, async () => {
          for (;;) {
            const i = posisi++;
            if (i >= kandidat.length) return;
            const { b, url } = kandidat[i];
            const lokal = await lokalkanGambarBerita(url, dipakai);
            if (lokal) b.image = lokal;
          }
        })
      );
    } catch {
      /* pengayaan foto best-effort — berita tetap tersimpan tanpa foto */
    }
    const gambarBerubah = daftar.some(
      (b: any) => sebelumGambar.get(b) !== String((b && b.image) || "")
    );

    if (ditambah > 0 || dipangkas > 0 || featuredBerubah || gambarBerubah) {
      const segar = { ...content, berita: daftar };
      writeContent(segar);
      /* Sama seperti auto-update kendaraan: siapkan terjemahan EN/ZH sekarang
         supaya pembaca asing tidak menunggu batch pertama. Best-effort. */
      try {
        const { terjemahContent } = await import("./terjemahan.js");
        await terjemahContent(segar, "en");
        await terjemahContent(segar, "zh");
      } catch {
        /* abaikan */
      }
      /* Panaskan cache thumbnail untuk beberapa berita teratas. Beranda dan
         /berita membaca og:image penerbit saat render; tanpa pemanasan ini
         permintaan pertama sesudah tarikan harian menunggu situs penerbit
         satu per satu. Sengaja TIDAK ditunggu: berita sudah tersimpan, dan
         kegagalan jaringan tidak boleh menggagalkan putaran. */
      void import("./berita-gambar")
        .then(({ petaGambarBerita }) =>
          petaGambarBerita(daftar.slice(0, 12).map((b: any) => String(b?.url || "")))
        )
        .catch(() => {});
    }

    /* Berhasil bila ada yang ditambah, atau semua sumber terbaca (hanya
       memang tidak ada kabar EV baru). Gagal sebagian tapi ada hasil tetap
       dihitung selesai — sumber yang mati dicoba lagi besok. */
    const ok = ditambah > 0 || gagal.length === 0;
    const ringkas = {
      dilewati: false,
      tanggal: hariIni,
      ditambah,
      dipangkas,
      total: daftar.length,
      sumber: SUMBER_BERITA.map((s) => s.nama),
      gagal,
      ok,
      ...(gagal.length && ditambah === 0 ? { error: `sumber mati: ${gagal.join(", ")}` } : {}),
    };
    const terbaru = daftar.find((b: any) => b && b.url);
    tulisJadwal({ tanggal: hariIni, hasil: ringkas, penanda: terbaru ? urlKunci(terbaru.url) : "*", featuredWeek: weekKey });
    return ringkas;
  } catch (e: any) {
    const ringkas = { dilewati: false, tanggal: hariIni, ditambah: 0, ok: false, error: String((e && e.message) || e) };
    tulisJadwal({ tanggal: hariIni, hasil: ringkas });
    return ringkas;
  } finally {
    sedangJalan = false;
  }
}

/**
 * Dipanggil middleware di setiap permintaan. Tidak ditunggu dan tidak pernah
 * melempar — lihat catatan di atas berkas ini.
 */
export function jadwalkanBerita(): void {
  try {
    const jam = new Date(Date.now() + 7 * 3600 * 1000).getUTCHours();
    // Sebelum pukul 04.00 WIB biarkan sepi; penarikan pertama hari itu terjadi
    // pada permintaan pertama setelahnya.
    if (jam < 4) return;
    void perbaruiBerita().catch(() => {});
  } catch {
    /* tidak ada yang boleh menjatuhkan middleware */
  }
}
