/**
 * Aturan murni "konten otomatis" — berita, komunitas, direktori, dan produk.
 *
 * Berkas ini sengaja JavaScript polos tanpa API Node, supaya aturannya bisa
 * diuji langsung (`tests/konten-otomatis.test.ts`) dan dipakai bersama oleh
 * mesin server (`konten-otomatis.ts`) dan panel admin.
 *
 * Yang diatur di sini hanyalah hal yang tidak boleh berbeda antara server dan
 * panel: nilai bawaan pengaturan, bentuk usulan yang aman, kunci anti-ulang,
 * dan perubahan usulan menjadi entri `content.json`.
 */

import { CAR_BODY_TYPES, MOTOR_BODY_TYPES } from "./vehicle-spec.js";

/** Nilai bawaan. Ditulis di sini, bukan disalin ke panel. */
export const KONTEN_DEFAULTS = {
  aktif: true,
  /** Putaran harian dimulai setelah jam ini (WIB). */
  mulaiJam: 6,
  berita: true,
  artikel: true,
  komunitas: true,
  direktori: true,
  /** Model mobil/motor baru yang belum ada di katalog. */
  produk: true,
};

export const JAM_MIN = 0;
export const JAM_MAKS = 23;

/** Keterangan komunitas minimal sepanjang ini supaya benar-benar menjelaskan. */
export const KOMUNITAS_NOTE_MIN = 30;

function bool(v, fallback) {
  if (v === undefined || v === null || v === "") return fallback;
  if (typeof v === "string") return v !== "false" && v !== "0";
  return !!v;
}

function num(v, min, max, fallback) {
  const s = String(v == null ? "" : v).trim();
  if (s === "") return fallback;
  const n = Number(s);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Membaca pengaturan apa adanya dan mengembalikan nilai yang sudah aman. */
export function normalkanKonten(raw) {
  const s = raw || {};
  return {
    aktif: bool(s.aktif, KONTEN_DEFAULTS.aktif),
    mulaiJam: num(s.mulaiJam, JAM_MIN, JAM_MAKS, KONTEN_DEFAULTS.mulaiJam),
    berita: bool(s.berita, KONTEN_DEFAULTS.berita),
    artikel: bool(s.artikel, KONTEN_DEFAULTS.artikel),
    komunitas: bool(s.komunitas, KONTEN_DEFAULTS.komunitas),
    direktori: bool(s.direktori, KONTEN_DEFAULTS.direktori),
    produk: bool(s.produk, KONTEN_DEFAULTS.produk),
  };
}

/**
 * Angka dalam batas wajar, atau `null` bila tidak berbentuk angka.
 *
 * Batasnya sama longgarnya dengan `RESEARCHABLE` di `vehicle-spec.js`: yang
 * dibuang adalah hal yang mustahil ("baterai 3.500 kWh"), bukan kendaraan
 * yang memang di luar kebiasaan.
 */
function angka(v, min, max) {
  const s = String(v == null ? "" : v).trim();
  if (s === "") return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

/** Alamat yang boleh disimpan: http/https, nama domain, bukan IP. */
export function alamatSah(v) {
  const s = String(v == null ? "" : v).trim();
  if (!s) return "";
  let u;
  try {
    u = new URL(s);
  } catch {
    return "";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "";
  if (u.username || u.password) return "";
  const host = u.hostname.toLowerCase();
  if (!host || host === "localhost" || !host.includes(".")) return "";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return "";
  if (host.includes(":")) return "";
  return u.toString();
}

/** Potong teks dan buang spasi berlebih. */
export function teks(v, maks = 240) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, maks);
}

/** Slug sederhana — cukup untuk id entri baru. */
export function slug(v) {
  return String(v == null ? "" : v)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 72);
}

/**
 * Kunci anti-ulang satu usulan.
 *
 * Alamat resmi adalah identitas terbaik; untuk produk (yang tidak punya
 * alamat resmi) merek + model dipakai, dan nama saja untuk sisanya. Wilayah
 * ikut masuk kunci karena komunitas/charging station yang sama boleh muncul
 * di edisi yang berbeda.
 */
export function kunciUsulan(col, wilayah, data) {
  const url = alamatSah(data?.url || data?.website).toLowerCase().replace(/\/+$/, "");
  const produk = col === "cars" || col === "motors";
  const dasar = produk ? [data?.brand, data?.name].filter(Boolean).join(" ") : data?.name || "";
  const nama = slug(dasar);
  return `${col}|${wilayah || "id"}|${url || nama}`;
}

/** Semua kunci yang sudah dipakai isi situs, per koleksi. */
export function kunciTerpakai(content) {
  const set = new Set();
  for (const col of ["komunitas", "spklu", "bengkel"]) {
    for (const it of (content && content[col]) || []) {
      set.add(kunciUsulan(col, it.wilayah || "id", { url: it.url || it.website, name: it.name }));
    }
  }
  /* Produk memakai merek + model, bukan alamat. Entri lama tanpa merek tetap
     terhitung lewat namanya saja. */
  for (const col of ["cars", "motors"]) {
    for (const it of (content && content[col]) || []) {
      set.add(kunciUsulan(col, it.wilayah || "id", { brand: it.brand, name: it.name }));
    }
  }
  return set;
}

/**
 * Menyaring usulan baru: bentuk aman, alamat sah, dan belum pernah ada.
 *
 * @param {string} col "komunitas" | "spklu" | "bengkel" | "cars" | "motors"
 * @param {string} wilayah "id" | "us" | "cn"
 * @param {any[]} items jawaban AI apa adanya
 * @param {Set<string>} terpakai hasil `kunciTerpakai()` + kunci antrean
 */
export function saringUsulan(col, wilayah, items, terpakai) {
  const out = [];
  for (const raw of Array.isArray(items) ? items : []) {
    if (!raw || typeof raw !== "object") continue;
    const data = bersihkanEntri(col, raw);
    if (!data) continue;
    const kunci = kunciUsulan(col, wilayah, data);
    if (terpakai.has(kunci)) continue;
    terpakai.add(kunci);
    out.push({ col, wilayah, data });
  }
  return out;
}

/** Bentuk aman satu entri menurut koleksinya; null kalau tidak layak. */
export function bersihkanEntri(col, raw) {
  const name = teks(raw?.name, 120);
  if (!name) return null;

  if (col === "komunitas") {
    const url = alamatSah(raw?.url);
    if (!url) return null;
    /* Komunitas hanya berguna kalau jelas siapa pengelolanya dan apa isinya.
       Tanpa sumber yang bisa ditelusuri atau keterangan yang menjelaskan
       manfaatnya, usulan dibuang — tautan mentah tanpa konteks bukan isi. */
    const source = teks(raw?.source, 80);
    if (!source) return null;
    const note = teks(raw?.note, 240);
    if (note.length < KOMUNITAS_NOTE_MIN) return null;
    return { name, source, url, note };
  }

  if (col === "spklu") {
    const website = alamatSah(raw?.website || raw?.url);
    return {
      name,
      operator: teks(raw?.operator, 80),
      jenis: /motor/i.test(teks(raw?.jenis, 20)) ? "Motor" : "Mobil",
      area: teks(raw?.area, 120),
      address: teks(raw?.address, 200),
      power: teks(raw?.power, 60),
      connector: teks(raw?.connector, 80),
      arus: ["AC", "DC", "AC & DC"].includes(teks(raw?.arus, 10)) ? teks(raw?.arus, 10) : "",
      website,
      note: teks(raw?.note, 240),
    };
  }

  if (col === "bengkel") {
    const website = alamatSah(raw?.website || raw?.url);
    return {
      name,
      type: /motor/i.test(teks(raw?.type, 20)) ? "Motor" : "Mobil",
      brand: teks(raw?.brand, 80),
      area: teks(raw?.area, 120),
      address: teks(raw?.address, 200),
      phone: teks(raw?.phone, 40),
      hours: teks(raw?.hours, 80),
      services: teks(raw?.services, 240),
      website,
      note: teks(raw?.note, 240),
    };
  }

  /* Produk baru: fakta saja. Deskripsi, tagline, dan sorotan tetap milik
     manusia — sama seperti riset kendaraan di `vehicle-spec.js`. Tipe bodi
     wajib salah satu dari daftar dropdown, bukan tebakan bebas. */
  if (col === "cars" || col === "motors") {
    const brand = teks(raw?.brand, 60);
    if (!brand) return null;
    const daftar = col === "motors" ? MOTOR_BODY_TYPES : CAR_BODY_TYPES;
    const bodyType = teks(raw?.bodyType, 40);
    if (!daftar.includes(bodyType)) return null;
    /* Tanpa alamat sumber yang sah, usulan tidak bisa diperiksa manusia —
       dan produk tanpa sumber adalah tebakan. */
    const sumberUrl = alamatSah(raw?.sumberUrl || raw?.url);
    if (!sumberUrl) return null;
    return {
      brand,
      name,
      bodyType,
      year: angka(raw?.year, 2000, 2100),
      rangeKm: angka(raw?.rangeKm, 1, 2000),
      batteryKwh: angka(raw?.batteryKwh, 0.1, 500),
      powerHp: angka(raw?.powerHp, 1, 3000),
      price: angka(raw?.price, 0, 10_000_000_000),
      priceText: teks(raw?.priceText, 40),
      sumberUrl,
    };
  }

  return null;
}

/**
 * Mengubah usulan yang disetujui menjadi entri `content.json`.
 * `id` dipastikan unik oleh pemanggil (lihat `idUnik`).
 */
export function usulanKeEntri(u, id, sekarang) {
  const data = u?.data || {};
  const dasar = {
    id,
    ...data,
    featured: false,
    status: "published",
    wilayah: u?.wilayah === "us" || u?.wilayah === "cn" ? u.wilayah : "id",
    publishAt: sekarang,
    updatedAt: sekarang,
    updatedBy: "AI (disetujui)",
  };

  if (u?.col === "komunitas") return dasar;

  if (u?.col === "spklu") {
    return {
      ...dasar,
      baruSampai: "",
      count: null,
      hours: "",
      price: "",
      mapUrl: "",
      image: "",
    };
  }

  if (u?.col === "bengkel") {
    return { ...dasar, mapUrl: "", image: "", video: "" };
  }

  /* Produk baru: entri kendaraan lengkap dengan bentuk yang sama seperti isi
     katalog, tetapi tanpa gambar dan tanpa kalimat pemasaran — foto diunggah
     dan deskripsi ditulis manusia lewat panel kendaraan. */
  if (u?.col === "cars" || u?.col === "motors") {
    const kind = u.col === "motors" ? "motor" : "mobil";
    return {
      id,
      kind,
      brand: teks(data.brand, 60),
      name: teks(data.name, 120),
      bodyType: teks(data.bodyType, 40) || (kind === "motor" ? "Skuter" : "Hatchback"),
      tagline: "",
      description: "",
      highlights: [],
      rangeKm: data.rangeKm ?? null,
      rangeStandard: "",
      batteryKwh: data.batteryKwh ?? null,
      powerHp: data.powerHp ?? null,
      torqueNm: null,
      topSpeedKph: null,
      accelSec: null,
      seats: kind === "motor" ? 2 : 5,
      year: data.year ?? null,
      driveType: "",
      chargeDcKw: null,
      chargeAcKw: null,
      chargeTime: "",
      warranty: "",
      variants: 0,
      variantNames: [],
      price: data.price ?? null,
      priceText: teks(data.priceText, 40),
      penjualan2026: null,
      penjualanBulan: "",
      stale: false,
      perluCek: false,
      featured: false,
      autoFeatured: false,
      status: "published",
      wilayah: u?.wilayah === "us" || u?.wilayah === "cn" ? u.wilayah : "id",
      publishAt: "",
      tags: [teks(data.brand, 60)].filter(Boolean),
      specs: [],
      colors: [],
      image: "",
      gallery: [],
      video: "",
      sumberUrl: alamatSah(data.sumberUrl),
      updatedAt: sekarang,
      updatedBy: "AI (disetujui)",
    };
  }

  return null;
}

/** Id unik dari nama, dengan akhiran angka bila sudah dipakai. */
export function idUnik(nama, terpakai) {
  const dasar = slug(nama) || "entri";
  let id = dasar;
  let n = 2;
  while (terpakai.has(id)) id = `${dasar}-${n++}`;
  terpakai.add(id);
  return id;
}
