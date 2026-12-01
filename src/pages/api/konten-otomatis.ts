import type { APIRoute } from "astro";
import { currentUser } from "../../lib/auth";
import { can } from "../../lib/users";
import { logActivity } from "../../lib/activity";
import { json, apiError, unauthorized, forbidden } from "../../lib/api";
import {
  bacaKontenOtomatis,
  jalankanKontenOtomatis,
  simpanPengaturanKonten,
  setujuiUsulan,
  tolakUsulan,
} from "../../lib/konten-otomatis";
import { siapRiset, modelBawaan } from "../../lib/ai-jobs";

/**
 * Pengaturan, kendali, dan antrean persetujuan konten otomatis.
 *
 * Satu pintu untuk empat hal yang saling terkait: saklar putaran harian
 * (berita, artikel, komunitas, direktori), tombol "Jalankan sekarang", dan
 * dua keputusan atas usulan yang menunggu — setujui atau tolak.
 *
 * Usulan TIDAK pernah masuk `content.json` sebelum disetujui di sini. Itu
 * seluruh alasan endpoint ini ada: AI boleh mencari, manusia yang menerbitkan.
 *
 * Seluruhnya tertutup untuk Editor lewat `can(me, "ai")` — putaran ini memakai
 * kuota dan uang AI, jadi keputusannya milik pemilik/admin.
 */

function muatan() {
  const status = bacaKontenOtomatis();
  return {
    ok: true,
    siap: siapRiset(),
    modelBawaan: modelBawaan(),
    pengaturan: status.pengaturan,
    jalan: status.jalan,
    terakhir: status.terakhir,
    usulan: status.usulan,
  };
}

export const GET: APIRoute = ({ cookies }) => {
  const me = currentUser(cookies);
  if (!me) return unauthorized();
  if (!can(me, "ai")) return forbidden();
  return json(muatan());
};

export const POST: APIRoute = async ({ request, cookies }) => {
  const me = currentUser(cookies);
  if (!me) return unauthorized();
  if (!can(me, "ai")) return forbidden();

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    /* Tanpa badan: tombol "Jalankan sekarang" tidak mengirim apa pun. */
  }

  const aksi = String(body?.aksi || "").trim();
  const id = String(body?.id || "").trim();

  /* Keputusan atas satu usulan. Keduanya menulis isi situs (atau membuang
     usulannya), jadi dicatat di log aktivitas dengan nama entrinya. */
  if (aksi === "setujui" || aksi === "tolak") {
    if (!id) return apiError("err.konten.usulanTidakAda", 400);

    const hasil = aksi === "setujui" ? setujuiUsulan(id) : tolakUsulan(id);
    if (!hasil || !hasil.ok) return apiError(hasil?.errorKey || "err.konten.usulanTidakAda", 404);

    logActivity(me, aksi === "setujui" ? "ai.kontenSetujui" : "ai.kontenTolak", {
      judul: String(
        [hasil?.entri?.brand, hasil?.entri?.name].filter(Boolean).join(" ") || id
      ),
    });
    return json({ ...muatan(), entri: hasil.entri || null });
  }

  const status = bacaKontenOtomatis();
  if (status.jalan) return apiError("err.konten.sedangJalan", 409);

  logActivity(me, "ai.kontenJalan");
  // Tidak di-await: putaran berjalan di latar belakang, panel memantau lewat GET.
  void jalankanKontenOtomatis({ paksa: true }).catch(() => {});
  return json({ ok: true, mulai: true });
};

export const PUT: APIRoute = async ({ request, cookies }) => {
  const me = currentUser(cookies);
  if (!me) return unauthorized();
  if (!can(me, "ai")) return forbidden();

  let body: any;
  try {
    body = await request.json();
  } catch {
    return apiError("err.badJson", 400);
  }

  simpanPengaturanKonten(body);
  logActivity(me, "ai.kontenConfig");
  return json(muatan());
};
