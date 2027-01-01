import type { APIRoute } from "astro";
import { bacaGambarBerita } from "../../../lib/berita-media";

/**
 * Menyajikan foto berita hasil unduhan otomatis (`data/berita-gambar/`).
 *
 * Foto yang ikut dibundel ke `public/gambar/berita/` dilayani sebagai aset
 * statis biasa; rute ini hanya menutup berkas yang lahir saat server berjalan
 * (penarik RSS harian). Nama berkas berasal dari hash isi, jadi isinya tidak
 * pernah berubah: cache panjang aman.
 */
export const GET: APIRoute = ({ params }) => {
  const nama = String(params.name || "");
  const file = bacaGambarBerita(nama);
  if (!file) return new Response("Not found", { status: 404 });

  return new Response(file.buffer, {
    status: 200,
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
};
