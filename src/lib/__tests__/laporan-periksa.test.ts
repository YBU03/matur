import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BARIS_PENDAPATAN, PENDAPATAN_LAIN, type Laporan } from "../laporan";
import { bedaSinkron, periksaLaporan, ringkasCatatanHarian, rumusLaporan, type CatatanBulan } from "../laporan-periksa";

// Angka nyata UHB November 2026 (Catatan Harian) — total bersih Rp21.219.700.
const catatanUhb: CatatanBulan = {
  pendapatan: { tunai: 7932000, non_tunai: 13053700, gofood: 0, grabfood: 118000, tiktok: 15000, ruma_app: 0, shopeefood: 101000, tumbler: 0 },
  diskon: 0,
  diskonInfo: 1757300,
  hariSelisihKas: 0,
};

function laporan(over: Partial<Laporan> = {}, pend: Record<string, number> = catatanUhb.pendapatan): Laporan {
  return {
    id: "",
    outlet_id: "o",
    periode: "2026-11-01",
    nama_outlet: "Ruma Kopi UHB",
    mitra: null,
    pj_laporan: null,
    karyawan: [],
    modal_awal: 0,
    persediaan_awal: 13617168,
    pembelian: 6149872,
    tagihan_titipan: 0,
    persediaan_akhir: 9737553,
    pendapatan: [...BARIS_PENDAPATAN.map(([k, nama]) => ({ nama, jumlah: pend[k] ?? 0 })), { nama: PENDAPATAN_LAIN, jumlah: 0 }],
    diskon: 0,
    persen_sedekah: 2.5,
    sedekah: 0,
    beban: [{ nama: "Gaji Karyawan", jumlah: 5790866 }, { nama: "Sewa Tempat", jumlah: 2083334 }],
    bagi_hasil: [],
    transfer: [],
    tgl_terbit: null,
    kota_terbit: null,
    penandatangan: null,
    jabatan_penandatangan: null,
    catatan: null,
    laba_bersih: null,
    ...over,
  };
}

describe("pemeriksaan laporan", () => {
  it("laporan yang sama dengan Catatan Harian & angka wajar boleh terbit", () => {
    const r = periksaLaporan(laporan(), { catatan: catatanUhb, wajibSinkron: true, adaLaporanSebelum: true });
    expect(r.temuan.filter((t) => t.tingkat === "error")).toEqual([]);
    expect(r.bisaTerbit).toBe(true);
    expect(r.daftar.every((d) => d.ok)).toBe(true);
  });

  it("kasus UHB lama: persediaan awal Rp0 → HPP minus, laba kotor > penjualan → diblokir dengan petunjuk", () => {
    const l = laporan({ persediaan_awal: 0, pembelian: 321000, persediaan_akhir: 7944801 });
    const r = periksaLaporan(l, { catatan: catatanUhb, wajibSinkron: true, adaLaporanSebelum: false });
    expect(r.bisaTerbit).toBe(false);
    const kode = r.temuan.filter((t) => t.tingkat === "error").map((t) => t.kode);
    expect(kode).toEqual(expect.arrayContaining(["awal", "hpp"]));
    const hpp = r.temuan.find((t) => t.kode === "hpp")!;
    expect(hpp.sebab).toContain("persediaan awal masih Rp0");
    expect(hpp.sasaran).toBe("isi-awal");
    expect(r.temuan.find((t) => t.kode === "awal")!.sebab).toContain("bulan pertama");
    const rumus = rumusLaporan(l);
    expect(rumus.find((x) => x.label === "HPP")!.buruk).toBe(true);
    expect(rumus.find((x) => x.label === "Laba kotor")!.buruk).toBe(true);
  });

  it("pendapatan otomatis beda dengan Catatan Harian (rumus lama) → diblokir; impor/manual → hanya peringatan", () => {
    const lama = { tunai: 7932000, non_tunai: 14823000, grabfood: 74000, shopeefood: 51000, tumbler: 97000 };
    const l = laporan({ diskon: 1757300 }, lama);
    const beda = bedaSinkron(l, catatanUhb).map((b) => b.kunci);
    expect(beda).toEqual(expect.arrayContaining(["non_tunai", "grabfood", "shopeefood", "tiktok", "tumbler", "diskon"]));
    expect(beda).not.toContain("tunai");
    expect(periksaLaporan(l, { catatan: catatanUhb, wajibSinkron: true }).bisaTerbit).toBe(false);
    const impor = periksaLaporan(l, { catatan: catatanUhb, wajibSinkron: false });
    expect(impor.temuan.find((t) => t.kode === "sinkron")!.tingkat).toBe("peringatan");
    expect(impor.bisaTerbit).toBe(true);
  });

  it("Pendapatan Lain-Lain (isian tambahan) tidak dianggap beda sinkron", () => {
    const l = laporan();
    l.pendapatan = l.pendapatan.map((x) => (x.nama === PENDAPATAN_LAIN ? { ...x, jumlah: 253900 } : x));
    expect(bedaSinkron(l, catatanUhb)).toEqual([]);
  });

  it("peringatan beban besar & selisih kas tidak memblokir", () => {
    const l = laporan({ beban: [{ nama: "Biaya Marketing", jumlah: 7171000 }, { nama: "Gaji Karyawan", jumlah: 9000000 }] });
    const r = periksaLaporan(l, { catatan: { ...catatanUhb, hariSelisihKas: 2 }, wajibSinkron: true, adaLaporanSebelum: true });
    expect(r.temuan.map((t) => t.kode)).toEqual(expect.arrayContaining(["beban:Biaya Marketing", "kas"]));
    expect(r.temuan.some((t) => t.kode === "beban:Gaji Karyawan")).toBe(false);
    expect(r.bisaTerbit).toBe(true);
  });

  it("ringkas Catatan Harian = total per kolom setelah koreksi; hitung hari selisih kas", () => {
    const hari = [
      { tanggal: "2026-11-27", tunai: 3557000, non_tunai: 1222000, grabfood: 44000, selisih: 0, diskon_info: 345000 },
      { tanggal: "2026-11-28", tunai: 426000, non_tunai: 1168100, shopeefood: 28000, selisih: -5000, diskon_info: 306900 },
    ];
    const manual = [{ id: "m", tanggal: "2026-11-28", kanal: "tunai" as const, jenis: "koreksi" as const, jumlah: 1000, keterangan: null, nama_pembuat: null, created_at: "2026-11-29" }];
    const c = ringkasCatatanHarian(hari, manual);
    expect(c.pendapatan.tunai).toBe(3984000);
    expect(c.pendapatan.grabfood).toBe(44000);
    expect(c.diskonInfo).toBe(651900);
    expect(c.hariSelisihKas).toBe(1);
  });

  it("halaman Proyeksi memakai total Catatan Harian dan server memblokir terbit janggal", () => {
    const page = readFileSync("src/app/(app)/laporan/proyeksi/page.tsx", "utf8");
    expect(page).toContain("ringkasCatatanHarian(pos");
    expect(page).toContain("const pendapatan = { ...catatan.pendapatan }");
    const aksi = readFileSync("src/lib/laporan-actions.ts", "utf8");
    expect(aksi).toMatch(/periksaLaporan\(draft\.snapshot/);
    expect(aksi.indexOf("periksaLaporan(draft.snapshot")).toBeLessThan(aksi.indexOf('db.rpc("setujui_laporan_mitra"'));
  });
});
