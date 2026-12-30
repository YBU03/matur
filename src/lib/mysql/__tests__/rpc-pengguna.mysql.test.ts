// Uji pembanding M1: RPC pengguna, profil & PIN. PG (salinan lokal = definisi produksi) vs port MySQL.
// Setiap skenario: hasil/galat sama DAN selisih seluruh tabel (baris baru/ubah/hapus) sama. Semua di-ROLLBACK.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RowDataPacket } from "mysql2/promise";
import bcrypt from "bcryptjs";
import { hasilNormal, jalankanMy, jalankanPg } from "./banding-tulis";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
process.env.MYSQL_SSL ??= "sandbox";
process.env.MATOER_KUNCI_RAHASIA ??= Buffer.alloc(32, 7).toString("base64"); // kunci uji, bukan produksi

const lit = (v: unknown) => (v == null ? "null" : typeof v === "object" ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : typeof v === "boolean" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

d("M1: RPC pengguna/profil/PIN (PG vs MySQL)", async () => {
  const db = await import("../db");
  const P = await import("../rpc/pengguna");
  const R = await import("../rpc/index");
  const id: Record<string, string> = {};
  let outlet1 = "", outlet2 = "", karyawanTanpa = "", penugasanKasir2 = "";
  const ABAIKAN = ["akun.encrypted_password", "matur_internal__pos_pin.pin_hash", "matur_internal__pos_pin.secret_id"];

  beforeAll(async () => {
    db.ambilPool(URL_UJI);
    const p = db.ambilPool();
    const [u] = await p.query<RowDataPacket[]>("SELECT id, email FROM pengguna");
    for (const r of u) id[String(r.email).split("@")[0]] = r.id;
    const [o] = await p.query<RowDataPacket[]>("SELECT id, nama FROM outlet ORDER BY nama");
    outlet1 = o.find((x) => x.nama === "Ruma Kopiaksa")!.id; outlet2 = o.find((x) => x.nama === "Ruma Outlet 2")!.id;
    karyawanTanpa = ((await p.query<RowDataPacket[]>("SELECT id FROM karyawan WHERE deleted_at IS NULL ORDER BY id LIMIT 1"))[0][0].id) as string;
    penugasanKasir2 = ((await p.query<RowDataPacket[]>("SELECT id FROM penugasan WHERE pengguna_id = ?", [id.kasir2]))[0][0].id) as string;
  });
  afterAll(async () => { await db.tutupPool(); });

  /** Bandingkan satu panggilan: `pgSql` = ekspresi SELECT di PG, `my` = port. */
  async function banding(nama: string, siapa: string | null, pgSql: string, my: (k: Konteks) => Promise<unknown>, opsi: { urutkanHasil?: boolean } = {}) {
    const uid = siapa ? id[siapa] : null;
    const mulai = Date.now();
    const a = jalankanPg(uid, pgSql, { mulai, abaikanKolom: ABAIKAN });
    // Hak EXECUTE diperiksa dispatcher (panggilRpc) sebelum port dipanggil.
    const fn = pgSql.match(/^select (?:coalesce\(json_agg\(x\), '\[\]'\) from )?(\w+)\(/)![1];
    const b = await db.denganPengguna(uid, (c) => jalankanMy(c, async () => {
      if (!R.bolehEksekusi(fn, uid)) throw new Error(`permission denied for function ${fn}`);
      return my({ c, uid });
    }, { mulai, abaikanKolom: ABAIKAN }));
    expect(b.galat, `${nama}: galat`).toBe(a.galat);
    let ha = hasilNormal(a.hasil, mulai), hb = hasilNormal(b.hasil, mulai);
    if (ha === "" && hb === null) hb = ""; // fungsi RETURNS void: psql menampilkan teks kosong
    if (opsi.urutkanHasil && Array.isArray(ha) && Array.isArray(hb)) { ha = [...ha].map((x) => JSON.stringify(x)).sort(); hb = [...hb].map((x) => JSON.stringify(x)).sort(); }
    expect(hb, `${nama}: hasil`).toEqual(ha);
    for (const j of ["baru", "ubah", "hapus"] as const) expect(b.selisih[j].join("\n"), `${nama}: selisih ${j}`).toBe(a.selisih[j].join("\n"));
    return { a, b };
  }
  const tabel = (fn: string) => `select coalesce(json_agg(x), '[]') from ${fn} x`;

  it("akun_tanpa_karyawan / info_akun_karyawan / daftar_profil_karyawan (baca)", { timeout: 120000 }, async () => {
    for (const s of ["owner", "hrd", "kasir1", "adminpusat"]) {
      await banding(`akun_tanpa_karyawan ${s}`, s, tabel("akun_tanpa_karyawan()"), (k) => P.akunTanpaKaryawan(k));
      await banding(`info_akun_karyawan ${s}`, s, tabel("info_akun_karyawan()"), (k) => P.infoAkunKaryawan(k), { urutkanHasil: true });
      await banding(`daftar_profil_karyawan ${s}`, s, "select daftar_profil_karyawan()", (k) => P.daftarProfilKaryawan(k));
    }
  });

  it("ubah_profil", { timeout: 120000 }, async () => {
    await banding("valid", "kasir1", `select ubah_profil(${lit("  Kasir “Satu” 🍵 ")}, ${lit("0812-3456 7890 ext")})`, (k) => P.ubahProfil(k, { p_nama: "  Kasir “Satu” 🍵 ", p_hp: "0812-3456 7890 ext" }));
    await banding("nama pendek", "kasir1", `select ubah_profil('A', null)`, (k) => P.ubahProfil(k, { p_nama: "A", p_hp: null }));
    await banding("nonaktif", "nonaktif", `select ubah_profil('Nama Baru', '')`, (k) => P.ubahProfil(k, { p_nama: "Nama Baru", p_hp: "" }));
    await banding("tamu", null, `select ubah_profil('Nama Baru', '')`, (k) => P.ubahProfil(k, { p_nama: "Nama Baru", p_hp: "" }));
  });

  it("simpan_profil_karyawan", { timeout: 120000 }, async () => {
    const p = { jenis_kelamin: "L", tempat_lahir: "  Purwokerto ", tgl_lahir: "2000-02-29", alamat_ktp: "Jl. A", alamat_domisili: "", maps_url: " https://maps.example/x ", darurat_nama: "Ibu", darurat_hubungan: "Ibu", darurat_hp: "0812", no_hp: " 0899 " };
    await banding("valid", "kasir1", `select simpan_profil_karyawan(${lit(p)})`, (k) => P.simpanProfilKaryawan(k, { p }));
    await banding("profil baru (barista)", "barista1", `select simpan_profil_karyawan(${lit({ tempat_lahir: "X" })})`, (k) => P.simpanProfilKaryawan(k, { p: { tempat_lahir: "X" } }));
    await banding("foto milik orang lain", "kasir1", `select simpan_profil_karyawan(${lit({ foto_path: "orang-lain/a.jpg" })})`, (k) => P.simpanProfilKaryawan(k, { p: { foto_path: "orang-lain/a.jpg" } }));
    await banding("tamu", null, `select simpan_profil_karyawan('{}'::jsonb)`, (k) => P.simpanProfilKaryawan(k, { p: {} }));
  });

  it("edit_profil_admin", { timeout: 120000 }, async () => {
    const [[u]] = await db.ambilPool().query<RowDataPacket[]>("SELECT nama, no_hp FROM pengguna WHERE id = ?", [id.kasir1]);
    const sebelum = { nama: u.nama, no_hp: u.no_hp };
    const p = { nama: " Kasir Edit ", no_hp: " 0811 ", alamat_ktp: " KTP ", alamat_domisili: "" };
    await banding("owner valid", "owner", `select edit_profil_admin(${lit(id.kasir1)}, ${lit(sebelum)}, ${lit(p)})`, (k) => P.editProfilAdmin(k, { uid: id.kasir1, sebelum, p }));
    await banding("sebelum basi", "owner", `select edit_profil_admin(${lit(id.kasir1)}, ${lit({ nama: "x", no_hp: null })}, ${lit(p)})`, (k) => P.editProfilAdmin(k, { uid: id.kasir1, sebelum: { nama: "x", no_hp: null }, p }));
    await banding("kasir tidak boleh", "kasir2", `select edit_profil_admin(${lit(id.kasir1)}, ${lit(sebelum)}, ${lit(p)})`, (k) => P.editProfilAdmin(k, { uid: id.kasir1, sebelum, p }));
    await banding("admin pusat edit owner", "adminpusat", `select edit_profil_admin(${lit(id.owner)}, ${lit(sebelum)}, ${lit(p)})`, (k) => P.editProfilAdmin(k, { uid: id.owner, sebelum, p }));
  });

  it("setujui_staf", { timeout: 120000 }, async () => {
    await banding("hrd setujui", "hrd", `select setujui_staf(${lit(id.menunggu)}, 'kasir', ${lit(outlet1)})`, (k) => P.setujuiStaf(k, { p_uid: id.menunggu, p_peran: "kasir", p_outlet: outlet1 }));
    await banding("peran spv", "hrd", `select setujui_staf(${lit(id.menunggu)}, 'spv', ${lit(outlet1)})`, (k) => P.setujuiStaf(k, { p_uid: id.menunggu, p_peran: "spv", p_outlet: outlet1 }));
    await banding("kasir tidak boleh", "kasir1", `select setujui_staf(${lit(id.menunggu)}, 'kasir', ${lit(outlet1)})`, (k) => P.setujuiStaf(k, { p_uid: id.menunggu, p_peran: "kasir", p_outlet: outlet1 }));
    await banding("sudah aktif", "hrd", `select setujui_staf(${lit(id.kasir2)}, 'barista', ${lit(outlet2)})`, (k) => P.setujuiStaf(k, { p_uid: id.kasir2, p_peran: "barista", p_outlet: outlet2 }));
  });

  it("atur_void_pin", { timeout: 120000 }, async () => {
    await banding("owner aktifkan", "owner", `select atur_void_pin(${lit(outlet1)}, true)`, (k) => P.aturVoidPin(k, { p_outlet: outlet1, p_aktif: true }));
    await banding("hrd null", "hrd", `select atur_void_pin(${lit(outlet2)}, null)`, (k) => P.aturVoidPin(k, { p_outlet: outlet2, p_aktif: null }));
    await banding("kasir ditolak", "kasir1", `select atur_void_pin(${lit(outlet1)}, true)`, (k) => P.aturVoidPin(k, { p_outlet: outlet1, p_aktif: true }));
    await banding("outlet tidak ada", "owner", `select atur_void_pin('00000000-0000-0000-0000-000000000000', true)`, (k) => P.aturVoidPin(k, { p_outlet: "00000000-0000-0000-0000-000000000000", p_aktif: true }));
  });

  it("atur_pos_pin / atur_pin / lihat_pos_pin", { timeout: 120000 }, async () => {
    await banding("hrd atur pin kasir2 (baru)", "hrd", `select atur_pos_pin(${lit(id.kasir2)}, ' Kasir.Dua ', '2468')`, (k) => P.aturPosPin(k, { p_uid: id.kasir2, p_kode: " Kasir.Dua ", p_pin: "2468" }));
    await banding("ganti pin kasir1 (ada)", "gudang", `select atur_pos_pin(${lit(id.kasir1)}, 'kasir1', '13579')`, (k) => P.aturPosPin(k, { p_uid: id.kasir1, p_kode: "kasir1", p_pin: "13579" }));
    await banding("pin tidak valid", "hrd", `select atur_pos_pin(${lit(id.kasir2)}, 'ab', '12')`, (k) => P.aturPosPin(k, { p_uid: id.kasir2, p_kode: "ab", p_pin: "12" }));
    await banding("bukan staf outlet", "owner", `select atur_pos_pin(${lit(id.finance)}, 'fin', '1234')`, (k) => P.aturPosPin(k, { p_uid: id.finance, p_kode: "fin", p_pin: "1234" }));
    await banding("kasir ditolak", "kasir1", `select atur_pos_pin(${lit(id.kasir2)}, 'kasir2', '1234')`, (k) => P.aturPosPin(k, { p_uid: id.kasir2, p_kode: "kasir2", p_pin: "1234" }));
    await banding("atur_pin", "hrd", `select atur_pin(${lit(id.barista1)}, 'pin:8642:pepper')`, (k) => P.aturPin(k, { p_uid: id.barista1, p_rahasia: "pin:8642:pepper" }));
    await banding("lihat setelah atur", "hrd", `select lihat_pos_pin(${lit(id.kasir2)}) from (select atur_pos_pin(${lit(id.kasir2)}, 'k2', '9753')) a`,
      async (k) => { await P.aturPosPin(k, { p_uid: id.kasir2, p_kode: "k2", p_pin: "9753" }); return P.lihatPosPin(k, { p_uid: id.kasir2 }); });
    await banding("lihat oleh kasir", "kasir1", `select lihat_pos_pin(${lit(id.kasir2)})`, (k) => P.lihatPosPin(k, { p_uid: id.kasir2 }));
    // hash PIN MySQL bisa diverifikasi bcrypt (format sama dengan pgcrypto)
    await db.denganPengguna(id.hrd, async (c) => {
      await c.beginTransaction();
      try {
        await P.aturPosPin({ c, uid: id.hrd }, { p_uid: id.kasir2, p_kode: "kasir.dua", p_pin: "2468" });
        const [[r]] = await c.query<RowDataPacket[]>("SELECT pin_hash FROM matur_internal__pos_pin WHERE pengguna_id = ?", [id.kasir2]);
        expect(String(r.pin_hash)).toMatch(/^\$2a\$06\$/);
        expect(bcrypt.compareSync("2468", r.pin_hash)).toBe(true);
      } finally { await c.rollback(); }
    });
  });

  it("atur_password", { timeout: 120000 }, async () => {
    await banding("owner untuk kasir1", "owner", `select atur_password(${lit(id.kasir1)}, 'baru-123')`, (k) => P.aturPassword(k, { p_uid: id.kasir1, p_password: "baru-123" }));
    await banding("sendiri", "kasir2", `select atur_password(${lit(id.kasir2)}, 'baru-456')`, (k) => P.aturPassword(k, { p_uid: id.kasir2, p_password: "baru-456" }));
    await banding("hrd untuk staf outlet", "hrd", `select atur_password(${lit(id.barista1)}, 'baru-789')`, (k) => P.aturPassword(k, { p_uid: id.barista1, p_password: "baru-789" }));
    await banding("hrd untuk spv (ditolak)", "hrd", `select atur_password(${lit(id.spv)}, 'x')`, (k) => P.aturPassword(k, { p_uid: id.spv, p_password: "x" }));
    await banding("kasir untuk orang lain", "kasir2", `select atur_password(${lit(id.kasir1)}, 'x')`, (k) => P.aturPassword(k, { p_uid: id.kasir1, p_password: "x" }));
  });

  it("hubungkan_akun_karyawan", { timeout: 120000 }, async () => {
    await banding("hrd hubungkan", "hrd", `select hubungkan_akun_karyawan(${lit(karyawanTanpa)}, ${lit(id.kasir2)})`, (k) => P.hubungkanAkunKaryawan(k, { p_karyawan: karyawanTanpa, p_uid: id.kasir2 }));
    await banding("lepas", "owner", `select hubungkan_akun_karyawan(${lit(karyawanTanpa)}, null)`, (k) => P.hubungkanAkunKaryawan(k, { p_karyawan: karyawanTanpa, p_uid: null }));
    await banding("kasir ditolak", "kasir1", `select hubungkan_akun_karyawan(${lit(karyawanTanpa)}, null)`, (k) => P.hubungkanAkunKaryawan(k, { p_karyawan: karyawanTanpa, p_uid: null }));
  });

  it("edit_penugasan_pengguna", { timeout: 120000 }, async () => {
    const seb = { peran: "kasir", outlet_id: outlet2 };
    await banding("owner ubah kasir→barista", "owner", `select edit_penugasan_pengguna(${lit(penugasanKasir2)}, ${lit(seb)}, 'barista', ${lit(outlet1)})`, (k) => P.editPenugasanPengguna(k, { p_id: penugasanKasir2, p_sebelum: seb, p_peran: "barista", p_outlet: outlet1 }));
    await banding("peran pusat dengan outlet", "owner", `select edit_penugasan_pengguna(${lit(penugasanKasir2)}, ${lit(seb)}, 'finance', ${lit(outlet1)})`, (k) => P.editPenugasanPengguna(k, { p_id: penugasanKasir2, p_sebelum: seb, p_peran: "finance", p_outlet: outlet1 }));
    await banding("sebelum basi", "owner", `select edit_penugasan_pengguna(${lit(penugasanKasir2)}, ${lit({ peran: "spv", outlet_id: outlet2 })}, 'barista', ${lit(outlet2)})`, (k) => P.editPenugasanPengguna(k, { p_id: penugasanKasir2, p_sebelum: { peran: "spv", outlet_id: outlet2 }, p_peran: "barista", p_outlet: outlet2 }));
    await banding("kasir tidak melihat", "kasir1", `select edit_penugasan_pengguna(${lit(penugasanKasir2)}, ${lit(seb)}, 'barista', ${lit(outlet2)})`, (k) => P.editPenugasanPengguna(k, { p_id: penugasanKasir2, p_sebelum: seb, p_peran: "barista", p_outlet: outlet2 }));
  });

  it("hapus_pengguna", { timeout: 120000 }, async () => {
    await banding("tanpa riwayat → dihapus", "owner", `select hapus_pengguna(${lit(id.menunggu)})`, (k) => P.hapusPengguna(k, { p_uid: id.menunggu }));
    await banding("ada riwayat → diarsipkan", "owner", `select hapus_pengguna(${lit(id.kasir1)})`, (k) => P.hapusPengguna(k, { p_uid: id.kasir1 }));
    await banding("diri sendiri", "owner", `select hapus_pengguna(${lit(id.owner)})`, (k) => P.hapusPengguna(k, { p_uid: id.owner }));
    await banding("akun tablet", "owner", `select hapus_pengguna(${lit(id.tablet)})`, (k) => P.hapusPengguna(k, { p_uid: id.tablet }));
    await banding("bukan owner", "adminpusat", `select hapus_pengguna(${lit(id.kasir2)})`, (k) => P.hapusPengguna(k, { p_uid: id.kasir2 }));
  });
});
