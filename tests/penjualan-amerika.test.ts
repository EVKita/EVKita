import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { kuartalCoxTerbaru } from "../src/lib/penjualan-amerika";

/**
 * Padanan Gaikindo untuk Amerika: angka penjualan EV AS keluar kuartalan
 * lewat laporan Cox Automotive (~tanggal 20 bulan sesudah kuartal).
 */
describe("kuartalCoxTerbaru", () => {
  it("menolak masukan rusak", () => {
    assert.equal(kuartalCoxTerbaru(""), "");
    assert.equal(kuartalCoxTerbaru("2026-13-01"), "");
    assert.equal(kuartalCoxTerbaru("asal"), "");
  });

  it("sebelum tanggal rilis memakai kuartal sebelumnya", () => {
    // 12 Okt 2026: Q3 (berakhir Sep) belum keluar (batas 20 Okt) -> Q2 = Juni.
    assert.equal(kuartalCoxTerbaru("2026-10-12"), "2026-06");
    // 25 Okt 2026: Q3 sudah keluar -> September.
    assert.equal(kuartalCoxTerbaru("2026-10-25"), "2026-09");
  });

  it("tepat di tanggal rilis memakai kuartal berjalan", () => {
    assert.equal(kuartalCoxTerbaru("2026-10-20"), "2026-09");
    assert.equal(kuartalCoxTerbaru("2026-04-20"), "2026-03");
  });

  it("mundur melewati pergantian tahun", () => {
    // 5 Jan 2027: Q4 2026 belum keluar (batas 20 Jan) -> Q3 = Sep 2026.
    assert.equal(kuartalCoxTerbaru("2027-01-05"), "2026-09");
    assert.equal(kuartalCoxTerbaru("2027-01-25"), "2026-12");
    assert.equal(kuartalCoxTerbaru("2027-04-19"), "2026-12");
  });
});

describe("tandaiJualanAmerika", () => {
  it("tidak pernah melempar dan berbentuk hasil", () => {
    /*
     * Dijalankan di PROSES TERPISAH dengan cwd direktori sementara, seperti
     * uji penjualan-bulanan: store.ts mengikat alamat data/content.json saat
     * modul dimuat, dan pernah terbukti panggilan langsung di sini menulis
     * perluCek ke data/content.json milik pengembang.
     */
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "evkita-jualan-us-"));
    fs.mkdirSync(path.join(dir, "data"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "data", "content.json"),
      JSON.stringify({
        site: {},
        cars: [
          {
            id: "x",
            brand: "Merek",
            name: "Model X",
            wilayah: "us",
            status: "published",
            penjualan2026: 100,
            penjualanBulan: "2025-01",
          },
        ],
        motors: [],
      })
    );

    const modul = pathToFileURL(path.resolve("src/lib/penjualan-amerika.ts")).href;
    const resolver = pathToFileURL(path.resolve("tools/ts-resolver.mjs")).href;
    const skrip = [
      `const m = await import(${JSON.stringify(modul)});`,
      `const hasil = m.tandaiJualanAmerika({ paksa: false });`,
      `console.log("HASIL " + JSON.stringify(hasil));`,
    ].join("\n");

    const jalan = spawnSync(process.execPath, ["--import", resolver, "-e", skrip], {
      cwd: dir,
      encoding: "utf8",
      timeout: 120000,
    });
    assert.equal(jalan.status, 0, jalan.stderr);
    const baris = String(jalan.stdout).split("\n").find((b) => b.startsWith("HASIL "));
    assert.ok(baris, "skenario anak harus mencetak HASIL");
    const hasil = JSON.parse(baris.slice("HASIL ".length));
    assert.equal(typeof hasil.dilewati, "boolean");
    assert.equal(typeof hasil.bulan, "string");
    assert.ok(Array.isArray(hasil.ditandai));
  });
});
