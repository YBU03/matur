// Uji pembanding M5a-2: pengaturan SDM, status staf, terbit jadwal, daftar staf/jadwal, retensi foto.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000006${String(n).padStart(2, "0")}`;
const hariWib = (n = 0) => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => {
      for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/\bstorage\.objects\b/g, "storage__objects").replace(/\bretensi_absen_internal\.pengaturan\b/g, "retensi_absen_internal__pengaturan"));
    },
  };
}

d("M5a-2: jadwal & pengaturan SDM (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;

  it("pengaturan & status & terbit", { timeout: T }, async () => {
    const { banding, id, o1, o2 } = u;
    const h = hariWib(), h1 = hariWib(1), h2 = hariWib(2), h9 = hariWib(9);
    const fx = fixture([
      `insert into shift_outlet(id, outlet_id, nama, jam_mulai, jam_selesai) values ('${ID(1)}', '${o1}', 'Uji Pagi', '07:00', '15:00'), ('${ID(2)}', '${o1}', 'Uji Sore', '15:00', '23:00'), ('${ID(3)}', '${o2}', 'Uji O2', '08:00', '16:00')`,
      `insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, status, posisi) values ('${ID(10)}', '${o1}', '${ID(1)}', '${id.kasir1}', '${h1}', 'draft', 'Bar'),
        ('${ID(11)}', '${o1}', '${ID(2)}', '${id.kasir1}', '${h2}', 'draft', null), ('${ID(12)}', '${o1}', '${ID(1)}', '${id.barista1}', '${h2}', 'draft', 'Kitchen'),
        ('${ID(13)}', '${o1}', '${ID(1)}', '${id.barista1}', '${h9}', 'draft', null), ('${ID(14)}', '${o1}', '${ID(2)}', '${id.barista1}', '${h}', 'terbit', 'Bar'),
        ('${ID(15)}', '${o1}', '${ID(1)}', '${id.kasir1}', '${h}', 'terbit', null), ('${ID(16)}', '${o2}', '${ID(3)}', '${id.kasir2}', '${h}', 'terbit', null)`,
    ]);
    const ok = { ...fx, harusOk: true };
    const sdm = (t: number | null, j: number | null, i: number | null, l: boolean | null) => rpc("atur_sdm", { p_toleransi: t, p_jatah: j, p_izin_min: i, p_libur_dibuka: l }, { p_toleransi: "int", p_jatah: "int", p_izin_min: "int" });
    await banding("sdm", "hrd", ...sdm(10, 2, 4, true), ok);
    await banding("sdm salah", "owner", ...sdm(200, 2, 4, false), fx);
    await banding("sdm admin", "adminpusat", ...sdm(10, 2, 4, true), fx);
    const st = (uid: unknown, s: string) => rpc("atur_status_staf", { p_uid: uid, p_status: s }, { p_uid: "uuid" });
    await banding("status nonaktif", "hrd", ...st(id.barista1, "nonaktif"), ok);
    await banding("status gudang", "gudang", ...st(id.kasir1, "nonaktif"), ok);
    await banding("status spv", "hrd", ...st(id.spv, "nonaktif"), fx);
    await banding("status salah", "hrd", ...st(id.kasir1, "hapus"), fx);
    await banding("status owner", "owner", ...st(id.kasir1, "nonaktif"), fx);
    const tb = (o: string, a: string, b: string) => rpc("terbitkan_jadwal", { p_outlet: o, p_dari: a, p_sampai: b }, { p_outlet: "uuid", p_dari: "date", p_sampai: "date" });
    await banding("terbit", "hrd", ...tb(o1, h, hariWib(7)), ok);
    await banding("terbit spv", "spv", ...tb(o1, h, h9), ok);
    await banding("terbit kosong", "hrd", ...tb(o2, h, h9), ok);
    await banding("terbit kasir", "kasir1", ...tb(o1, h, h9), fx);
    const sj = (o: string) => [`select coalesce(json_agg(x), '[]') from (select * from staf_jadwal(${lit(o)}::uuid)) x`, (k: Konteks) => R.panggilRpc(k, "staf_jadwal", { p_outlet: o })] as const;
    await banding("staf jadwal hrd", "hrd", ...sj(o1), { ...fx, harusOk: true });
    await banding("staf jadwal spv", "spv", ...sj(o2), { ...fx, harusOk: true });
    await banding("staf jadwal kasir", "kasir2", ...sj(o1), { ...fx, harusOk: true });
    const ids = [`select coalesce(json_agg(x order by x), '[]') from id_staf_outlet() x`, async (k: Konteks) => ((await R.panggilRpc(k, "id_staf_outlet", {})) as string[]).sort()] as const;
    await banding("id staf hrd", "hrd", ...ids, { harusOk: true });
    await banding("id staf owner", "owner", ...ids, { harusOk: true });
    await banding("id staf kasir", "kasir1", ...ids, { harusOk: true });
    const mk = ["select jadwal_marketing_hari_ini()", (k: Konteks) => R.panggilRpc(k, "jadwal_marketing_hari_ini", {})] as const;
    await banding("marketing", "marketing", ...mk, { ...fx, harusOk: true });
    await banding("marketing owner", "owner", ...mk, { ...fx, harusOk: true });
    await banding("marketing kasir", "kasir1", ...mk, fx);
    const mm = (a: string | null) => rpc("jadwal_mitra_mingguan", { p_awal: a }, { p_awal: "date" });
    const fxm = fixture([...[
      `insert into shift_outlet(id, outlet_id, nama, jam_mulai, jam_selesai) values ('${ID(1)}', '${o1}', 'Uji Pagi', '07:00', '15:00'), ('${ID(2)}', '${o1}', 'Uji Sore', '15:00', '23:00')`,
      `insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, status) values ('${ID(14)}', '${o1}', '${ID(2)}', '${id.barista1}', '${h}', 'terbit'), ('${ID(15)}', '${o1}', '${ID(1)}', '${id.kasir1}', '${h}', 'terbit')`,
      `insert into absensi(id, outlet_id, pengguna_id, jadwal_id, tanggal, masuk_at, masuk_foto, status, telat_menit) values ('${ID(20)}', '${o1}', '${id.kasir1}', '${ID(15)}', '${h}', '${new Date(Date.now() - 2 * 36e5).toISOString().replace("T", " ").replace("Z", "")}', 'k.jpg', 'telat', 12)`,
      `insert into pengajuan_izin(id, outlet_id, pengguna_id, jenis, tanggal, alasan, status) values ('${ID(21)}', '${o1}', '${id.spv}', 'sakit', '${h}', 'flu', 'disetujui')`,
      `update penugasan set outlet_id = '${o1}' where pengguna_id = '${id.mitra2}' and peran = 'mitra'`,
    ]]);
    await banding("mitra jadwal", "mitra", ...mm(h), { ...fxm, harusOk: true });
    await banding("mitra2 jadwal", "mitra2", ...mm(null), { ...fxm, harusOk: true });
    await banding("mitra jadwal minggu lalu", "mitra", ...mm("2026-12-21"), { ...fxm, harusOk: true });
    await banding("jadwal owner", "owner", ...mm(h), { ...fxm, harusOk: true });
    const ko = ["select karyawan_outlet_saya()", (k: Konteks) => R.panggilRpc(k, "karyawan_outlet_saya", {})] as const;
    await banding("karyawan mitra", "mitra", ...ko, { harusOk: true });
    await banding("karyawan mitra2", "mitra2", ...ko, { harusOk: true });
    await banding("karyawan hrd", "hrd", ...ko, { harusOk: true });
  });

  it("retensi foto absen", { timeout: T }, async () => {
    const { banding, id, o1 } = u;
    const h = hariWib();
    const fx = fixture([
      `insert into storage.objects(bucket_id, name, owner, created_at, metadata) values ('absensi', '${id.kasir1}/a1.jpg', '${id.kasir1}', '2026-12-20 03:00:00', '{"size": 1200}'),
        ('absensi', '${id.kasir1}/a2.jpg', '${id.kasir1}', '2026-12-21 18:00:00', '{"size": 800}'), ('absensi', 'lama/x.jpg', null, '2026-10-01 01:00:00', '{"size": 99}'), ('profil', 'p.jpg', null, '2026-12-20 03:00:00', null)`,
      `insert into absensi(id, outlet_id, pengguna_id, tanggal, masuk_at, masuk_foto, status, telat_menit) values ('${ID(30)}', '${o1}', '${id.kasir1}', '2026-12-20', '2026-12-20 03:00:00', '${id.kasir1}/a1.jpg', 'tanpa_jadwal', 0)`,
      `insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_baru, waktu) values ('${id.owner}', 'hapus_foto_absen', 'storage.absensi', 'x', '{"status":"selesai","jumlah":3,"otomatis":false}', '2026-12-22 01:00:00')`,
    ]);
    const df = (a: string, b: string) => rpc("daftar_foto_absen_hapus", { d: a, a: b }, { d: "date", a: "date" });
    await banding("daftar foto", "owner", ...df("2026-12-20", h), { ...fx, harusOk: true });
    await banding("daftar foto sempit", "adminpusat", ...df("2026-12-22", "2026-12-22"), { ...fx, harusOk: true });
    await banding("daftar foto terbalik", "owner", ...df("2026-12-22", "2026-12-20"), fx);
    await banding("daftar foto hrd", "hrd", ...df("2026-12-20", h), fx);
    const pr = (x: Record<string, unknown>) => rpc("pengaturan_retensi_foto", x, { p_hari: "int", p_versi: "int" });
    await banding("retensi baca", "owner", ...pr({}), { ...fx, harusOk: true });
    await banding("retensi pratinjau", "owner", ...pr({ p_hari: 7, p_jadwal: "akhir_bulan" }), { ...fx, harusOk: true });
    await banding("retensi simpan", "adminpusat", ...pr({ p_hari: 7, p_jadwal: "akhir_bulan", p_versi: 1, p_simpan: true }), { ...fx, harusOk: true });
    await banding("retensi versi lama", "owner", ...pr({ p_hari: 7, p_versi: 9, p_simpan: true }), fx);
    await banding("retensi salah", "owner", ...pr({ p_hari: 14 }), fx);
    await banding("retensi kasir", "kasir1", ...pr({}), fx);
  });
});
