import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  KONTEN_DEFAULTS,
  normalkanKonten,
  alamatSah,
  kunciUsulan,
  kunciTerpakai,
  saringUsulan,
  bersihkanEntri,
  usulanKeEntri,
  idUnik,
} from "../src/lib/konten-otomatis-aturan.js";
import { ringkasArtikelOtomatis } from "../src/lib/konten-otomatis";

/**
 * Aturan konten otomatis dipakai dua tempat: mesin server dan panel admin.
 * Yang diuji di sini adalah bagian yang membuatnya aman berjalan sendiri —
 * nilai bawaan, penyaringan alamat, anti-ulang, dan bentuk entri baru.
 *
 * Kalau salah satu uji di bawah gagal, usulan AI bisa masuk situs tanpa
 * persetujuan atau menimpa entri yang sudah ada.
 */

describe("normalkanKonten", () => {
  it("memakai nilai bawaan saat berkas belum ada", () => {
    assert.deepEqual(normalkanKonten(undefined), KONTEN_DEFAULTS);
    assert.deepEqual(normalkanKonten(null), KONTEN_DEFAULTS);
  });

  it("mengubah teks dari formulir menjadi nilai yang benar", () => {
    const s = normalkanKonten({
      aktif: "false",
      mulaiJam: "7",
      berita: "0",
      artikel: 1,
      komunitas: true,
      direktori: false,
      produk: "false",
    });
    assert.equal(s.aktif, false);
    assert.equal(s.mulaiJam, 7);
    assert.equal(s.berita, false);
    assert.equal(s.artikel, true);
    assert.equal(s.komunitas, true);
    assert.equal(s.direktori, false);
    assert.equal(s.produk, false);
  });

  it("menjepit jam ke rentang 0–23 dan menolak angka aneh", () => {
    assert.equal(normalkanKonten({ mulaiJam: 99 }).mulaiJam, 23);
    assert.equal(normalkanKonten({ mulaiJam: -4 }).mulaiJam, 0);
    assert.equal(normalkanKonten({ mulaiJam: "abc" }).mulaiJam, KONTEN_DEFAULTS.mulaiJam);
    assert.equal(normalkanKonten({ mulaiJam: 6.7 }).mulaiJam, 7);
  });
});

describe("alamatSah", () => {
  it("menerima http/https dengan nama domain", () => {
    assert.equal(alamatSah("https://www.pln.co.id/spklu"), "https://www.pln.co.id/spklu");
    assert.equal(alamatSah("  http://example.com  "), "http://example.com/");
  });

  it("menolak skema selain http/https", () => {
    for (const v of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "ftp://example.com"]) {
      assert.equal(alamatSah(v), "", v);
    }
  });

  it("menolak alamat IP, localhost, dan alamat berkredensial", () => {
    for (const v of [
      "http://127.0.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://localhost:4322/api/users",
      "https://user:pass@example.com/",
      "https://[::1]/",
    ]) {
      assert.equal(alamatSah(v), "", v);
    }
  });

  it("mengembalikan string kosong untuk nilai kosong atau rusak", () => {
    assert.equal(alamatSah(""), "");
    assert.equal(alamatSah(null), "");
    assert.equal(alamatSah("bukan alamat"), "");
  });
});

describe("kunciUsulan & kunciTerpakai", () => {
  it("memakai alamat resmi sebagai identitas, bukan nama", () => {
    const a = kunciUsulan("komunitas", "id", { name: "Nama Satu", url: "https://example.com/x" });
    const b = kunciUsulan("komunitas", "id", { name: "Nama Lain", url: "https://example.com/x/" });
    assert.equal(a, b);
  });

  it("memisahkan wilayah yang berbeda", () => {
    const id = kunciUsulan("spklu", "id", { name: "Stasiun", url: "https://example.com" });
    const us = kunciUsulan("spklu", "us", { name: "Stasiun", url: "https://example.com" });
    assert.notEqual(id, us);
  });

  it("memisahkan koleksi yang berbeda", () => {
    const a = kunciUsulan("spklu", "id", { name: "Tempat", url: "https://example.com" });
    const b = kunciUsulan("bengkel", "id", { name: "Tempat", url: "https://example.com" });
    assert.notEqual(a, b);
  });

  it("mengumpulkan kunci dari isi situs yang sudah ada", () => {
    const terpakai = kunciTerpakai({
      komunitas: [{ name: "K", url: "https://example.com/k", wilayah: "id" }],
      spklu: [{ name: "S", website: "https://example.com/s", wilayah: "us" }],
      bengkel: [{ name: "B", website: "", wilayah: "cn" }],
      cars: [{ brand: "BYD", name: "Seal", wilayah: "id" }],
      motors: [{ brand: "Niu", name: "NQi", wilayah: "us" }],
    });
    assert.ok(terpakai.has(kunciUsulan("komunitas", "id", { url: "https://example.com/k" })));
    assert.ok(terpakai.has(kunciUsulan("spklu", "us", { url: "https://example.com/s" })));
    assert.ok(terpakai.has(kunciUsulan("bengkel", "cn", { name: "B" })));
    assert.ok(terpakai.has(kunciUsulan("cars", "id", { brand: "BYD", name: "Seal" })));
    assert.ok(terpakai.has(kunciUsulan("motors", "us", { brand: "Niu", name: "NQi" })));
  });
});

describe("bersihkanEntri", () => {
  it("membuang usulan tanpa nama", () => {
    assert.equal(bersihkanEntri("komunitas", { url: "https://example.com" }), null);
    assert.equal(bersihkanEntri("komunitas", null), null);
  });

  it("membuang komunitas tanpa alamat resmi", () => {
    assert.equal(bersihkanEntri("komunitas", { name: "Komunitas" }), null);
    assert.equal(bersihkanEntri("komunitas", { name: "Komunitas", url: "http://10.0.0.1" }), null);
  });

  it("membuang komunitas tanpa sumber yang jelas atau keterangan yang berguna", () => {
    const dasar = { name: "Komunitas EV", url: "https://example.com/komunitas", source: "Forum Resmi" };
    assert.equal(
      bersihkanEntri("komunitas", { ...dasar, note: "Komunitas EV Indonesia." }),
      null
    );
    assert.equal(
      bersihkanEntri("komunitas", { ...dasar, source: "", note: "Komunitas pengguna EV di Indonesia yang aktif berbagi tips perawatan baterai." }),
      null
    );
    const sah = bersihkanEntri("komunitas", {
      ...dasar,
      note: "Forum pengguna mobil listrik yang aktif berbagi tips perawatan baterai dan pengalaman pengisian harian.",
    });
    assert.equal(sah.source, "Forum Resmi");
    assert.ok(sah.note.length >= 30);
  });

  it("membakukan jenis dan arus ke daftar kita sendiri", () => {
    const spklu = bersihkanEntri("spklu", {
      name: "Stasiun",
      jenis: "motor listrik",
      arus: "dc",
      website: "https://example.com",
    });
    assert.equal(spklu.jenis, "Motor");
    // "dc" bukan pilihan sah — nilainya dibuang, bukan ditebak jadi "DC".
    assert.equal(spklu.arus, "");

    const bengkel = bersihkanEntri("bengkel", { name: "Bengkel", type: "Motor", website: "" });
    assert.equal(bengkel.type, "Motor");
    assert.equal(bengkel.website, "");
  });

  it("memotong teks yang terlalu panjang", () => {
    const e = bersihkanEntri("bengkel", { name: "B".repeat(400), note: "N".repeat(900) });
    assert.equal(e.name.length, 120);
    assert.equal(e.note.length, 240);
  });

  it("produk wajib punya merek, tipe bodi yang benar, dan sumber yang sah", () => {
    assert.equal(bersihkanEntri("cars", { name: "Seal", bodyType: "Sedan" }), null);
    // Tipe bodi motor tidak sah untuk mobil, dan sebaliknya.
    assert.equal(
      bersihkanEntri("cars", { brand: "BYD", name: "Seal", bodyType: "Skuter", sumberUrl: "https://www.byd.com/" }),
      null
    );
    assert.equal(
      bersihkanEntri("motors", { brand: "Niu", name: "NQi", bodyType: "SUV", sumberUrl: "https://www.niu.com/" }),
      null
    );
    // Tanpa sumber yang sah, usulan dibuang — bukan disimpan tanpa jejak.
    assert.equal(bersihkanEntri("cars", { brand: "BYD", name: "Seal", bodyType: "Sedan" }), null);

    const mobil = bersihkanEntri("cars", {
      brand: "BYD",
      name: "Seal",
      bodyType: "Sedan",
      sumberUrl: "https://www.byd.com/",
    });
    assert.equal(mobil.brand, "BYD");
    assert.equal(mobil.bodyType, "Sedan");
    const motor = bersihkanEntri("motors", {
      brand: "Niu",
      name: "NQi",
      bodyType: "Skuter",
      sumberUrl: "https://www.niu.com/",
    });
    assert.equal(motor.bodyType, "Skuter");
  });

  it("produk membuang angka mustahil dan menyaring alamat sumber", () => {
    const e = bersihkanEntri("cars", {
      brand: "BYD",
      name: "Seal",
      bodyType: "Sedan",
      rangeKm: 99999,
      batteryKwh: "82.5",
      powerHp: "530",
      year: "2026",
      price: 750_000_000,
      sumberUrl: "https://www.byd.com/seal",
    });
    assert.equal(e.rangeKm, null);
    assert.equal(e.batteryKwh, 82.5);
    assert.equal(e.powerHp, 530);
    assert.equal(e.year, 2026);
    assert.equal(e.price, 750_000_000);
    assert.equal(e.sumberUrl, "https://www.byd.com/seal");
  });
});

describe("saringUsulan", () => {
  it("membuang yang tidak layak dan yang sudah ada", () => {
    const terpakai = new Set([
      kunciUsulan("komunitas", "id", { url: "https://example.com/lama" }),
    ]);
    const sumber = "Forum Resmi";
    const catatan = "Komunitas pengguna EV yang aktif berbagi pengalaman perawatan baterai dan tips pengisian.";
    const hasil = saringUsulan(
      "komunitas",
      "id",
      [
        { name: "Lama", url: "https://example.com/lama", source: sumber, note: catatan },
        { name: "Baru", url: "https://example.com/baru", source: sumber, note: catatan },
        { name: "Baru Lagi", url: "https://example.com/baru", source: sumber, note: catatan },
        { name: "", url: "https://example.com/tanpa-nama", source: sumber, note: catatan },
        { name: "Tanpa Alamat", source: sumber, note: catatan },
        { name: "Tanpa Sumber", url: "https://example.com/tanpa-sumber", note: catatan },
        { name: "Catatan Pendek", url: "https://example.com/pendek", source: sumber, note: "Kosong." },
      ],
      terpakai
    );
    assert.equal(hasil.length, 1);
    assert.equal(hasil[0].data.name, "Baru");
  });

  it("menambahkan kunci baru ke himpunan supaya putaran berikutnya tidak mengulang", () => {
    const terpakai = new Set();
    const dasar = {
      source: "Forum Resmi",
      note: "Komunitas pengguna EV yang aktif berbagi pengalaman perawatan baterai dan tips pengisian.",
    };
    saringUsulan("komunitas", "us", [{ name: "A", url: "https://example.com/a", ...dasar }], terpakai);
    const kedua = saringUsulan("komunitas", "us", [{ name: "A lagi", url: "https://example.com/a", ...dasar }], terpakai);
    assert.equal(kedua.length, 0);
  });

  it("aman menerima jawaban AI yang bukan larik", () => {
    assert.deepEqual(saringUsulan("komunitas", "id", null, new Set()), []);
    assert.deepEqual(saringUsulan("komunitas", "id", {}, new Set()), []);
  });
});

describe("usulanKeEntri", () => {
  const sekarang = "2026-11-30T00:00:00.000Z";

  it("menjadikan komunitas entri terbit yang lengkap", () => {
    const e = usulanKeEntri(
      { col: "komunitas", wilayah: "us", data: { name: "EV Club", url: "https://example.com", note: "n" } },
      "ev-club",
      sekarang
    );
    assert.equal(e.id, "ev-club");
    assert.equal(e.status, "published");
    assert.equal(e.wilayah, "us");
    assert.equal(e.publishAt, sekarang);
    assert.equal(e.featured, false);
  });

  it("mengisi field kosong direktori supaya bentuknya sama dengan entri lama", () => {
    const spklu = usulanKeEntri({ col: "spklu", wilayah: "cn", data: { name: "站" } }, "zhan", sekarang);
    assert.equal(spklu.image, "");
    assert.equal(spklu.mapUrl, "");
    assert.equal(spklu.count, null);

    const bengkel = usulanKeEntri({ col: "bengkel", wilayah: "id", data: { name: "B" } }, "b", sekarang);
    assert.equal(bengkel.video, "");
    assert.equal(bengkel.image, "");
  });

  it("menjadikan produk entri kendaraan lengkap tanpa kalimat pemasaran", () => {
    const e = usulanKeEntri(
      {
        col: "motors",
        wilayah: "cn",
        data: {
          brand: "Niu",
          name: "NQi",
          bodyType: "Skuter",
          year: 2026,
          rangeKm: 90,
          batteryKwh: 2.4,
          powerHp: 3,
          price: 12000,
          priceText: "¥12,000",
          sumberUrl: "https://www.niu.com/",
        },
      },
      "cn-niu-nqi",
      sekarang
    );
    assert.equal(e.kind, "motor");
    assert.equal(e.wilayah, "cn");
    assert.equal(e.status, "published");
    assert.equal(e.bodyType, "Skuter");
    assert.equal(e.rangeKm, 90);
    assert.equal(e.image, "");
    assert.equal(e.description, "");
    assert.deepEqual(e.highlights, []);
  });

  it("menolak wilayah dan koleksi yang tidak dikenal", () => {
    const e = usulanKeEntri({ col: "komunitas", wilayah: "mars", data: { name: "X" } }, "x", sekarang);
    assert.equal(e.wilayah, "id");
    assert.equal(usulanKeEntri({ col: "berita", wilayah: "id", data: {} }, "y", sekarang), null);
  });
});

describe("idUnik", () => {
  it("memakai slug nama dan menambah akhiran bila sudah dipakai", () => {
    const terpakai = new Set<string>();
    assert.equal(idUnik("EV Community Jakarta", terpakai), "ev-community-jakarta");
    assert.equal(idUnik("EV Community Jakarta", terpakai), "ev-community-jakarta-2");
    assert.equal(idUnik("EV Community Jakarta", terpakai), "ev-community-jakarta-3");
  });

  it("tidak pernah mengembalikan id kosong", () => {
    const terpakai = new Set<string>();
    assert.equal(idUnik("!!!", terpakai), "entri");
    assert.equal(idUnik("", terpakai), "entri-2");
  });
});

describe("ringkasArtikelOtomatis", () => {
  const edisiSukses = (judul: string) => ({
    ok: true,
    tanggal: "2026-12-25",
    strategi: "panduan",
    judul,
    id: `auto-${judul}`,
    drafTunggu: 0,
    dipangkas: 0,
    biayaRupiah: 100,
    errorKey: "",
  });

  it("menghitung ketiga edisi yang berhasil ditulis", () => {
    const hasil = ringkasArtikelOtomatis({
      ...edisiSukses("ID"),
      hasilUs: edisiSukses("US"),
      hasilCn: edisiSukses("CN"),
    });
    assert.equal(hasil.ditulis, 3);
    assert.equal(hasil.gagal, 0);
    assert.deepEqual(hasil.rincian.map((r) => r.tahap), ["artikel.id", "artikel.us", "artikel.cn"]);
    assert.ok(hasil.rincian.every((r) => r.ok && !r.errorKey));
  });

  it("satu edisi gagal tidak menghapus hitungan edisi lain", () => {
    const hasil = ringkasArtikelOtomatis({
      ...edisiSukses("ID"),
      hasilUs: { ...edisiSukses(""), ok: false, judul: "", errorKey: "err.ai.tidakTerhubung" },
      hasilCn: edisiSukses("CN"),
    });
    assert.equal(hasil.ditulis, 2);
    assert.equal(hasil.gagal, 1);
    const us = hasil.rincian.find((r) => r.tahap === "artikel.us");
    assert.equal(us?.ok, false);
    assert.equal(us?.errorKey, "err.ai.tidakTerhubung");
  });

  it("putaran yang dilewati bukan kegagalan", () => {
    const hasil = ringkasArtikelOtomatis({ dilewati: true, alasan: "sudahHariIni" });
    assert.equal(hasil.ditulis, 0);
    assert.equal(hasil.gagal, 0);
    assert.equal(hasil.rincian.length, 1);
    assert.equal(hasil.rincian[0].ok, true);
    assert.equal(hasil.rincian[0].detail, "sudahHariIni");
  });

  it("antrean penuh dan topik habis memakai kunci terjemahan panel", () => {
    const hasil = ringkasArtikelOtomatis({
      ...edisiSukses(""),
      ok: true,
      judul: "",
      errorKey: "penuh",
      hasilUs: { ...edisiSukses(""), ok: false, judul: "", errorKey: "topikHabis" },
      hasilCn: edisiSukses("CN"),
    });
    assert.equal(hasil.ditulis, 1);
    assert.equal(hasil.gagal, 0);
    assert.equal(hasil.rincian[0].ok, true);
    assert.equal(hasil.rincian[0].errorKey, "drafauto.alasan.penuh");
    assert.equal(hasil.rincian[1].ok, false);
    assert.equal(hasil.rincian[1].errorKey, "drafauto.alasan.topikHabis");
  });

  it("pesan galat mentah ditampilkan sebagai detail, bukan kunci terjemahan", () => {
    const hasil = ringkasArtikelOtomatis({
      ...edisiSukses(""),
      ok: false,
      judul: "",
      errorKey: "fetch failed",
      hasilUs: undefined,
      hasilCn: undefined,
    });
    assert.equal(hasil.ditulis, 0);
    assert.equal(hasil.gagal, 1);
    assert.equal(hasil.rincian.length, 1);
    assert.equal(hasil.rincian[0].detail, "fetch failed");
    assert.equal(hasil.rincian[0].errorKey, "");
  });
});
