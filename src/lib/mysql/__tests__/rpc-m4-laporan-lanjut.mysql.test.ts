// Uji pembanding M4d: kelola_laporan_lanjut, peserta_meeting_laporan, kontak_mitra_laporan, simpan_rekening_mitra_laporan.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const L1 = "00f22ec4-2e29-4ed6-bb11-8b942196220f", L2 = "771a3316-9378-4c3a-90b9-edb66cbaf8e6";
const P1 = "0d000000-0000-4000-8000-000000000e01", M1 = "0d000000-0000-4000-8000-000000000e11", M2 = "0d000000-0000-4000-8000-000000000e12";
const RQ = (n: number) => `0d000000-0000-4000-8000-0000000e00${String(n).padStart(2, "0")}`;
const HAK = { key: "transfer:1", nama: "Mitra Dua", jenis: "Mitra", jumlah: 1000000, bank: "BNI", rekening: "123" };

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => {
      for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/laporan_lanjut_internal\.perintah/g, "laporan_lanjut_internal__perintah")
        .replace(/'\{([0-9a-f-]{36}),([0-9a-f-]{36})\}'/, `'["$1","$2"]'`));
    },
  };
}

d("M4d: laporan lanjut (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const satu = (f: string, l: unknown) => [`select ${f}(${lit(l)}::uuid)`, (k: Konteks) => R.panggilRpc(k, f, { l })] as const;

  it("peserta, kontak, rekening", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    await banding("peserta L1 finance", "finance", ...satu("peserta_meeting_laporan", L1), { harusOk: true });
    await banding("peserta L2 mitra2", "mitra2", ...satu("peserta_meeting_laporan", L2), { harusOk: true });
    await banding("peserta L1 mitra", "mitra", ...satu("peserta_meeting_laporan", L1), {});
    await banding("kontak L1", "owner", ...satu("kontak_mitra_laporan", L1), { harusOk: true });
    await banding("kontak L2", "finance", ...satu("kontak_mitra_laporan", L2), { harusOk: true });
    await banding("kontak mitra", "mitra2", ...satu("kontak_mitra_laporan", L2), {});
    const rk = (o: unknown, b: unknown, n: unknown, nm: unknown) => [`select simpan_rekening_mitra_laporan(${lit(o)}::uuid, ${lit(b)}, ${lit(n)}, ${lit(nm)})`,
      (k: Konteks) => R.panggilRpc(k, "simpan_rekening_mitra_laporan", { p_outlet: o, p_bank: b, p_nomor: n, p_nama: nm })] as const;
    await banding("rekening isi", "finance", ...rk(o1, "  BNI  ", "0123 4567 89", " Dwi Suyoko "), { harusOk: true });
    await banding("rekening kosong", "owner", ...rk(o1, "", null, " "), { harusOk: true });
    await banding("rekening salah", "owner", ...rk(o1, "BNI", "12ab", "Dwi"), {});
    await banding("rekening tanpa perjanjian", "owner", ...rk(o2, "BNI", "1234567", "Dwi"), {});
    await banding("rekening hrd", "hrd", ...rk(o1, "BNI", "1234567", "Dwi"), {});
  });

  it("kelola laporan lanjut", { timeout: T }, async () => {
    const { banding, id } = u;
    const transfer = `[{"atas_nama":"Mitra Dua","keterangan":"Mitra","jumlah":1000000,"bank":"BNI","no_rekening":"123"},{"atas_nama":"","keterangan":"Pengelola","jumlah":500000}]`;
    const dulu = { laporan_id: L2, request_id: RQ(90), aksi: "batal_bayar", id: P1, versi: 1, alasan: "lama" };
    const fx = fixture([
      `update laporan_bulanan set transfer = '${transfer}' where id = '${L2}'`,
      `insert into laporan_bayar(id, laporan_id, penerima_key, hak_snapshot, jumlah, pembulatan, tanggal, metode, catatan, dibuat_oleh, versi) values ('${P1}', '${L2}', 'transfer:1', '${JSON.stringify(HAK)}', 100000, 0, '2026-12-20', 'tunai', 'awal', '${id.finance}', 1)`,
      `insert into laporan_meeting(id, laporan_id, judul, agenda, jenis, waktu, durasi, lokasi, peserta, diusulkan_oleh, pengusul_pusat, status, versi) values ('${M1}', '${L2}', 'Bahas laba', 'Agenda', 'tatap_muka', '2027-03-01 03:00:00', 60, 'Kantor', '{${id.finance},${id.mitra2}}', '${id.mitra2}', false, 'diajukan', 1)`,
      `insert into laporan_meeting(id, laporan_id, judul, agenda, jenis, waktu, durasi, lokasi, peserta, diusulkan_oleh, pengusul_pusat, status, versi) values ('${M2}', '${L2}', 'Evaluasi', 'Agenda', 'online', '2026-12-01 03:00:00', 60, 'https://meet.uji/a', '{${id.finance},${id.mitra2}}', '${id.finance}', true, 'terjadwal', 2)`,
      `insert into laporan_lanjut_internal.perintah(id, aktor, payload, hasil) values ('${RQ(90)}', '${id.finance}', '${JSON.stringify(dulu)}', '{"id":"${P1}","ok":"lama"}')`,
    ]);
    const kl = (p: unknown) => [`select kelola_laporan_lanjut(${lit(p)}::jsonb)`, (k: Konteks) => R.panggilRpc(k, "kelola_laporan_lanjut", { p })] as const;
    const ok = { ...fx, harusOk: true, hasil: samarId };
    const bayar = (n: number, x: Record<string, unknown>) => ({ laporan_id: L2, request_id: RQ(n), aksi: "bayar", penerima_key: "transfer:1", hak_snapshot: HAK, jumlah: 400000, tanggal: "2026-12-30", metode: "tunai", alasan: "transfer bulan ini", ...x });
    await banding("bayar", "finance", ...kl(bayar(1, {})), ok);
    await banding("bayar pembulatan", "owner", ...kl(bayar(2, { jumlah: "400001", pembulatan: 1 })), ok);
    await banding("bayar edit", "finance", ...kl(bayar(3, { id: P1, versi: 1, jumlah: 200000 })), ok);
    await banding("batal bayar", "adminpusat", ...kl({ laporan_id: L2, request_id: RQ(4), aksi: "batal_bayar", id: P1, versi: 1, alasan: "salah catat" }), ok);
    await banding("bayar lebih", "finance", ...kl(bayar(5, { jumlah: 900001 })), fx);
    await banding("bayar hak beda", "finance", ...kl(bayar(5, { hak_snapshot: { ...HAK, jumlah: 1 } })), fx);
    await banding("bayar transfer tanpa bukti", "finance", ...kl(bayar(5, { metode: "transfer" })), fx);
    await banding("bayar bukti asing", "finance", ...kl(bayar(5, { metode: "transfer", bukti: `${L2}/x.png` })), fx);
    await banding("bayar tanggal depan", "finance", ...kl(bayar(5, { tanggal: "2099-01-01" })), fx);
    await banding("bayar mitra", "mitra2", ...kl(bayar(5, {})), fx);
    await banding("bayar versi lama", "finance", ...kl(bayar(5, { id: P1, versi: 2 })), fx);
    await banding("idempoten", "finance", ...kl(dulu), { ...fx, harusOk: true });
    await banding("idempoten beda", "finance", ...kl({ ...dulu, alasan: "baru" }), fx);
    const meet = (n: number, x: Record<string, unknown>) => ({ laporan_id: L2, request_id: RQ(n), aksi: "meeting", judul: "  Rapat bulanan ", agenda: "Bahas laporan", jenis: "online", waktu: "2027-01-31T10:00:00+07:00", durasi: 60, lokasi: "https://meet.uji/r", peserta: [id.mitra2], alasan: "rutin", ...x });
    await banding("meeting ulang", "finance", ...kl(meet(10, { ulang: 2 })), ok);
    await banding("meeting mitra", "mitra2", ...kl(meet(11, { peserta: [id.finance], jenis: "tatap_muka", lokasi: "Outlet" })), ok);
    await banding("meeting http", "finance", ...kl(meet(12, { lokasi: "http://x" })), fx);
    await banding("meeting tanpa mitra", "finance", ...kl(meet(12, { peserta: [id.owner] })), fx);
    await banding("meeting lampau", "finance", ...kl(meet(12, { waktu: "2026-01-01T10:00:00Z" })), fx);
    await banding("jadwal ulang", "mitra2", ...kl(meet(13, { aksi: "jadwal", id: M1, versi: 1, peserta: [id.finance], waktu: "2027-03-02T09:00:00+07:00" })), ok);
    await banding("setuju", "finance", ...kl({ laporan_id: L2, request_id: RQ(14), aksi: "setuju", id: M1, versi: 1, alasan: "oke" }), ok);
    await banding("setuju pengusul", "mitra2", ...kl({ laporan_id: L2, request_id: RQ(14), aksi: "setuju", id: M1, versi: 1, alasan: "oke" }), fx);
    await banding("notulen", "finance", ...kl({ laporan_id: L2, request_id: RQ(15), aksi: "notulen", id: M2, versi: 2, alasan: "catat", notulen: "  Hasil rapat ", tindak_lanjut: "Kirim data" }), ok);
    await banding("notulen belum", "finance", ...kl({ laporan_id: L2, request_id: RQ(15), aksi: "notulen", id: M1, versi: 1, alasan: "catat", notulen: "x y z" }), fx);
    await banding("batal meeting", "mitra2", ...kl({ laporan_id: L2, request_id: RQ(16), aksi: "batal_meeting", id: M1, versi: 1, alasan: "berhalangan" }), ok);
    await banding("aksi asing", "finance", ...kl({ laporan_id: L2, request_id: RQ(17), aksi: "lain", alasan: "abc" }), fx);
    await banding("alasan pendek", "finance", ...kl({ laporan_id: L2, request_id: RQ(17), aksi: "bayar", alasan: " a " }), fx);
    await banding("laporan tertutup", "mitra", ...kl({ laporan_id: L1, request_id: RQ(17), aksi: "meeting", alasan: "abc" }), fx);
  });
});
