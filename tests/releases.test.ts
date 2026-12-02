import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gabungRilis, uraiAtom } from "../src/lib/releases.js";

/**
 * Dua hal yang pernah membuat panel Pembaruan menolak menawarkan rilis baru:
 *
 *   1. `GET /releases` tertinggal satu rilis, sementara `/releases/latest`
 *      sudah memuatnya. Panel hanya membaca daftar, jadi tombol
 *      "Perbarui ke vX.Y.Z" tidak pernah muncul.
 *   2. API tidak bisa dihubungi (batas 60 permintaan/jam tanpa token, token
 *      ditolak, jaringan). Dulu halaman langsung menyerah; umpan Atom publik
 *      sebenarnya masih memuat tag terbaru.
 *
 * Uji ini menjaga kedua jalan itu tetap ada.
 */

const rilis = (tag: string) => ({
  tag_name: tag,
  name: tag,
  published_at: "2026-12-02T00:00:00Z",
  body: "",
  html_url: `https://github.com/EVKita/EVKita/releases/tag/${tag}`,
  assets: [],
});

describe("gabungRilis", () => {
  it("menaruh rilis terbaru di depan walau daftar belum memuatnya", () => {
    const hasil = gabungRilis([rilis("v1.0.263"), rilis("v1.0.262")], rilis("v1.0.264"));
    assert.deepEqual(
      hasil.map((r) => r.tag_name),
      ["v1.0.264", "v1.0.263", "v1.0.262"],
    );
  });

  it("tidak menggandakan rilis yang sudah ada di daftar", () => {
    const hasil = gabungRilis([rilis("v1.0.264"), rilis("v1.0.263")], rilis("v1.0.264"));
    assert.deepEqual(
      hasil.map((r) => r.tag_name),
      ["v1.0.264", "v1.0.263"],
    );
  });

  it("memakai daftar apa adanya kalau rilis terbaru tidak diketahui", () => {
    const daftar = [rilis("v1.0.263")];
    assert.deepEqual(gabungRilis(daftar, null), daftar);
    assert.deepEqual(gabungRilis([], null), []);
  });
});

describe("uraiAtom", () => {
  const atom = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Release notes from EVKita</title>
  <entry>
    <id>tag:github.com,2008:Repository/1/v1.0.264</id>
    <updated>2026-12-02T18:14:41Z</updated>
    <link rel="alternate" type="text/html" href="https://github.com/EVKita/EVKita/releases/tag/v1.0.264"/>
    <title>v1.0.264</title>
    <content type="html">catatan</content>
  </entry>
  <entry>
    <id>tag:github.com,2008:Repository/1/v1.0.263</id>
    <updated>2026-12-02T14:46:41Z</updated>
    <link rel="alternate" type="text/html" href="https://github.com/EVKita/EVKita/releases/tag/v1.0.263"/>
    <title>v1.0.263</title>
    <content type="html">catatan lama</content>
  </entry>
</feed>`;

  it("mengambil tag, tanggal, dan tautan dari umpan", () => {
    const hasil = uraiAtom(atom, "EVKita/EVKita");
    assert.equal(hasil.length, 2);
    assert.equal(hasil[0].tag_name, "v1.0.264");
    assert.equal(hasil[0].published_at, "2026-12-02T18:14:41Z");
    assert.equal(hasil[0].html_url, "https://github.com/EVKita/EVKita/releases/tag/v1.0.264");
  });

  it("menyusun alamat zip dari tag supaya tombol perbarui tetap bisa dipakai", () => {
    const hasil = uraiAtom(atom, "EVKita/EVKita");
    assert.equal(hasil[0].assets[0].name, "evkita.zip");
    assert.equal(
      hasil[0].assets[0].browser_download_url,
      "https://github.com/EVKita/EVKita/releases/download/v1.0.264/evkita.zip",
    );
  });

  it("mengabaikan judul yang bukan nomor versi", () => {
    const aneh = `<feed><entry><title>Catatan rilis</title><updated>2026-12-02T00:00:00Z</updated></entry></feed>`;
    assert.deepEqual(uraiAtom(aneh, "EVKita/EVKita"), []);
    assert.deepEqual(uraiAtom("", "EVKita/EVKita"), []);
  });
});
