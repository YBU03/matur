// Uji pembanding M5a: absensi, izin, tukar shift, jatah libur.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000005${String(n).padStart(2, "0")}`;
const SX = ID(1), SY = ID(2), SZ = ID(3);
const J = (n: number) => ID(10 + n);
const IZ = (n: number) => ID(30 + n);
const TK = (n: number) => ID(40 + n);
const AB = (n: number) => ID(50 + n);

/** tanggal & jam WIB, digeser `menit` dari sekarang */
function wib(menit: number) {
  const x = new Date(Date.now() + 7 * 36e5 + menit * 60000);
  return { tgl: x.toISOString().slice(0, 10), jam: x.toISOString().slice(11, 16) + ":00" };
}
const tambahHari = (t: string, n: number) => new Date(Date.parse(t + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => {
      for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/\bstorage\.objects\b/g, "storage__objects"));
    },
  };
}

d("M5a: HRD (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;

  it("absen_karyawan", { timeout: T }, async () => {
    const { banding, id, o1 } = u;
    const tepat = wib(-1), telat = wib(-90), selesaiTepat = wib(360), selesaiTelat = wib(270);
    const f1 = `${id.kasir1}/absen-1.jpg`, f2 = `${id.barista1}/absen-2.jpg`, f3 = `${id.spv}/absen-3.jpg`, lama = `${id.kasir1}/lama.jpg`;
    const fx = fixture([
      `update outlet set absen_lat = -7.4, absen_lng = 109.36, absen_radius_meter = 100 where id = '${o1}'`,
      `insert into shift_outlet(id, outlet_id, nama, jam_mulai, jam_selesai) values ('${SX}', '${o1}', 'Uji Pagi', '${tepat.jam}', '${selesaiTepat.jam}'), ('${SY}', '${o1}', 'Uji Telat', '${telat.jam}', '${selesaiTelat.jam}')`,
      `insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, status) values ('${J(1)}', '${o1}', '${SX}', '${id.kasir1}', '${tepat.tgl}', 'terbit'), ('${J(2)}', '${o1}', '${SY}', '${id.barista1}', '${telat.tgl}', 'terbit')`,
      `insert into storage.objects(bucket_id, name, owner) values ('absensi', '${f1}', '${id.kasir1}'), ('absensi', '${f2}', '${id.barista1}'), ('absensi', '${f3}', '${id.spv}')`,
      `insert into storage.objects(bucket_id, name, owner, created_at) values ('absensi', '${lama}', '${id.kasir1}', '2026-01-01 00:00:00')`,
      `insert into absensi(id, outlet_id, pengguna_id, tanggal, masuk_at, masuk_foto, status, telat_menit) values ('${AB(1)}', '${o1}', '${id.spv}', '${tepat.tgl}', '${new Date(Date.now() - 3 * 36e5).toISOString().replace("T", " ").replace("Z", "")}', 'x/y.jpg', 'tanpa_jadwal', 0)`,
    ]);
    const absen = (jenis: string, foto: string, x: Record<string, unknown> = {}) => rpc("absen_karyawan", { p_outlet: o1, p_jenis: jenis, p_foto: foto, p_lat: -7.4003, p_lng: 109.3601, p_akurasi: 15, p_catatan: "  hadir  ", p_client: ID(90), ...x },
      { p_outlet: "uuid", p_lat: "float8", p_lng: "float8", p_akurasi: "real", p_client: "uuid" });
    const ok = { ...fx, harusOk: true, hasil: samarId };
    await banding("masuk tepat", "kasir1", ...absen("masuk", f1), ok);
    await banding("masuk telat", "barista1", ...absen("masuk", f2), ok);
    await banding("pulang", "spv", ...absen("pulang", f3), ok);
    await banding("masuk spv sudah", "spv", ...absen("masuk", f3), fx);
    await banding("foto lama", "kasir1", ...absen("masuk", lama), fx);
    await banding("foto orang lain", "kasir1", ...absen("masuk", f2), fx);
    await banding("luar radius", "kasir1", ...absen("masuk", f1, { p_lat: -7.5 }), fx);
    await banding("akurasi buruk", "kasir1", ...absen("masuk", f1, { p_akurasi: 500 }), fx);
    await banding("jenis salah", "kasir1", ...absen("istirahat", f1), fx);
    await banding("pulang tanpa masuk", "kasir1", ...absen("pulang", f1), fx);
    await banding("bukan outlet", "kasir2", ...absen("masuk", f1), fx);
  });

  it("izin, tukar, jatah", { timeout: T }, async () => {
    const { banding, id, o1, o2 } = u;
    const hari = wib(0).tgl, d5 = tambahHari(hari, 5), d6 = tambahHari(hari, 6), d1 = tambahHari(hari, 1), dm1 = tambahHari(hari, -1);
    const fx = fixture([
      `update perusahaan set libur_mingguan_dibuka = true`,
      `insert into shift_outlet(id, outlet_id, nama, jam_mulai, jam_selesai) values ('${SZ}', '${o1}', 'Uji Siang', '13:00', '21:00')`,
      `insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, status) values ('${J(3)}', '${o1}', '${SZ}', '${id.kasir1}', '${d5}', 'terbit'), ('${J(4)}', '${o1}', '${SZ}', '${id.barista1}', '${d6}', 'terbit'),
        ('${J(5)}', '${o1}', '${SZ}', '${id.kasir1}', '${d6}', 'terbit'), ('${J(6)}', '${o1}', '${SZ}', '${id.barista1}', '${tambahHari(hari, 7)}', 'draft'), ('${J(7)}', '${o1}', '${SZ}', '${id.barista1}', '${hari}', 'terbit')`,
      `insert into pengajuan_izin(id, outlet_id, pengguna_id, jenis, tanggal, alasan, status) values ('${IZ(1)}', '${o1}', '${id.kasir1}', 'izin', '${d6}', 'acara', 'menunggu'), ('${IZ(2)}', '${o1}', '${id.barista1}', 'sakit', '${hari}', 'demam', 'disetujui')`,
      `insert into tukar_shift(id, outlet_id, pengaju_id, jadwal_pengaju, rekan_id, jadwal_rekan, status) values ('${TK(1)}', '${o1}', '${id.kasir1}', '${J(5)}', '${id.barista1}', '${J(4)}', 'menunggu_rekan'), ('${TK(2)}', '${o1}', '${id.kasir1}', '${J(3)}', '${id.barista1}', '${J(7)}', 'menunggu_atasan')`,
    ]);
    const ok = { ...fx, harusOk: true, hasil: samarId };
    const iz = (x: Record<string, unknown>) => rpc("ajukan_izin", { p_outlet: o1, p_jenis: "izin", p_tanggal: d5, p_alasan: " keluarga ", ...x }, { p_outlet: "uuid", p_tanggal: "date", p_pengguna: "uuid" });
    await banding("izin H-5", "kasir1", ...iz({}), ok);
    await banding("izin terlalu cepat", "kasir1", ...iz({ p_tanggal: d1 }), fx);
    await banding("libur", "barista1", ...iz({ p_jenis: "libur", p_tanggal: d1, p_alasan: null }), ok);
    await banding("libur jatah penuh", "barista1", ...iz({ p_jenis: "libur", p_tanggal: d1, p_alasan: null }), { ...fx, pg: fx.pg + `;\nupdate pengguna set jatah_libur = 0 where id = '${id.barista1}'`,
      my: async (c) => { await fx.my(c); await c.query(`update pengguna set jatah_libur = 0 where id = '${id.barista1}'`); } });
    await banding("sakit tanpa alasan", "kasir1", ...iz({ p_jenis: "sakit", p_tanggal: hari, p_alasan: "  " }), fx);
    await banding("sakit lewat", "kasir1", ...iz({ p_jenis: "sakit", p_tanggal: dm1 }), fx);
    await banding("dobel tanggal", "kasir1", ...iz({ p_tanggal: d6 }), fx);
    await banding("jenis salah", "kasir1", ...iz({ p_jenis: "cuti" }), fx);
    await banding("atasan setuju langsung", "hrd", ...iz({ p_pengguna: id.barista1, p_tanggal: d6, p_jenis: "libur" }), ok);
    await banding("atasan staf lain outlet", "hrd", ...iz({ p_pengguna: id.kasir2 }), fx);
    await banding("bukan outlet", "kasir2", ...iz({}), fx);
    const pi = (p: string, s: boolean, al: string | null) => rpc("putus_izin", { p_id: p, p_setuju: s, p_alasan: al }, { p_id: "uuid" });
    await banding("putus setuju", "spv", ...pi(IZ(1), true, null), ok);
    await banding("putus tolak", "hrd", ...pi(IZ(1), false, " tidak bisa "), ok);
    await banding("putus tolak tanpa alasan", "hrd", ...pi(IZ(1), false, ""), fx);
    await banding("putus sudah", "hrd", ...pi(IZ(2), true, null), fx);
    await banding("putus kasir", "kasir1", ...pi(IZ(1), true, null), fx);
    await banding("batal izin", "kasir1", ...rpc("batal_izin", { p_id: IZ(1) }, { p_id: "uuid" }), ok);
    await banding("batal izin orang lain", "barista1", ...rpc("batal_izin", { p_id: IZ(1) }, { p_id: "uuid" }), fx);
    await banding("batal atasan", "hrd", ...rpc("batal_izin_atasan", { p_id: IZ(2) }, { p_id: "uuid" }), ok);
    await banding("batal atasan kasir", "kasir1", ...rpc("batal_izin_atasan", { p_id: IZ(2) }, { p_id: "uuid" }), fx);
    const tk = (a: string, b: string) => rpc("ajukan_tukar", { p_jadwal_saya: a, p_jadwal_rekan: b, p_alasan: " bentrok " }, { p_jadwal_saya: "uuid", p_jadwal_rekan: "uuid" });
    await banding("ajukan tukar", "barista1", ...tk(J(4), J(3)), { ...ok, pg: fx.pg + `;\ndelete from tukar_shift`, my: async (c) => { await fx.my(c); await c.query("delete from tukar_shift"); } });
    await banding("tukar sedang diajukan", "barista1", ...tk(J(4), J(3)), fx);
    await banding("tukar draft", "kasir1", ...tk(J(3), J(6)), fx);
    await banding("tukar hari ini", "barista1", ...tk(J(7), J(3)), fx);
    await banding("tukar milik orang", "kasir1", ...tk(J(4), J(3)), fx);
    await banding("jawab terima", "barista1", ...rpc("jawab_tukar", { p_id: TK(1), p_terima: true }, { p_id: "uuid" }), ok);
    await banding("jawab tolak", "barista1", ...rpc("jawab_tukar", { p_id: TK(1), p_terima: false }, { p_id: "uuid" }), ok);
    await banding("jawab bukan rekan", "kasir1", ...rpc("jawab_tukar", { p_id: TK(1), p_terima: true }, { p_id: "uuid" }), fx);
    await banding("batal tukar", "kasir1", ...rpc("batal_tukar", { p_id: TK(2) }, { p_id: "uuid" }), ok);
    await banding("batal tukar bukan", "barista1", ...rpc("batal_tukar", { p_id: TK(2) }, { p_id: "uuid" }), fx);
    const pt = (s: boolean, al: string | null) => rpc("putus_tukar", { p_id: TK(2), p_setuju: s, p_alasan: al }, { p_id: "uuid" });
    await banding("putus tukar setuju", "hrd", ...pt(true, null), ok);
    await banding("putus tukar tolak", "spv", ...pt(false, "jadwal padat"), ok);
    await banding("putus tukar tanpa alasan", "spv", ...pt(false, null), fx);
    await banding("putus tukar belum diterima", "hrd", ...rpc("putus_tukar", { p_id: TK(1), p_setuju: true, p_alasan: null }, { p_id: "uuid" }), fx);
    const jl = (uid: string, o: string, n: number | null) => rpc("atur_jatah_libur", { p_uid: uid, p_outlet: o, p_jatah: n }, { p_uid: "uuid", p_outlet: "uuid", p_jatah: "int" });
    await banding("jatah", "hrd", ...jl(id.kasir1, o1, 2), ok);
    await banding("jatah null", "spv", ...jl(id.kasir1, o1, null), ok);
    await banding("jatah 7", "hrd", ...jl(id.kasir1, o1, 7), fx);
    await banding("jatah outlet salah", "hrd", ...jl(id.kasir1, o2, 1), fx);
    await banding("jatah kasir", "kasir1", ...jl(id.kasir1, o1, 1), fx);
  });

  it("edit_absensi", { timeout: T }, async () => {
    const { banding, id, o1 } = u;
    const fx = fixture([
      `insert into shift_outlet(id, outlet_id, nama, jam_mulai, jam_selesai) values ('${SZ}', '${o1}', 'Uji Siang', '13:00', '21:00')`,
      `insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, status) values ('${J(8)}', '${o1}', '${SZ}', '${id.kasir1}', '2026-12-20', 'terbit')`,
      `insert into absensi(id, outlet_id, pengguna_id, jadwal_id, tanggal, masuk_at, masuk_foto, status, telat_menit) values ('${AB(2)}', '${o1}', '${id.kasir1}', '${J(8)}', '2026-12-20', '2026-12-20 06:02:00', 'a.jpg', 'tepat', 0),
        ('${AB(3)}', '${o1}', '${id.barista1}', null, '2026-12-21', '2026-12-21 01:00:00', 'b.jpg', 'tanpa_jadwal', 0)`,
    ]);
    const ok = { ...fx, harusOk: true };
    const ed = (x: Record<string, unknown>) => rpc("edit_absensi", { p_id: AB(2), p_masuk: "2026-12-20 13:20:00+07", p_pulang: "2026-12-20 21:05:00+07", p_catatan: " koreksi ", p_alasan: " lupa absen ", ...x },
      { p_id: "uuid", p_masuk: "timestamptz", p_pulang: "timestamptz" });
    await banding("edit telat", "hrd", ...ed({}), ok);
    await banding("edit tepat", "spv", ...ed({ p_masuk: "2026-12-20T06:03:00Z" }), ok);
    await banding("edit tanpa jadwal", "hrd", ...ed({ p_id: AB(3), p_masuk: "2026-12-21 08:00:00+07", p_pulang: null }), ok);
    await banding("hapus", "hrd", ...rpc("edit_absensi", { p_id: AB(3), p_masuk: null, p_pulang: null, p_catatan: null, p_alasan: "salah orang", p_hapus: true }, { p_id: "uuid", p_masuk: "timestamptz", p_pulang: "timestamptz" }), ok);
    await banding("alasan pendek", "hrd", ...ed({ p_alasan: "a" }), fx);
    await banding("pulang sebelum masuk", "hrd", ...ed({ p_pulang: "2026-12-20 10:00:00+07" }), fx);
    await banding("tanggal salah", "hrd", ...ed({ p_masuk: "2026-12-25 10:00:00+07", p_pulang: null }), fx);
    await banding("gaji final", "hrd", ...ed({}), { ...fx, pg: fx.pg + `;\ninsert into penggajian(mode, outlet_id, periode, status) values ('asli', '${o1}', '2026-12-01', 'final')`,
      my: async (c) => { await fx.my(c); await c.query(`insert into penggajian(mode, outlet_id, periode, status) values ('asli', '${o1}', '2026-12-01', 'final')`); } });
    await banding("kasir", "kasir1", ...ed({}), fx);
  });
});
