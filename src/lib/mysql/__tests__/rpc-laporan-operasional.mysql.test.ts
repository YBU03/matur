// Uji pembanding laporan_operasional (semua jenis) PG vs MySQL.
import { afterAll, beforeAll, describe, it } from "vitest";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const O = "fb28fcdd-1117-4c2c-9b6e-905deb986a61", B1 = "16ff1f21-beb6-4326-9e25-3879823e24dd";
const JENIS = ["ringkasan", "ikhtisar", "harian", "transaksi", "void", "void_orang", "produk", "kategori", "tipe", "metode", "jam", "modifier", "kasir", "stok_keluar",
  "persediaan", "stok_rendah", "mutasi_persediaan", "mutasi_barang", "kartu_stok", "produk_menu", "kiriman", "pengeluaran", "pengeluaran_kategori", "pendapatan_lain", "marketing_produk"];

d("laporan_operasional (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const lap = (jenis: string, outlet: string | null, dari: string, sampai: string, mode = "asli", bahan: string | null = null) => {
    const args = { p_jenis: jenis, p_outlet: outlet, p_dari: dari, p_sampai: sampai, p_mode: mode, p_bahan: bahan };
    return [`select laporan_operasional(p_jenis => ${lit(jenis)}, p_outlet => ${lit(outlet)}::uuid, p_dari => ${lit(dari)}::date, p_sampai => ${lit(sampai)}::date, p_mode => ${lit(mode)}::mode_data, p_bahan => ${lit(bahan)}::uuid)`,
      (k: Konteks) => R.panggilRpc(k, "laporan_operasional", args)] as const;
  };
  // Urutan jsonb_agg pada nilai kembar tidak ditentukan PG → bandingkan sebagai himpunan untuk jenis agregat.
  // Isi kolom "item" = string_agg tanpa ORDER BY (urutan fisik baris PG) → bandingkan sebagai himpunan bagian.
  const itemSet = (h: unknown) => Array.isArray(h) ? h.map((x) => (x && typeof x === "object" && typeof (x as Record<string, unknown>).item === "string"
    ? { ...(x as Record<string, unknown>), item: String((x as Record<string, unknown>).item).split(", ").sort().join(", ") } : x)) : h;
  const SET = new Set(["void_orang", "produk", "kategori", "metode", "modifier", "kasir", "pengeluaran_kategori", "pembelian_bahan", "pembelian_supplier", "transaksi", "void", "mutasi_barang", "kiriman", "pengeluaran", "pendapatan_lain", "marketing_produk", "pembelian"]);

  it("semua jenis per outlet, asli & simulasi", { timeout: 900000 }, async () => {
    for (const mode of ["asli", "simulasi"]) for (const j of JENIS)
      await u.banding(`${j} ${mode}`, "owner", ...lap(j, O, "2026-12-01", "2026-12-31", mode, j === "kartu_stok" || j === "mutasi_barang" ? B1 : null), { urutkanHasil: SET.has(j), hasil: itemSet });
  });

  it("gudang pusat, pembelian, izin & validasi", { timeout: 900000 }, async () => {
    const { banding } = u;
    for (const j of ["pembelian", "pembelian_bahan", "pembelian_supplier", "kiriman", "persediaan", "mutasi_persediaan", "kartu_stok", "mutasi_barang", "produk_menu"])
      for (const mode of ["asli", "simulasi"]) await banding(`${j} pusat ${mode}`, "gudang", ...lap(j, null, "2026-12-01", "2026-12-31", mode, j === "kartu_stok" ? B1 : null), { urutkanHasil: SET.has(j), hasil: itemSet });
    await banding("pembelian per outlet", "owner", ...lap("pembelian", O, "2026-12-01", "2026-12-31"));
    await banding("ringkasan tanpa outlet", "owner", ...lap("ringkasan", null, "2026-12-01", "2026-12-31"));
    await banding("pengeluaran tanpa outlet", "owner", ...lap("pengeluaran", null, "2026-12-01", "2026-12-31"));
    await banding("jenis asing", "owner", ...lap("rahasia", O, "2026-12-01", "2026-12-31"));
    await banding("tanggal terbalik", "owner", ...lap("ringkasan", O, "2026-12-31", "2026-12-01"));
    await banding("rentang panjang", "owner", ...lap("ringkasan", O, "2025-01-01", "2026-12-31"));
    await banding("kasir ditolak", "kasir1", ...lap("ringkasan", O, "2026-12-01", "2026-12-31"));
    await banding("spv outlet lain", "spv", ...lap("ringkasan", O, "2026-12-01", "2026-12-31"));
    await banding("spv outlet sendiri", "spv", ...lap("harian", u.o1, "2026-12-20", "2026-12-31"));
    await banding("finance pusat", "finance", ...lap("persediaan", null, "2026-12-01", "2026-12-31"));
    await banding("manajer pusat", "kasir2", ...lap("persediaan", null, "2026-12-01", "2026-12-31"));
    await banding("kartu tanpa bahan", "owner", ...lap("kartu_stok", O, "2026-12-01", "2026-12-31"));
  });
});
