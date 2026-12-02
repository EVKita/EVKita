import { getEnv } from "./env";

export interface Release {
  tag_name: string;
  name: string;
  published_at: string;
  body: string;
  html_url: string;
  assets: { name: string; size?: number; browser_download_url: string }[];
}

const TTL = 60 * 1000;
const BATAS_MS = 8000;

/**
 * Cache di level modul, bukan di dalam frontmatter halaman: kode frontmatter
 * .astro dijalankan ulang setiap request, jadi cache yang dideklarasikan di
 * sana tidak pernah kena dan setiap kunjungan menembak GitHub API (yang
 * dibatasi 60 permintaan/jam tanpa token).
 */
let cache: { repo: string; at: number; data: Release[] } | null = null;

/**
 * Daftar rilis dengan `terbaru` selalu di depan.
 *
 * Endpoint daftar (`GET /releases`) pernah tertinggal satu rilis: rilis yang
 * baru dibuat masih bisa dibuka lewat `/releases/latest` dan
 * `/releases/tags/<tag>`, tetapi belum muncul di daftar. Panel yang hanya
 * membaca daftar lalu menyimpulkan "sudah versi terbaru" — dan tombol
 * "Perbarui ke vX.Y.Z" tidak pernah muncul, padahal rilisnya sudah ada.
 * Karena itu `/releases/latest` diambil terpisah dan hasilnya digabung di
 * sini, bukan dipercayakan pada urutan daftar.
 */
export function gabungRilis(daftar: Release[], terbaru: Release | null): Release[] {
  const isi = Array.isArray(daftar) ? daftar : [];
  if (!terbaru || !terbaru.tag_name) return isi;
  return [terbaru, ...isi.filter((r) => r && r.tag_name !== terbaru.tag_name)];
}

/**
 * Membaca umpan Atom rilis GitHub.
 *
 * Dipakai hanya kalau API tidak bisa dihubungi atau menjawab galat (batas 60
 * permintaan/jam tanpa token, jaringan, atau token kedaluwarsa). Umpan ini
 * tidak punya catatan rilis dan ukuran berkas, tetapi tag dan tautannya cukup
 * untuk menampilkan tombol perbarui: `deploy.sh` mengunduh zip berdasarkan
 * tag, bukan berdasarkan data panel.
 */
export function uraiAtom(xml: string, repo: string): Release[] {
  const hasil: Release[] = [];
  const entri = String(xml || "").match(/<entry>[\s\S]*?<\/entry>/g) || [];
  for (const e of entri) {
    const tag = (e.match(/<title>([^<]+)<\/title>/) || [])[1]?.trim() || "";
    if (!/^v?\d+\.\d+\.\d+$/.test(tag)) continue;
    const waktu = (e.match(/<updated>([^<]+)<\/updated>/) || [])[1] || "";
    const href = (e.match(/<link[^>]*href="([^"]+)"/) || [])[1] || "";
    hasil.push({
      tag_name: tag,
      name: tag,
      published_at: waktu,
      body: "",
      html_url: href || `https://github.com/${repo}/releases/tag/${tag}`,
      assets: [
        {
          name: "evkita.zip",
          browser_download_url: `https://github.com/${repo}/releases/download/${tag}/evkita.zip`,
        },
      ],
    });
  }
  return hasil;
}

export async function fetchReleases(
  repo: string,
): Promise<{ releases: Release[]; error: string | null }> {
  if (cache && cache.repo === repo && Date.now() - cache.at < TTL) {
    return { releases: cache.data, error: null };
  }

  const token = getEnv("GITHUB_TOKEN", "");
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "evkita-cms",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const api = `https://api.github.com/repos/${repo}`;
  let daftar: Release[] = [];
  let terbaru: Release | null = null;
  let statusGagal = 0;

  // Halaman admin menunggu permintaan ini sebelum merender. Tanpa batas
  // waktu, GitHub yang lambat (atau IPv6 buntu di VPS) membuat halaman
  // Pembaruan menggantung — termasuk saat halaman dimuat ulang tepat setelah
  // pembaruan selesai, sehingga terasa seolah pembaruannya yang lambat.
  const [hasilDaftar, hasilTerbaru] = await Promise.allSettled([
    fetch(`${api}/releases?per_page=20`, { headers, signal: AbortSignal.timeout(BATAS_MS) }),
    fetch(`${api}/releases/latest`, { headers, signal: AbortSignal.timeout(BATAS_MS) }),
  ]);

  if (hasilDaftar.status === "fulfilled" && hasilDaftar.value.ok) {
    daftar = (await hasilDaftar.value.json()) as Release[];
  } else if (hasilDaftar.status === "fulfilled") {
    statusGagal = hasilDaftar.value.status;
  }

  if (hasilTerbaru.status === "fulfilled" && hasilTerbaru.value.ok) {
    terbaru = (await hasilTerbaru.value.json()) as Release;
  } else if (hasilTerbaru.status === "fulfilled" && hasilTerbaru.value.status !== 404) {
    // 404 hanya berarti repo belum punya satu pun rilis — bukan kegagalan.
    statusGagal = statusGagal || hasilTerbaru.value.status;
  }

  // API tidak memberi apa pun (batas permintaan, token ditolak, jaringan).
  // Umpan Atom publik tetap bisa dihubungi dan memuat tag terbaru.
  if (!daftar.length && !terbaru) {
    try {
      const res = await fetch(`https://github.com/${repo}/releases.atom`, {
        headers: { "User-Agent": "evkita-cms" },
        signal: AbortSignal.timeout(BATAS_MS),
      });
      if (res.ok) {
        daftar = uraiAtom(await res.text(), repo);
        terbaru = daftar[0] || null;
      }
    } catch {
      /* biarkan pesan galat di bawah yang menjelaskan */
    }
  }

  const releases = gabungRilis(daftar, terbaru);
  if (!releases.length) {
    return {
      releases: [],
      error: statusGagal
        ? `GitHub API merespons status ${statusGagal}.`
        : "Tidak dapat terhubung ke GitHub API.",
    };
  }

  cache = { repo, at: Date.now(), data: releases };
  return { releases, error: null };
}

/**
 * Bandingkan dua versi semver sederhana (tanpa pra-rilis).
 * Mengembalikan angka positif kalau `a` lebih baru dari `b`.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    String(v)
      .replace(/^v/, "")
      .split(".")
      .map((n) => Number.parseInt(n, 10) || 0);
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}
