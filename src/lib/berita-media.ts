import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { IMAGE_EXT, type ImageMime } from "./imagefile";
import { unduhGambarResmi } from "./media-resmi";

/**
 * Penyimpanan foto berita yang diunduh penarik RSS.
 *
 * Foto dari feed atau og:image penerbit TIDAK boleh berakhir sebagai hotlink
 * di `content.json`: alamatnya bisa mati kapan saja, dan berkas yang sama
 * bisa dipakai dua berita berbeda. Karena itu gambar diunduh lewat aturan
 * aman `unduhGambarResmi()` (hanya http/https, nama domain sungguhan, DNS
 * diperiksa di setiap pengalihan), disimpan dengan nama dari hash isinya,
 * dan dirujuk lewat `/api/berita-gambar/<hash>.<ext>`.
 *
 * Disimpan di `data/berita-gambar/`, bukan `public/gambar/`: server produksi
 * hanya membawa `dist/client` (tidak ada folder `public/`), dan `data/`
 * bertahan melewati pembaruan. Rutenya membaca folder itu langsung.
 */

export const AWALAN_URL_GAMBAR_BERITA = "/api/berita-gambar/";

const MIME_DARI_EKSTENSI: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

/** Folder penyimpanan foto berita hasil unduhan otomatis. */
export function dirGambarBerita(): string {
  return path.resolve(process.cwd(), "data", "berita-gambar");
}

/** Hash isi gambar; dipakai untuk nama berkas dan pencegah duplikasi. */
export function hashGambar(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/** Nama berkas dari hash + tipe gambar yang benar-benar terbaca. Murni. */
export function namaBerkasGambarBerita(hash: string, mime: ImageMime): string {
  const ext = IMAGE_EXT[mime];
  if (!/^[a-f0-9]{16,64}$/.test(String(hash || "")) || !ext) return "";
  return `${hash}${ext}`;
}

/** Hanya nama yang bentuknya persis hasil `namaBerkasGambarBerita()`. Murni. */
export function namaAmanGambarBerita(nama: string): boolean {
  return /^[a-f0-9]{16,64}\.(?:jpg|png|webp|gif|avif)$/.test(String(nama || ""));
}

/** Alamat publik sebuah berkas foto berita. Murni. */
export function urlGambarBerita(nama: string): string {
  return namaAmanGambarBerita(nama) ? AWALAN_URL_GAMBAR_BERITA + nama : "";
}

/** Membaca kembali satu berkas foto berita, atau null kalau tidak ada. */
export function bacaGambarBerita(
  nama: string,
  dir: string = dirGambarBerita()
): { buffer: Buffer; mime: string } | null {
  if (!namaAmanGambarBerita(nama)) return null;
  try {
    const buffer = fs.readFileSync(path.join(dir, nama));
    const ext = path.extname(nama).slice(1).toLowerCase();
    return { buffer, mime: MIME_DARI_EKSTENSI[ext] || "application/octet-stream" };
  } catch {
    return null;
  }
}

/**
 * Menulis gambar ke folder penyimpanan dengan nama dari hash isinya.
 * Gambar yang sama persis menimpa berkas yang sama, jadi tidak ada duplikat.
 */
export function simpanGambarBerita(
  buf: Buffer,
  mime: ImageMime,
  dir: string = dirGambarBerita()
): { url: string; hash: string } | null {
  if (!buf || !buf.length) return null;
  const hash = hashGambar(buf);
  const nama = namaBerkasGambarBerita(hash, mime);
  if (!nama) return null;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, nama);
    if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
    return { url: urlGambarBerita(nama), hash };
  } catch {
    return null;
  }
}

/**
 * Mengunduh satu gambar dari situs penerbit lalu menyimpannya sebagai berkas
 * sendiri. Mengembalikan alamat lokal, atau "" kalau gagal / gambarnya sudah
 * dipakai entri lain (hash ada di `dipakai`).
 */
export async function lokalkanGambarBerita(
  urlMentah: string,
  dipakai: Set<string>,
  dir: string = dirGambarBerita()
): Promise<string> {
  try {
    const hasil = await unduhGambarResmi(String(urlMentah || ""));
    if (!hasil || !hasil.buffer || !hasil.buffer.length) return "";
    const hash = hashGambar(hasil.buffer);
    if (dipakai.has(hash)) return "";
    const nama = namaBerkasGambarBerita(hash, hasil.mime);
    if (!nama) return "";
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, nama);
    if (!fs.existsSync(file)) fs.writeFileSync(file, hasil.buffer);
    dipakai.add(hash);
    return urlGambarBerita(nama);
  } catch {
    return "";
  }
}

function berkasDariAlamat(nilai: string): string[] {
  const v = String(nilai || "").trim();
  if (!v) return [];
  if (v.startsWith("/gambar/")) {
    const rel = v.replace(/^\/+/, "");
    return [
      path.resolve(process.cwd(), "public", rel),
      path.resolve(process.cwd(), "dist", "client", rel),
    ];
  }
  if (v.startsWith("/api/uploads/")) {
    const nama = v.slice("/api/uploads/".length);
    if (/^[a-zA-Z0-9._-]+$/.test(nama)) {
      return [path.resolve(process.cwd(), "data", "uploads", nama)];
    }
    return [];
  }
  if (v.startsWith(AWALAN_URL_GAMBAR_BERITA)) {
    const nama = v.slice(AWALAN_URL_GAMBAR_BERITA.length);
    if (namaAmanGambarBerita(nama)) return [path.join(dirGambarBerita(), nama)];
  }
  return [];
}

/**
 * Kumpulan hash semua gambar lokal yang sudah dirujuk konten. Dipakai supaya
 * gambar hasil unduhan otomatis tidak pernah menjadi kembaran gambar yang
 * sudah dipakai entri lain, di koleksi mana pun.
 */
export function kumpulkanHashGambarDipakai(content: any): Set<string> {
  const hasil = new Set<string>();
  const lihat = (nilai: any): void => {
    if (Array.isArray(nilai)) {
      for (const x of nilai) lihat(x);
      return;
    }
    if (typeof nilai !== "string") return;
    for (const file of berkasDariAlamat(nilai)) {
      try {
        if (!fs.existsSync(file)) continue;
        hasil.add(hashGambar(fs.readFileSync(file)));
      } catch {
        /* berkas yang tidak terbaca dilewati */
      }
    }
  };

  for (const kolom of ["cars", "motors", "spklu", "bengkel", "berita", "artikel", "komunitas"]) {
    for (const item of Array.isArray(content?.[kolom]) ? content[kolom] : []) {
      if (!item || typeof item !== "object") continue;
      lihat(item.image);
      lihat(item.video);
      lihat(item.gallery);
    }
  }
  const site = content?.site || {};
  lihat(site.logoImage);
  lihat(site.heroImage);
  lihat(site.seoOgImage);
  return hasil;
}
