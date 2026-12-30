// Uji pembanding M2 batch B: ringkasan kas tim, kas tertinggal, riwayat tutup otomatis, rekap produk,
// hak pembayaran laporan, cadangan draft SO. PG vs MySQL, semua di-ROLLBACK.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 90000;

d("M2 batch B: kas & rekap (PG vs MySQL)", async () => {
  const K = await import("../rpc/kas");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const baris = async (sql: string, p: unknown[] = []) => (await u.p.query<RowDataPacket[]>(sql, p))[0];
  /** Siapkan sama persis di kedua sisi (SQL yang kompatibel PG & MySQL). */
  const dua = (pg: string, my: string[], params: unknown[][] = []) => ({ pg, my: async (c: PoolConnection) => { for (const [i, s] of my.entries()) await c.query(s, params[i] ?? []); } });

  it("ringkasan_kas_tim / kas_tertinggal / riwayat_kas_otomatis", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const buka = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL", [o1]))[0].id as string;
    const tutup = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NOT NULL ORDER BY dibuka_at DESC LIMIT 1", [o1]))[0].id as string;
    const rk = (sid: string) => [`select ringkasan_kas_tim('${sid}')`, (k: Konteks) => K.ringkasanKasTim(k, { p_sesi: sid })] as const;
    for (const s of ["owner", "kasir1", "tablet", "kasir2", "spv"]) {
      await banding(`ringkas buka ${s}`, s, ...rk(buka));
      await banding(`ringkas tutup ${s}`, s, ...rk(tutup));
    }
    await banding("ringkas tidak ada (owner)", "owner", ...rk("0d000000-0000-4000-8000-000000000009"));
    await banding("ringkas tidak ada (kasir)", "kasir1", ...rk("0d000000-0000-4000-8000-000000000009"));

    const lewat = dua(`update sesi_kas set batas_at = '2026-12-01 05:00:00+00' where id = '${buka}'`, ["UPDATE sesi_kas SET batas_at = '2026-12-01 05:00:00' WHERE id = ?"], [[buka]]);
    const kt = [`select kas_tertinggal()`, (k: Konteks) => K.kasTertinggal(k)] as const;
    for (const s of ["owner", "spv", "gudang", "hrd", "kasir1"]) await banding(`tertinggal ${s}`, s, ...kt, lewat);
    await banding("tertinggal (izin aktif)", "owner", ...kt);

    const oto = dua(`update sesi_kas set tutup_otomatis = true, ditutup_at = dibuka_at + interval '8 hour', dihitung_oleh = '${u.id.spv}', dihitung_at = '2026-12-20 01:02:03.456+00', catatan_tutup = 'otomatis' where outlet_id = '${o1}' and ditutup_at is not null`,
      ["UPDATE sesi_kas SET tutup_otomatis = TRUE, ditutup_at = dibuka_at + INTERVAL 8 HOUR, dihitung_oleh = ?, dihitung_at = '2026-12-20 01:02:03.456', catatan_tutup = 'otomatis' WHERE outlet_id = ? AND ditutup_at IS NOT NULL"], [[u.id.spv, o1]]);
    const ro = [`select riwayat_kas_otomatis()`, (k: Konteks) => K.riwayatKasOtomatis(k)] as const;
    for (const s of ["owner", "spv", "kasir2", "gudang"]) await banding(`riwayat otomatis ${s}`, s, ...ro, oto);
  });

  it("rekap_produk_pos", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const rp = (o: string | null, dari: string, sampai: string) => [`select rekap_produk_pos(${lit(o)}, ${lit(dari)}, ${lit(sampai)})`, (k: Konteks) => K.rekapProdukPos(k, { p_outlet: o, p_dari: dari, p_sampai: sampai })] as const;
    for (const s of ["owner", "kasir1", "kasir2", "mitra", "pemantau"]) {
      await banding(`rekap o1 ${s}`, s, ...rp(o1, "2026-11-15T00:00:00+07:00", "2026-12-31T00:00:00+07:00"), { urutkanHasil: true });
      await banding(`rekap o2 ${s}`, s, ...rp(o2, "2026-11-15T00:00:00+07:00", "2026-12-31T00:00:00+07:00"), { urutkanHasil: true });
    }
    await banding("rekap > 94 hari", "owner", ...rp(o1, "2026-01-01T00:00:00Z", "2026-12-31T00:00:00Z"));
    await banding("rekap terbalik", "owner", ...rp(o1, "2026-12-31T00:00:00Z", "2026-12-01T00:00:00Z"));
    await banding("rekap tanpa outlet", "owner", ...rp(null, "2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z"));
  });

  it("hak_pembayaran_laporan", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const l1 = (await baris("SELECT id FROM laporan_bulanan WHERE outlet_id = ?", [o1]))[0].id as string;
    const l2 = (await baris("SELECT id FROM laporan_bulanan WHERE outlet_id = ?", [o2]))[0].id as string;
    const tr = [{ atas_nama: "Budi", keterangan: "Mitra", jumlah: 300000, bank: "BNI", no_rekening: "123" }, { atas_nama: "", keterangan: "Pengelola Pusat", jumlah: "150000.50" }, { keterangan: "Nol", jumlah: 0 }];
    const bh = [{ nama: "Mitra", persen: 60, jumlah: 600000 }, { nama: "Pengelola", persen: 40, jumlah: 400000 }, { nama: "Tanpa persen", jumlah: 5 }];
    const isi = (id: string, t: unknown, b: unknown) => dua(`update laporan_bulanan set transfer = ${lit(t)}, bagi_hasil = ${lit(b)} where id = '${id}'`,
      ["UPDATE laporan_bulanan SET transfer = ?, bagi_hasil = ? WHERE id = ?"], [[JSON.stringify(t), JSON.stringify(b), id]]);
    const hk = (l: string) => [`select hak_pembayaran_laporan('${l}')`, (k: Konteks) => K.hakPembayaranLaporan(k, { l })] as const;
    await banding("transfer + bagi (pusat sudah ditransfer)", "finance", ...hk(l1), { ...isi(l1, tr, bh), harusOk: true });
    await banding("hanya bagi hasil", "owner", ...hk(l1), { ...isi(l1, [], bh), harusOk: true });
    await banding("transfer tanpa pusat → bagi pengelola ikut", "owner", ...hk(l1), { ...isi(l1, [tr[0]], bh), harusOk: true });
    await banding("12 transfer (urutan kunci)", "owner", ...hk(l1), { ...isi(l1, Array.from({ length: 12 }, (_, i) => ({ atas_nama: `P${i}`, jumlah: i + 1 })), []), harusOk: true });
    await banding("mitra disetujui", "mitra2", ...hk(l2), { ...isi(l2, tr, bh), harusOk: true });
    await banding("mitra belum disetujui", "mitra", ...hk(l1), isi(l1, tr, bh));
    await banding("manajer area", "manajer", ...hk(l2), isi(l2, tr, bh));
    await banding("kasir ditolak", "kasir1", ...hk(l1), isi(l1, tr, bh));
    await banding("tidak ada", "owner", ...hk("0d000000-0000-4000-8000-000000000009"));
  });

  it("cadangkan_draft_so", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const ada = (await baris("SELECT id, pengguna_id, outlet_id, tanggal, scope, versi FROM draft_opname_outlet ORDER BY versi LIMIT 1"))[0];
    const milik = Object.entries(u.id).find(([, v]) => v === ada.pengguna_id)?.[0];
    const cd = (p: unknown) => [`select cadangkan_draft_so(${lit(p)})`, (k: Konteks) => K.cadangkanDraftSo(k, { p: p as never })] as const;
    const baru = { id: "0d000000-0000-4000-8000-0000000000a1", outletId: o1, tanggal: "2026-12-30", scope: "semua", updatedAt: 1767000000000, isi: [{ bahan: "x", qty: 1.5 }] };
    await banding("draft baru kasir", "kasir1", ...cd(baru), { harusOk: true });
    await banding("draft baru owner outlet 2", "owner", ...cd({ ...baru, outletId: o2 }), { harusOk: true });
    await banding("draft kasir outlet lain", "kasir1", ...cd({ ...baru, outletId: o2 }));
    await banding("draft mitra ditolak", "mitra", ...cd(baru));
    await banding("draft id salah", "kasir1", ...cd({ ...baru, id: "x" }));
    await banding("draft versi pecahan", "kasir1", ...cd({ ...baru, updatedAt: "1.5" }));
    await banding("draft tanpa tanggal", "kasir1", ...cd({ ...baru, tanggal: null }));
    const lama = { id: ada.id, outletId: ada.outlet_id, tanggal: String(ada.tanggal), scope: ada.scope };
    if (milik) {
      await banding("perbarui versi lebih baru", milik, ...cd({ ...lama, updatedAt: Number(ada.versi) + 1, isi: [] }));
      await banding("abaikan versi lebih lama", milik, ...cd({ ...lama, updatedAt: Number(ada.versi) - 1, isi: [] }));
    }
    await banding("milik orang lain diabaikan", "owner", ...cd({ ...lama, updatedAt: Number(ada.versi) + 1 }));
  });
});
