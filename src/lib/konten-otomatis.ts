import path from "node:path";
import {
  mesinAktif,
  kunciMesin,
  jalankanRiset,
  rapikanJadiJson,
  biayaDariUsage,
  BISA_DIRAPIKAN,
} from "./ai-mesin";
import { siapRiset, modelBawaan, tanggalWib } from "./ai-jobs";
import { readContent, writeContent } from "./store";
import { readJson, writeJsonAtomic } from "./jsonfile";
import { mulaiJalan, selesaiJalan, sedangJalan } from "./kunci-jalan.js";
import { perbaruiBerita } from "./berita-harian";
import { jalankanArtikel } from "./artikel-harian";
import {
  normalkanKonten,
  kunciUsulan,
  kunciTerpakai,
  saringUsulan,
  usulanKeEntri,
  idUnik,
} from "./konten-otomatis-aturan.js";

/**
 * Mesin konten otomatis harian: berita, komunitas, dan direktori.
 *
 * Berita sudah punya penarik RSS sendiri (`berita-harian.ts`) dan artikel
 * punya penulis AI sendiri (`artikel-harian.ts`). Berkas ini adalah SATU
 * pintu yang menjalankan keduanya lalu menambahkan dua hal yang belum punya
 * mesin: komunitas baru dan direktori baru (SPKLU / charging station /
 * bengkel).
 *
 * Aturan yang membuatnya aman berjalan sendiri:
 *
 *   1. **Sekali sehari.** Tanggal (WIB) terakhir disimpan di
 *      `data/konten-otomatis.json`. Muat ulang server tidak memicu putaran
 *      kedua.
 *   2. **Usulan AI tidak langsung terbit.** Komunitas dan direktori masuk
 *      antrean `usulan` dan baru menjadi isi situs setelah disetujui di
 *      Admin → AI. Berita dan artikel tetap memakai jalur lamanya.
 *   3. **Alamat diperiksa, bukan dipercaya.** `alamatSah()` di
 *      `konten-otomatis-aturan.js` menolak selain http/https, alamat IP, dan
 *      localhost. Usulan yang tidak punya alamat resmi dibuang.
 *   4. **Tidak pernah menggagalkan permintaan.** `jadwalkanKontenOtomatis()`
 *      dipanggil middleware tanpa `await`.
 */

const BERKAS = () => path.resolve(process.cwd(), "data/konten-otomatis.json");
const BATAS_MS_USULAN = 3 * 60 * 1000;
const BATAS_MS_PUTARAN = 25 * 60 * 1000;
const MAKS_ANTREAN = 60;

export const WILAYAH = ["id", "us", "cn"] as const;

export interface UsulanKonten {
  id: string;
  col: "komunitas" | "spklu" | "bengkel";
  wilayah: string;
  dibuatPada: string;
  data: Record<string, any>;
}

export interface RincianKonten {
  tahap: string;
  ok: boolean;
  detail: string;
  errorKey: string;
}

export interface StatusKonten {
  pengaturan: ReturnType<typeof normalkanKonten>;
  jalan: boolean;
  terakhir: {
    tanggal: string;
    mulaiPada: number;
    selesaiPada: number;
    berita: number;
    artikel: number;
    usulan: number;
    gagal: number;
    biayaRupiah: number;
    rincian: RincianKonten[];
  };
  usulan: UsulanKonten[];
}

function terakhirKosong(): StatusKonten["terakhir"] {
  return {
    tanggal: "",
    mulaiPada: 0,
    selesaiPada: 0,
    berita: 0,
    artikel: 0,
    usulan: 0,
    gagal: 0,
    biayaRupiah: 0,
    rincian: [],
  };
}

/** Membaca pengaturan, status, dan antrean usulan dengan nilai aman. */
export function bacaKontenOtomatis(): StatusKonten {
  const res = readJson<any>(BERKAS());
  const data = res.status === "ok" ? res.data : {};
  const terakhir = data?.terakhir && typeof data.terakhir === "object" ? data.terakhir : {};
  const usulan = Array.isArray(data?.usulan)
    ? data.usulan
        .filter((u: any) => u && typeof u === "object" && u.id && u.col && u.data)
        .map((u: any) => ({
          id: String(u.id),
          col: ["komunitas", "spklu", "bengkel"].includes(u.col) ? u.col : "komunitas",
          wilayah: ["id", "us", "cn"].includes(u.wilayah) ? u.wilayah : "id",
          dibuatPada: String(u.dibuatPada || ""),
          data: u.data,
        }))
    : [];

  return {
    pengaturan: normalkanKonten(data?.pengaturan),
    jalan: !!data?.jalan && sedangJalan("konten-otomatis", BATAS_MS_PUTARAN),
    terakhir: {
      tanggal: String(terakhir.tanggal || ""),
      mulaiPada: Number(terakhir.mulaiPada) || 0,
      selesaiPada: Number(terakhir.selesaiPada) || 0,
      berita: Number(terakhir.berita) || 0,
      artikel: Number(terakhir.artikel) || 0,
      usulan: Number(terakhir.usulan) || 0,
      gagal: Number(terakhir.gagal) || 0,
      biayaRupiah: Number(terakhir.biayaRupiah) || 0,
      rincian: Array.isArray(terakhir.rincian) ? terakhir.rincian : [],
    },
    usulan,
  };
}

function tulisKonten(status: StatusKonten): void {
  try {
    status.usulan = status.usulan.slice(0, MAKS_ANTREAN);
    writeJsonAtomic(BERKAS(), status);
  } catch {
    /* Status bersifat best-effort; kegagalan menulisnya tidak fatal. */
  }
}

/** Menyimpan perubahan pengaturan (dipanggil endpoint panel). */
export function simpanPengaturanKonten(parsial: any): StatusKonten {
  const status = bacaKontenOtomatis();
  status.pengaturan = normalkanKonten({ ...status.pengaturan, ...(parsial || {}) });
  tulisKonten(status);
  return status;
}

/** Skema jawaban AI. Semua field opsional kecuali nama; penyaring yang menentukan. */
const SKEMA_ITEM = {
  type: "object",
  properties: {
    name: { type: "string" },
    source: { type: "string" },
    operator: { type: "string" },
    brand: { type: "string" },
    jenis: { type: "string", enum: ["spklu", "bengkel"] },
    area: { type: "string" },
    address: { type: "string" },
    power: { type: "string" },
    connector: { type: "string" },
    arus: { type: "string", enum: ["AC", "DC", "AC & DC"] },
    phone: { type: "string" },
    hours: { type: "string" },
    services: { type: "string" },
    website: { type: "string" },
    url: { type: "string" },
    note: { type: "string" },
  },
  required: ["name"],
  additionalProperties: false,
};

const SKEMA = {
  type: "object",
  properties: {
    items: { type: "array", maxItems: 2, items: SKEMA_ITEM },
  },
  required: ["items"],
  additionalProperties: false,
};

/** Instruksi per jenis usulan dan per wilayah. */
function instruksi(col: "komunitas" | "direktori", wilayah: string, hari: string): string {
  const bahasa =
    wilayah === "us"
      ? "Write every text field in English (United States)."
      : wilayah === "cn"
        ? "所有文字字段请使用简体中文。"
        : "Tulis semua isi teks dalam Bahasa Indonesia.";

  const pasar =
    wilayah === "us"
      ? "the United States (charging stations, certified EV repair shops, owner communities)"
      : wilayah === "cn"
        ? "China (充电站/充电桩, 新能源汽车维修中心, 车主社区)"
        : "Indonesia (SPKLU, bengkel resmi kendaraan listrik, komunitas pengguna EV)";

  if (col === "komunitas") {
    return [
      "Kamu mencari komunitas pengguna kendaraan listrik yang NYATA dan aktif.",
      `Pasar: ${pasar}. Tanggal hari ini: ${hari}.`,
      "Keluarkan maksimal 2 komunitas yang punya kanal resmi yang bisa dibuka (situs pabrikan, forum resmi, atau halaman komunitas resmi).",
      "Jangan mengarang nama, alamat, atau komunitas yang tidak kamu yakini ada. Ragu-ragu berarti jangan keluarkan.",
      "Jangan mengulang komunitas yang sudah ada di daftar yang diberikan.",
      bahasa,
      "Jawab hanya dengan JSON sesuai skema.",
    ].join("\n");
  }

  return [
    "Kamu mencari lokasi pengisian daya publik atau bengkel kendaraan listrik yang NYATA.",
    `Pasar: ${pasar}. Tanggal hari ini: ${hari}.`,
    "Keluarkan maksimal 2 entri: satu stasiun pengisian (jenis 'spklu') dan/atau satu bengkel (jenis 'bengkel').",
    "Sertakan alamat resmi (situs operator/pabrikan) dan alamat jalan bila kamu yakin. Jangan mengarang.",
    "Untuk stasiun pengisian isi operator, power, connector, dan arus bila diketahui. Untuk bengkel isi brand, services, dan phone bila diketahui.",
    "Jangan mengulang lokasi yang sudah ada di daftar yang diberikan.",
    bahasa,
    "Jawab hanya dengan JSON sesuai skema.",
  ].join("\n");
}

/** Bahan yang diberikan ke model: yang sudah ada, supaya tidak diulang. */
function bahan(content: any, col: "komunitas" | "direktori", wilayah: string): string {
  const baris: string[] = [];
  if (col === "komunitas") {
    for (const it of content?.komunitas || []) {
      if ((it.wilayah || "id") !== wilayah) continue;
      baris.push(`- ${it.name} | ${it.url || ""}`);
    }
  } else {
    for (const key of ["spklu", "bengkel"]) {
      for (const it of content?.[key] || []) {
        if ((it.wilayah || "id") !== wilayah) continue;
        baris.push(`- [${key}] ${it.name} | ${it.website || it.url || ""}`);
      }
    }
  }
  return baris.length
    ? `SUDAH ADA (jangan diulang):\n${baris.join("\n")}\n\nJawab hanya dengan JSON sesuai skema.`
    : "Belum ada data untuk pasar ini.\n\nJawab hanya dengan JSON sesuai skema.";
}

async function panggilAi(
  apiKey: string,
  col: "komunitas" | "direktori",
  wilayah: string,
  content: any,
  hari: string
): Promise<{ items: any[]; biayaRupiah: number; errorKey: string }> {
  const model = modelBawaan();
  const ac = new AbortController();
  const batas = setTimeout(() => ac.abort(), BATAS_MS_USULAN);
  let biaya = 0;

  try {
    const res = await jalankanRiset({
      apiKey,
      model,
      effort: "low",
      maxOutputTokens: 4000,
      instructions: instruksi(col, wilayah, hari),
      input: bahan(content, col, wilayah),
      schema: SKEMA,
      signal: ac.signal,
    });
    if (res.usage) biaya += biayaDariUsage(res.usage, model, new Date()).rupiah;

    if (res.ok) return { items: res.hasil?.items || [], biayaRupiah: biaya, errorKey: "" };

    if (res.mentah && res.errorKey && BISA_DIRAPIKAN.has(res.errorKey)) {
      const rapi = await rapikanJadiJson({ apiKey, schema: SKEMA, mentah: res.mentah, signal: ac.signal });
      if (rapi.usage) biaya += biayaDariUsage(rapi.usage, model, new Date()).rupiah;
      if (rapi.ok) return { items: rapi.hasil?.items || [], biayaRupiah: biaya, errorKey: "" };
      return { items: [], biayaRupiah: biaya, errorKey: rapi.errorKey || "err.ai.jawabanTidakTerbaca" };
    }

    return { items: [], biayaRupiah: biaya, errorKey: res.errorKey || "err.ai.jawabanTidakTerbaca" };
  } catch {
    return { items: [], biayaRupiah: biaya, errorKey: "err.ai.tidakTerhubung" };
  } finally {
    clearTimeout(batas);
  }
}

function idUsulan(col: string, wilayah: string): string {
  return `${col}-${wilayah}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Satu putaran penuh. `paksa` melewati saklar dan penjaga "sekali sehari"
 * (dipakai tombol "Jalankan sekarang").
 */
export async function jalankanKontenOtomatis({ paksa = false }: { paksa?: boolean } = {}): Promise<any> {
  const status = bacaKontenOtomatis();

  if (status.jalan) return { dilewati: true, alasan: "sedangJalan" };
  if (!paksa && !status.pengaturan.aktif) return { dilewati: true, alasan: "nonaktif" };

  const hari = tanggalWib();
  if (!paksa && status.terakhir.tanggal === hari) return { dilewati: true, alasan: "sudahHariIni" };

  const butuhAi =
    status.pengaturan.artikel || status.pengaturan.komunitas || status.pengaturan.direktori;
  if (butuhAi && !siapRiset()) return { dilewati: true, alasan: "tanpaKunci" };

  status.jalan = true;
  mulaiJalan("konten-otomatis");
  status.terakhir = { ...terakhirKosong(), tanggal: hari, mulaiPada: Date.now() };
  tulisKonten(status);

  const apiKey = kunciMesin(mesinAktif());
  const rincian: RincianKonten[] = [];

  try {
    /* 1. Berita — penarik RSS yang sudah ada. */
    if (status.pengaturan.berita) {
      try {
        const hasil: any = await perbaruiBerita({ paksa });
        const n = Number(hasil?.ditambah || hasil?.baru || 0) || 0;
        status.terakhir.berita = n;
        rincian.push({ tahap: "berita", ok: true, detail: String(hasil?.alasan || ""), errorKey: "" });
      } catch (e: any) {
        status.terakhir.gagal++;
        rincian.push({ tahap: "berita", ok: false, detail: String(e?.message || e), errorKey: "" });
      }
    }

    /* 2. Artikel — penulis AI yang sudah ada. */
    if (status.pengaturan.artikel) {
      try {
        const hasil: any = await jalankanArtikel({ paksa });
        status.terakhir.artikel = hasil?.ok ? 1 : 0;
        rincian.push({
          tahap: "artikel",
          ok: !!hasil?.ok,
          detail: String(hasil?.judul || hasil?.alasan || hasil?.errorKey || ""),
          errorKey: String(hasil?.errorKey || ""),
        });
      } catch (e: any) {
        status.terakhir.gagal++;
        rincian.push({ tahap: "artikel", ok: false, detail: String(e?.message || e), errorKey: "" });
      }
    }

    /* 3. Komunitas & direktori — usulan yang menunggu persetujuan. */
    if (status.pengaturan.komunitas || status.pengaturan.direktori) {
      const content = readContent();
      const terpakai = kunciTerpakai(content);
      for (const u of status.usulan) terpakai.add(kunciUsulan(u.col, u.wilayah, u.data));

      for (const wilayah of WILAYAH) {
        if (status.pengaturan.komunitas) {
          const hasil = await panggilAi(apiKey, "komunitas", wilayah, content, hari);
          status.terakhir.biayaRupiah += hasil.biayaRupiah;
          const bersih = saringUsulan("komunitas", wilayah, hasil.items, terpakai);
          for (const u of bersih) {
            status.usulan.push({ id: idUsulan("komunitas", wilayah), ...u, dibuatPada: new Date().toISOString() });
          }
          if (hasil.errorKey) {
            status.terakhir.gagal++;
            rincian.push({ tahap: `komunitas.${wilayah}`, ok: false, detail: "", errorKey: hasil.errorKey });
          } else {
            rincian.push({ tahap: `komunitas.${wilayah}`, ok: true, detail: String(bersih.length), errorKey: "" });
          }
        }

        if (status.pengaturan.direktori) {
          const hasil = await panggilAi(apiKey, "direktori", wilayah, content, hari);
          status.terakhir.biayaRupiah += hasil.biayaRupiah;

          let diterima = 0;
          for (const raw of hasil.items) {
            const jenis = String(raw?.jenis || "").toLowerCase();
            const col = jenis === "bengkel" ? "bengkel" : jenis === "spklu" ? "spklu" : "";
            if (!col) continue;
            const bersih = saringUsulan(col, wilayah, [raw], terpakai);
            for (const u of bersih) {
              status.usulan.push({ id: idUsulan(col, wilayah), ...u, dibuatPada: new Date().toISOString() });
              diterima++;
            }
          }
          if (hasil.errorKey) {
            status.terakhir.gagal++;
            rincian.push({ tahap: `direktori.${wilayah}`, ok: false, detail: "", errorKey: hasil.errorKey });
          } else {
            rincian.push({ tahap: `direktori.${wilayah}`, ok: true, detail: String(diterima), errorKey: "" });
          }
        }
      }
    }

    status.terakhir.usulan = status.usulan.length;
    status.terakhir.rincian = rincian;
    return { ok: true, usulan: status.usulan.length, rincian };
  } finally {
    status.jalan = false;
    selesaiJalan("konten-otomatis");
    status.terakhir.selesaiPada = Date.now();
    tulisKonten(status);
  }
}

/** Menyetujui satu usulan: entri masuk ke `content.json` dan keluar dari antrean. */
export function setujuiUsulan(id: string): any {
  const status = bacaKontenOtomatis();
  const i = status.usulan.findIndex((u) => u.id === id);
  if (i < 0) return { ok: false, errorKey: "err.konten.usulanTidakAda" };

  const u = status.usulan[i];
  const content = readContent();
  const daftar = Array.isArray((content as any)[u.col]) ? (content as any)[u.col] : [];
  const ids = new Set(daftar.map((x: any) => String(x.id)));

  const entri = usulanKeEntri(u, idUnik(u.data?.name || u.col, ids), new Date().toISOString());
  if (!entri) return { ok: false, errorKey: "err.konten.usulanRusak" };

  (content as any)[u.col] = [...daftar, entri];
  writeContent(content);

  status.usulan.splice(i, 1);
  tulisKonten(status);
  return { ok: true, entri };
}

/** Menolak satu usulan: cukup dibuang dari antrean, isi situs tidak disentuh. */
export function tolakUsulan(id: string): any {
  const status = bacaKontenOtomatis();
  const sebelum = status.usulan.length;
  status.usulan = status.usulan.filter((u) => u.id !== id);
  if (status.usulan.length === sebelum) return { ok: false, errorKey: "err.konten.usulanTidakAda" };
  tulisKonten(status);
  return { ok: true };
}

/**
 * Dipanggil middleware tanpa `await`. Sekali sehari, setelah `mulaiJam` WIB.
 */
export function jadwalkanKontenOtomatis(): void {
  try {
    const status = bacaKontenOtomatis();
    if (!status.pengaturan.aktif) return;

    const hari = tanggalWib();
    if (status.terakhir.tanggal === hari) return;

    const jam = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Jakarta",
        hour: "2-digit",
        hour12: false,
      }).format(new Date())
    );
    if (jam < status.pengaturan.mulaiJam) return;

    void jalankanKontenOtomatis().catch(() => {});
  } catch {
    /* Penjadwalan bersifat best-effort. */
  }
}
