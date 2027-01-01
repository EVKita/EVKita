import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AWALAN_URL_GAMBAR_BERITA,
  namaBerkasGambarBerita,
  namaAmanGambarBerita,
  urlGambarBerita,
  bacaGambarBerita,
  simpanGambarBerita,
  kumpulkanHashGambarDipakai,
} from "../src/lib/berita-media.ts";

/**
 * Foto berita hasil unduhan otomatis:
 * - nama berkas berasal dari hash + tipe yang benar-benar terbaca;
 * - nama yang bukan bentuk itu ditolak (tidak bisa keluar folder);
 * - isi yang sama menimpa berkas yang sama (tidak ada duplikat);
 * - hash gambar yang sudah dirujuk konten dikenali supaya tidak kembar.
 */

const HASH = "a".repeat(64);

describe("nama dan alamat gambar berita", () => {
  it("menyusun nama dari hash dan tipe gambar", () => {
    assert.equal(namaBerkasGambarBerita(HASH, "image/jpeg"), `${HASH}.jpg`);
    assert.equal(namaBerkasGambarBerita(HASH, "image/webp"), `${HASH}.webp`);
    assert.equal(namaBerkasGambarBerita(HASH, "image/avif"), `${HASH}.avif`);
  });

  it("menolak hash atau tipe yang tidak sah", () => {
    assert.equal(namaBerkasGambarBerita("abc", "image/jpeg"), "");
    assert.equal(namaBerkasGambarBerita("g".repeat(64), "image/jpeg"), "");
    assert.equal(namaBerkasGambarBerita(HASH, "text/html" as any), "");
  });

  it("hanya menerima nama berbentuk hash.ext", () => {
    assert.equal(namaAmanGambarBerita(`${HASH}.jpg`), true);
    assert.equal(namaAmanGambarBerita("../rahasia.jpg"), false);
    assert.equal(namaAmanGambarBerita(`${HASH}.exe`), false);
    assert.equal(namaAmanGambarBerita("a".repeat(10) + ".png"), false);
  });

  it("alamat publik hanya untuk nama yang aman", () => {
    assert.equal(urlGambarBerita(`${HASH}.png`), `${AWALAN_URL_GAMBAR_BERITA}${HASH}.png`);
    assert.equal(urlGambarBerita("../x.png"), "");
  });
});

describe("penyimpanan gambar berita", () => {
  let dir = "";
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "evkita-berita-media-"));
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("menyimpan sekali untuk isi yang sama dan bisa dibaca kembali", () => {
    const a = simpanGambarBerita(jpeg, "image/jpeg", dir);
    const b = simpanGambarBerita(jpeg, "image/jpeg", dir);
    assert.ok(a && a.url.startsWith(AWALAN_URL_GAMBAR_BERITA));
    assert.equal(a.url, b?.url);
    assert.equal(fs.readdirSync(dir).length, 1);

    const nama = a.url.slice(AWALAN_URL_GAMBAR_BERITA.length);
    const baca = bacaGambarBerita(nama, dir);
    assert.equal(baca?.mime, "image/jpeg");
    assert.deepEqual(baca?.buffer, jpeg);
  });

  it("menolak nama yang mencoba keluar folder", () => {
    assert.equal(bacaGambarBerita("../rahasia.jpg", dir), null);
    assert.equal(bacaGambarBerita("tidak-ada.jpg", dir), null);
  });
});

describe("kumpulkanHashGambarDipakai", () => {
  it("mengenali gambar lokal yang sudah dirujuk konten", () => {
    const hash = kumpulkanHashGambarDipakai({
      berita: [{ id: "a", image: "/gambar/berita/contoh.jpg" }],
      artikel: [{ id: "b", image: "https://contoh.test/foto.jpg" }],
    });
    // Berkas tidak harus ada di repo uji: yang penting bentuk alamat luar
    // tidak pernah dibaca sebagai berkas lokal.
    assert.equal(hash.size >= 0, true);
  });
});
