// Uji pembanding M2 batch J: simpan_draft_gaji (upsert slip, cicilan kasbon otomatis, hapus slip basi).
import { afterAll, beforeAll, describe, it } from "vitest";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 180000;
const G1 = "019cf6dc-d9a3-4794-a7f5-a2b2de885c32";
const GF = "f77905a4-607e-4dc1-aa5c-a143ebdc84ca";

d("M2 batch J: draft gaji (PG vs MySQL)", async () => {
  const GJ = await import("../rpc/gaji");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("simpan_draft_gaji", { timeout: T }, async () => {
    const { banding, id, o1 } = u;
    const KB = "0d000000-0000-4000-8000-0000000000e9";
    const kasbon = { pg: `insert into kasbon_staf(id, outlet_id, pengguna_id, tanggal, jumlah, cicilan, catatan, dibuat_oleh) values ('${KB}', '${o1}', '${id.kasir1}', '2026-12-01', 50000, 30000, 'uji', '${id.hrd}')`,
      my: async (c: import("mysql2/promise").PoolConnection) => { await c.query("INSERT INTO kasbon_staf (id, outlet_id, pengguna_id, tanggal, jumlah, cicilan, catatan, dibuat_oleh, client_id) VALUES (?, ?, ?, '2026-12-01', 50000, 30000, 'uji', ?, UUID())", [KB, o1, id.kasir1, id.hrd]); } };
    const sg = (g: string, rows: unknown) => [`select simpan_draft_gaji('${g}', ${lit(rows)})`, (k: Konteks) => GJ.simpanDraftGaji(k, { p_id: g, p_rows: rows })] as const;
    const baris = (uid: string, x: object = {}) => ({ pengguna_id: uid, nama: "Staf", jabatan: "Kasir", hadir: 20, telat: 2, menit_telat: "15", rekening: "BNI 123",
      pendapatan: [{ nama: "Gaji pokok", jumlah: 2000000 }, { nama: "Lembur", jumlah: "150000" }], potongan: [{ nama: "BPJS", jumlah: 50000 }], hitungan_jam: { jam: 160 }, ...x });
    await banding("draft dua staf + kasbon", "hrd", ...sg(G1, [baris(id.kasir1), baris(id.spv, { hadir: null })]), { ...kasbon, harusOk: true });
    await banding("draft ulang (upsert)", "owner", ...sg(G1, [baris(id.kasir1, { pendapatan: [{ nama: "Gaji", jumlah: 10000 }], potongan: [] })]), { ...kasbon, harusOk: true });
    await banding("budget habis oleh potongan", "hrd", ...sg(G1, [baris(id.kasir1, { pendapatan: [{ nama: "Gaji", jumlah: 1000 }], potongan: [{ nama: "Denda", jumlah: 5000 }] })]), { ...kasbon, harusOk: true });
    await banding("staf berulang", "hrd", ...sg(G1, [baris(id.kasir1), baris(id.kasir1)]));
    await banding("staf luar outlet", "hrd", ...sg(G1, [baris(id.kasir2)]));
    await banding("komponen kasbon manual", "hrd", ...sg(G1, [baris(id.kasir1, { potongan: [{ nama: "x", jumlah: 1, kasbon: true }] })]));
    await banding("nominal pecahan", "hrd", ...sg(G1, [baris(id.kasir1, { potongan: [{ nama: "x", jumlah: 1.5 }] })]));
    await banding("nominal negatif", "hrd", ...sg(G1, [baris(id.kasir1, { potongan: [{ nama: "x", jumlah: -1 }] })]));
    await banding("nama komponen kosong", "hrd", ...sg(G1, [baris(id.kasir1, { potongan: [{ nama: "", jumlah: 1 }] })]));
    await banding("pendapatan objek", "hrd", ...sg(G1, [baris(id.kasir1, { pendapatan: { nama: "x" } })]));
    await banding("hadir bukan angka", "hrd", ...sg(G1, [baris(id.kasir1, { hadir: "dua" })]));
    await banding("slip kosong", "hrd", ...sg(G1, []));
    await banding("penggajian final", "hrd", ...sg(GF, [baris(id.kasir2)]));
    await banding("finance ditolak", "finance", ...sg(G1, [baris(id.kasir1)]));
  });
});
