// Uji pembanding M1 (lanjutan): buat/daftar/setujui akun, login akun outlet POS, PIN alur shift, otorisasi SPV,
// titipan masuk, dan penerbitan laporan Mitra. PG (salinan lokal = definisi produksi) vs port MySQL. Semua di-ROLLBACK.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import { hasilNormal, jalankanMy, jalankanPg } from "./banding-tulis";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
process.env.MYSQL_SSL ??= "sandbox";
process.env.MATOER_KUNCI_RAHASIA ??= Buffer.alloc(32, 7).toString("base64"); // kunci uji, bukan produksi

const lit = (v: unknown) => (v == null ? "null" : typeof v === "object" ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : typeof v === "boolean" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const hashBf = (x: string) => bcrypt.hashSync(x, 4).replace(/^\$2b\$/, "$2a$");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const RAHASIA = "R".repeat(44), PASS_TABLET = "p".repeat(32);
const T = 60000;

const UUIDX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/** id baru hasil fungsi (uuid acak) disamarkan; id data uji tetap terlihat lewat selisih tabel. */
const samarId = (h: unknown) => JSON.parse(JSON.stringify(h ?? null).replace(UUIDX, "<UUID>"));
type Opsi = { harusOk?: boolean; urutkanHasil?: boolean; pg?: string; my?: (c: PoolConnection) => Promise<unknown>; abaikan?: string[]; hasil?: (h: unknown) => unknown };

d("M1 lanjutan: akun, akses POS, titipan, laporan Mitra (PG vs MySQL)", async () => {
  const db = await import("../db");
  const P = await import("../rpc/pengguna");
  const A = await import("../rpc/pos-akses");
  const Ti = await import("../rpc/titipan");
  const L = await import("../rpc/laporan-mitra");
  const R = await import("../rpc/index");
  const id: Record<string, string> = {};
  let o1 = "", o2 = "", dev = "";
  const ABAIKAN = ["akun.encrypted_password", "matur_internal__pos_pin.pin_hash", "matur_internal__pos_pin.secret_id",
    "matur_internal__pos_outlet_akses.password_secret_id", "pos_kas_internal__aturan_shift.pin_secret_id"];
  const H_OUTLET = hashBf("sandi-outlet-uji"), H_PIN = hashBf("1234"), H_SPV = hashBf("2468");

  beforeAll(async () => {
    db.ambilPool(URL_UJI);
    const p = db.ambilPool();
    const [u] = await p.query<RowDataPacket[]>("SELECT id, email FROM pengguna");
    for (const r of u) id[String(r.email).split("@")[0]] = r.id;
    const [o] = await p.query<RowDataPacket[]>("SELECT id, nama FROM outlet ORDER BY nama");
    o1 = o.find((x) => x.nama === "Ruma Kopiaksa")!.id; o2 = o.find((x) => x.nama === "Ruma Outlet 2")!.id;
    dev = ((await p.query<RowDataPacket[]>("SELECT id FROM pos_perangkat WHERE nama = 'Tablet Uji'"))[0][0].id) as string;
  });
  afterAll(async () => { await db.tutupPool(); });

  async function banding(nama: string, siapa: string | null, pgSql: string, my: (k: Konteks) => Promise<unknown>, opsi: Opsi = {}) {
    const uid = siapa ? id[siapa] : null;
    const mulai = Date.now();
    const abaikanKolom = [...ABAIKAN, ...(opsi.abaikan ?? [])];
    const a = jalankanPg(uid, pgSql, { mulai, abaikanKolom, siapkan: opsi.pg });
    const fn = pgSql.match(/^select (?:coalesce\(json_agg\(x\), '\[\]'\) from )?(\w+)\(/)![1];
    const b = await db.denganPengguna(uid, (c) => jalankanMy(c, async () => {
      if (!R.bolehEksekusi(fn, uid)) throw new Error(`permission denied for function ${fn}`);
      return my({ c, uid });
    }, { mulai, abaikanKolom, siapkan: opsi.my ? () => opsi.my!(c) : undefined }));
    expect(b.galat, `${nama}: galat`).toBe(a.galat);
    if (opsi.harusOk) {
      expect(a.galat, `${nama}: PG harus sukses`).toBeNull();
      expect(JSON.stringify(a.hasil ?? null), `${nama}: hasil tanpa error`).not.toMatch(/^\{"error"/);
    }
    const ubahH = opsi.hasil ?? ((h: unknown) => h);
    let ha = ubahH(hasilNormal(a.hasil, mulai)), hb = ubahH(hasilNormal(b.hasil, mulai));
    if (ha === "" && hb === null) hb = "";
    if (opsi.urutkanHasil && Array.isArray(ha) && Array.isArray(hb)) { ha = [...ha].map((x) => JSON.stringify(x)).sort(); hb = [...hb].map((x) => JSON.stringify(x)).sort(); }
    expect(hb, `${nama}: hasil`).toEqual(ha);
    for (const j of ["baru", "ubah", "hapus"] as const) expect(b.selisih[j].join("\n"), `${nama}: selisih ${j}`).toBe(a.selisih[j].join("\n"));
    return { a, b };
  }

  // ---------------- akun ----------------
  it("buat_pengguna", { timeout: T }, async () => {
    const s = (email: string, peran: string, o: string | null) => `select buat_pengguna(${lit(email)}, 'rahasia123', 'Staf Baru', ${lit(peran)}, ${lit(o)})`;
    const m = (email: string, peran: string, o: string | null) => (k: Konteks) => P.buatPengguna(k, { p_email: email, p_password: "rahasia123", p_nama: "Staf Baru", p_peran: peran, p_outlet: o });
    await banding("owner buat kasir", "owner", s("Baru.Kasir@Uji.lokal", "kasir", o1), m("Baru.Kasir@Uji.lokal", "kasir", o1), { harusOk: true, hasil: samarId });
    await banding("hrd buat spv", "hrd", s("spv.baru@uji.lokal", "spv", o2), m("spv.baru@uji.lokal", "spv", o2), { harusOk: true, hasil: samarId });
    await banding("gudang buat spv (ditolak)", "gudang", s("spv.lain@uji.lokal", "spv", o2), m("spv.lain@uji.lokal", "spv", o2));
    await banding("gudang buat barista", "gudang", s("barista.baru@uji.lokal", "barista", o1), m("barista.baru@uji.lokal", "barista", o1), { harusOk: true, hasil: samarId });
    await banding("email dipakai", "owner", s("KASIR2@uji.lokal", "kasir", o2), m("KASIR2@uji.lokal", "kasir", o2));
    await banding("kasir (ditolak)", "kasir1", s("x@uji.lokal", "kasir", o1), m("x@uji.lokal", "kasir", o1));
    await banding("tamu", null, s("x@uji.lokal", "kasir", o1), m("x@uji.lokal", "kasir", o1));
  });

  it("daftar_akun", { timeout: T }, async () => {
    const s = (nama: string | null, email: string | null, hp: string | null, pw: string | null, pm: unknown) => `select daftar_akun(${lit(nama)}, ${lit(email)}, ${lit(hp)}, ${lit(pw)}, ${lit(pm)})`;
    const m = (nama: string | null, email: string | null, hp: string | null, pw: string | null, pm: unknown) => (k: Konteks) => P.daftarAkun(k, { p_nama: nama, p_email: email, p_hp: hp, p_password: pw, p_permintaan: pm as never });
    const kasus: [string, string | null, string | null, string | null, string | null, unknown][] = [
      ["valid + permintaan", "  Calon  Staf ", " Calon@Uji.Lokal ", " 0812 3456 7890 1234 5678 99 ", "password-panjang", { catatan: "x".repeat(320), jenis: "staf_outlet", lain: 1 }],
      ["permintaan angka", "Calon Dua", "calon2@uji.lokal", "", "password-panjang", { catatan: 12, jenis: "mitra" }],
      ["nama pendek", " A ", "a@uji.lokal", null, "password-panjang", null],
      ["email salah", "Calon", "bukan email", null, "password-panjang", null],
      ["email pin", "Calon", "k1@pin.matur.id", null, "password-panjang", null],
      ["password pendek", "Calon", "c3@uji.lokal", null, "pendek", null],
      ["sudah terdaftar", "Calon", "OWNER@matur.id", null, "password-panjang", null],
    ];
    for (const [nm, ...x] of kasus) await banding(nm, null, s(...x), m(...x));
    await banding("pengguna login juga boleh", "kasir1", s("Calon", "c4@uji.lokal", null, "password-panjang", {}), m("Calon", "c4@uji.lokal", null, "password-panjang", {}), { harusOk: true });
  });

  it("setujui_pengguna", { timeout: T }, async () => {
    const s = (u: string, peran: string, o: string | null) => `select setujui_pengguna(${lit(u)}, ${lit(peran)}, ${lit(o)})`;
    const m = (u: string, peran: string, o: string | null) => (k: Konteks) => P.setujuiPengguna(k, { p_uid: u, p_peran: peran, p_outlet: o });
    await banding("nonaktif jadi kasir", "owner", s(id.nonaktif, "kasir", o1), m(id.nonaktif, "kasir", o1), { harusOk: true });
    await banding("kasir outlet 2 (baru)", "adminpusat", s(id.nonaktif, "kasir", o2), m(id.nonaktif, "kasir", o2), { harusOk: true });
    await banding("finance: outlet diabaikan", "owner", s(id.kasir2, "finance", o2), m(id.kasir2, "finance", o2));
    await banding("pemantau tanpa outlet", "owner", s(id.kasir2, "pemantau_pos", null), m(id.kasir2, "pemantau_pos", null));
    await banding("mitra baru", "owner", s(id.kasir2, "mitra", o2), m(id.kasir2, "mitra", o2), { harusOk: true });
    await banding("mitra sudah ada", "owner", s(id.mitra, "mitra", o1), m(id.mitra, "mitra", o1));
    await banding("wajib outlet", "owner", s(id.kasir2, "spv", null), m(id.kasir2, "spv", null));
    await banding("admin pusat beri owner", "adminpusat", s(id.kasir2, "owner", null), m(id.kasir2, "owner", null));
    await banding("tidak ditemukan", "owner", s("00000000-0000-0000-0000-000000000001", "kasir", o1), m("00000000-0000-0000-0000-000000000001", "kasir", o1));
    await banding("hrd ditolak", "hrd", s(id.kasir2, "kasir", o2), m(id.kasir2, "kasir", o2));
  });

  // ---------------- login akun outlet (tablet) ----------------
  it("masuk_pos_outlet", { timeout: T }, async () => {
    const pgSiap = (lagi = "") => `update matur_internal.pos_outlet_akses set username = 'uji-outlet', password_hash = ${lit(H_OUTLET)} where outlet_id = '${o1}'; ${lagi}`;
    const mySiap = (lagi?: (c: PoolConnection) => Promise<unknown>) => async (c: PoolConnection) => {
      await c.query("UPDATE matur_internal__pos_outlet_akses SET username = 'uji-outlet', password_hash = ? WHERE outlet_id = ?", [H_OUTLET, o1]);
      await lagi?.(c);
    };
    const s = (u: string | null, sandi: string | null, rahasia: string, pw: string) => `select masuk_pos_outlet(${lit(u)}, ${lit(sandi)}, ${lit(rahasia)}, ${lit(pw)})`;
    const m = (u: string | null, sandi: string | null, rahasia: string, pw: string) => (k: Konteks) => A.masukPosOutlet(k, { p_username: u, p_sandi: sandi, p_rahasia: rahasia, p_password: pw });
    // email akun tablet baru memuat potongan UUID acak → disamarkan
    const samar = (h: unknown) => JSON.parse(JSON.stringify(h).replace(/tablet-[0-9a-f]{12}@/g, "tablet-<ACAK>@"));
    const abaikan = ["akun.email", "pengguna.email"];
    await banding("perangkat baru", null, s(" UJI-Outlet ", "sandi-outlet-uji", "B".repeat(44), PASS_TABLET), m(" UJI-Outlet ", "sandi-outlet-uji", "B".repeat(44), PASS_TABLET), { harusOk: true, pg: pgSiap(), my: mySiap(), abaikan, hasil: samar });
    const pgDev = (o: string) => pgSiap(`update matur_internal.pos_perangkat_rahasia set hash = '${sha(RAHASIA)}' where perangkat_id = '${dev}'; update pos_perangkat set outlet_id = '${o}' where id = '${dev}'`);
    const myDev = (o: string) => mySiap(async (c) => { await c.query("UPDATE matur_internal__pos_perangkat_rahasia SET hash = ? WHERE perangkat_id = ?", [sha(RAHASIA), dev]); await c.query("UPDATE pos_perangkat SET outlet_id = ? WHERE id = ?", [o, dev]); });
    await banding("perangkat lama", null, s("uji-outlet", "sandi-outlet-uji", RAHASIA, PASS_TABLET), m("uji-outlet", "sandi-outlet-uji", RAHASIA, PASS_TABLET), { harusOk: true, pg: pgDev(o1), my: myDev(o1) });
    await banding("perangkat pindah outlet", null, s("uji-outlet", "sandi-outlet-uji", RAHASIA, PASS_TABLET), m("uji-outlet", "sandi-outlet-uji", RAHASIA, PASS_TABLET), { harusOk: true, pg: pgDev(o2), my: myDev(o2) });
    await banding("perangkat dicabut", null, s("uji-outlet", "sandi-outlet-uji", RAHASIA, PASS_TABLET), m("uji-outlet", "sandi-outlet-uji", RAHASIA, PASS_TABLET),
      { pg: pgDev(o1) + `; update pos_perangkat set status = 'dicabut' where id = '${dev}'`, my: async (c) => { await myDev(o1)(c); await c.query("UPDATE pos_perangkat SET status = 'dicabut' WHERE id = ?", [dev]); } });
    await banding("sandi salah", null, s("uji-outlet", "salah", RAHASIA, PASS_TABLET), m("uji-outlet", "salah", RAHASIA, PASS_TABLET), { pg: pgSiap(), my: mySiap() });
    await banding("username tidak ada", null, s(null, "x", RAHASIA, PASS_TABLET), m(null, "x", RAHASIA, PASS_TABLET), { pg: pgSiap(), my: mySiap() });
    await banding("identitas pendek", null, s("uji-outlet", "sandi-outlet-uji", "pendek", PASS_TABLET), m("uji-outlet", "sandi-outlet-uji", "pendek", PASS_TABLET), { pg: pgSiap(), my: mySiap() });
    await banding("terlalu banyak percobaan", null, s("uji-outlet", "sandi-outlet-uji", RAHASIA, PASS_TABLET), m("uji-outlet", "sandi-outlet-uji", RAHASIA, PASS_TABLET),
      { pg: pgSiap("insert into matur_internal.pos_login_gagal(username) select 'uji-outlet' from generate_series(1, 8)"),
        my: mySiap(async (c) => { for (let i = 0; i < 8; i++) await c.query("INSERT INTO matur_internal__pos_login_gagal (username) VALUES ('uji-outlet')"); }) });
  });

  it("lapor_perangkat_pos", { timeout: T }, async () => {
    const s = (r: string, ids: string) => `select lapor_perangkat_pos(${lit(r)}, ${ids}, false, ${lit("Android 14 / " + "i".repeat(400))})`;
    const m = (r: string, ids: string[] | null) => (k: Konteks) => A.laporPerangkatPos(k, { p_rahasia: r, p_ids: ids, p_beku: false, p_info: "Android 14 / " + "i".repeat(400) });
    const u = "00000000-0000-0000-0000-00000000000a";
    await banding("valid", "tablet", s("rahasia-uji", `array['${u}','${u}']::uuid[]`), m("rahasia-uji", [u, u]), { harusOk: true });
    await banding("kosong", "tablet", s("rahasia-uji", `array[]::uuid[]`), m("rahasia-uji", []));
    await banding("null", "tablet", s("rahasia-uji", `null::uuid[]`), m("rahasia-uji", null));
    await banding("rahasia salah", "tablet", s("salah", `array[]::uuid[]`), m("salah", []));
    await banding("bukan tablet", "kasir1", s("rahasia-uji", `array[]::uuid[]`), m("rahasia-uji", []));
  });

  // ---------------- PIN alur shift ----------------
  const pinPg = (simpan = false) => `update pos_kas_internal.aturan_shift set pin_hash = ${lit(H_PIN)} where outlet_id = '${o1}'${simpan ? `; select pos_kas_internal.simpan_pin_vault('${o1}', '1234')` : ""}`;
  const pinMy = (simpan = false) => async (c: PoolConnection) => {
    await c.query("UPDATE pos_kas_internal__aturan_shift SET pin_hash = ?, pin_secret_id = NULL WHERE outlet_id = ?", [H_PIN, o1]);
    if (simpan) await A.simpanPinVault({ c, uid: null }, o1, "1234");
  };

  it("cek_pin_alur_shift / lihat_pin_alur_shift / simpan_pin_alur_shift_lama", { timeout: T }, async () => {
    const cek = (pin: string | null) => [`select cek_pin_alur_shift('${o1}', 'rahasia-uji', ${lit(pin)})`, (k: Konteks) => A.cekPinAlurShift(k, { p_outlet: o1, p_device: "rahasia-uji", p_pin: pin })] as const;
    for (const pin of ["1234", "9999", "12a4", null]) await banding(`cek ${pin}`, "tablet", ...cek(pin), { pg: pinPg(), my: pinMy() });
    await banding("cek benar (sukses)", "tablet", ...cek("1234"), { pg: pinPg(), my: pinMy(), harusOk: true });
    await banding("cek terkunci", "tablet", ...cek("1234"), { pg: pinPg() + `; insert into pos_kas_internal.pin_percobaan values ('${dev}', 8, now())`,
      my: async (c) => { await pinMy()(c); await c.query("INSERT INTO pos_kas_internal__pin_percobaan VALUES (?, 8, UTC_TIMESTAMP(6))", [dev]); } });
    await banding("cek bukan tablet", "kasir1", ...cek("1234"), { pg: pinPg(), my: pinMy() });

    const lihat = (o: string) => [`select lihat_pin_alur_shift('${o}')`, (k: Konteks) => A.lihatPinAlurShift(k, { p_outlet: o })] as const;
    await banding("lihat belum tersimpan", "owner", ...lihat(o1), { pg: pinPg(), my: pinMy() });
    await banding("lihat tersimpan", "hrd", ...lihat(o1), { harusOk: true, pg: pinPg(true), my: pinMy(true) });
    await banding("lihat belum diatur", "owner", ...lihat(o2));
    await banding("lihat kasir ditolak", "kasir1", ...lihat(o1), { pg: pinPg(true), my: pinMy(true) });

    const simpan = (pin: string | null) => [`select simpan_pin_alur_shift_lama('${o1}', ${lit(pin)})`, (k: Konteks) => A.simpanPinAlurShiftLama(k, { p_outlet: o1, p_pin: pin })] as const;
    await banding("simpan benar", "owner", ...simpan("1234"), { harusOk: true, pg: pinPg(), my: pinMy() });
    await banding("simpan benar (sudah ada)", "gudang", ...simpan("1234"), { pg: pinPg(true), my: pinMy(true) });
    await banding("simpan salah", "owner", ...simpan("4321"), { pg: pinPg(), my: pinMy() });
    await banding("simpan kasir ditolak", "kasir1", ...simpan("1234"), { pg: pinPg(), my: pinMy() });
    await banding("mulai_shift_pin", "kasir1", `select mulai_shift_pin('${o1}', '${id.kasir1}', 'x', 0)`, () => A.mulaiShiftPin());
    await banding("tutup_shift_pin", "kasir1", `select tutup_shift_pin('${o1}', 'x', 0)`, () => A.tutupShiftPin());
  });

  it("otorisasi_pin_pos", { timeout: T }, async () => {
    const pg = `insert into matur_internal.pos_pin(pengguna_id, kode, pin_hash) values ('${id.spv}', 'spv-uji', ${lit(H_SPV)}) on conflict (pengguna_id) do update set kode = excluded.kode, pin_hash = excluded.pin_hash`;
    const my = async (c: PoolConnection) => { await c.query("INSERT INTO matur_internal__pos_pin (pengguna_id, kode, pin_hash) VALUES (?, 'spv-uji', ?) ON DUPLICATE KEY UPDATE kode = VALUES(kode), pin_hash = VALUES(pin_hash)", [id.spv, H_SPV]); };
    const s = (kode: string, pin: string, aksi: string, nilai: number | null, tr: string | null, alasan: string | null) =>
      [`select otorisasi_pin_pos('${o1}', 'rahasia-uji', ${lit(kode)}, ${lit(pin)}, ${lit(aksi)}, ${nilai ?? "null"}, ${lit(tr)}, ${lit(alasan)})`,
        (k: Konteks) => A.otorisasiPinPos(k, { p_outlet: o1, p_device: "rahasia-uji", p_kode: kode, p_pin: pin, p_aksi: aksi, p_nilai: nilai, p_transaksi: tr, p_alasan: alasan })] as const;
    await banding("diskon", "tablet", ...s(" SPV-Uji ", "2468", "diskon", 10, null, null), { harusOk: true, pg, my, hasil: samarId });
    await banding("pin salah", "tablet", ...s("spv-uji", "1111", "diskon", 10, null, null), { pg, my });
    await banding("persen tidak valid", "tablet", ...s("spv-uji", "2468", "diskon", 150, null, null), { pg, my });
    await banding("void alasan kosong", "tablet", ...s("spv-uji", "2468", "void", null, null, " a "), { pg, my });
    await banding("void tidak ada", "tablet", ...s("spv-uji", "2468", "void", null, "00000000-0000-0000-0000-000000000001", "salah input"), { pg, my });
    // void sukses: transaksi lunas dipindah ke sesi kas yang masih terbuka + dua pemakaian stok (satu bahan dua baris)
    const [trs] = await db.ambilPool().query<RowDataPacket[]>(`SELECT t.id FROM transaksi t WHERE t.outlet_id = ? AND t.status = 'lunas' AND t.mode = 'asli'
      AND NOT EXISTS (SELECT 1 FROM mutasi_stok m WHERE m.ref_id = t.id) ORDER BY t.id LIMIT 1`, [o1]);
    const [sesis] = await db.ambilPool().query<RowDataPacket[]>("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL", [o1]);
    const tr = trs[0], sesi = sesis[0];
    const [bh] = await db.ambilPool().query<RowDataPacket[]>("SELECT id FROM bahan ORDER BY id LIMIT 2");
    const mut = [[bh[0].id, "-12.5"], [bh[0].id, "-0.25"], [bh[1].id, "-3"]];
    const pgVoid = `${pg}; update transaksi set sesi_kas_id = '${sesi.id}' where id = '${tr.id}'; insert into mutasi_stok(mode, outlet_id, bahan_id, jumlah, jenis, ref_id, keterangan) values ${mut.map(([b2, j]) => `('asli', '${o1}', '${b2}', ${j}, 'pemakaian', '${tr.id}', 'uji')`).join(", ")}`;
    const myVoid = async (c: PoolConnection) => {
      await my(c);
      await c.query("UPDATE transaksi SET sesi_kas_id = ? WHERE id = ?", [sesi.id, tr.id]);
      for (const [b2, j] of mut) await c.query("INSERT INTO mutasi_stok (id, mode, outlet_id, bahan_id, jumlah, jenis, ref_id, keterangan) VALUES (UUID(), 'asli', ?, ?, ?, 'pemakaian', ?, 'uji')", [o1, b2, j, tr.id]);
    };
    await banding("void sukses", "tablet", ...s("spv-uji", "2468", "void", null, tr.id, "salah input menu"), { harusOk: true, pg: pgVoid, my: myVoid });
    await banding("aksi lain", "tablet", ...s("spv-uji", "2468", "hapus", null, null, null), { pg, my });
    await banding("kasir di perangkat outlet", "kasir1", ...s("spv-uji", "2468", "diskon", 10, null, null), { pg, my, hasil: samarId });
    await banding("barista outlet lain", "kasir2", ...s("spv-uji", "2468", "diskon", 10, null, null), { pg, my });
  });

  // ---------------- titipan ----------------
  it("ubah_titipan_masuk / hapus_titipan_masuk", { timeout: T }, async () => {
    const [rows] = await db.ambilPool().query<RowDataPacket[]>("SELECT id, outlet_id, qty, jenis FROM titipan_masuk ORDER BY qty");
    const t1 = rows[0].id as string, t2 = rows[1].id as string; // Kopiaksa 1000 masuk, Outlet 2 2000 retur
    const ub = (tid: string, qty: number | null, tgl: string | null, jenis: string | null, cat: string | null) =>
      [`select ubah_titipan_masuk('${tid}', ${qty ?? "null"}, ${lit(tgl)}, ${lit(jenis)}, ${lit(cat)})`, (k: Konteks) => Ti.ubahTitipanMasuk(k, { p_id: tid, p_qty: qty, p_tanggal: tgl, p_jenis: jenis, p_catatan: cat })] as const;
    await banding("ubah masuk", "kasir1", ...ub(t1, 12, "2026-12-01", " ", "  catatan  "), { harusOk: true });
    await banding("ubah jadi retur (terjual > sisa → galat sama)", "owner", ...ub(t1, 3, "2026-12-01", "retur", "rusak kemasan"));
    await banding("retur melebihi sisa", "owner", ...ub(t1, 999999, "2026-12-01", "rusak", "pecah semua"));
    await banding("masuk negatif → koreksi tanpa catatan", "owner", ...ub(t1, -2, "2026-12-01", "masuk", null));
    await banding("jenis salah", "owner", ...ub(t1, 2, "2026-12-01", "hilang", "x"));
    await banding("qty nol", "owner", ...ub(t1, 0, "2026-12-01", null, null));
    await banding("tanggal masa depan", "owner", ...ub(t1, 2, "2099-01-01", null, null));
    await banding("kasir outlet lain", "kasir1", ...ub(t2, 2, "2026-12-01", null, null));
    await banding("hrd", "hrd", ...ub(t2, 5, "2026-12-02", "koreksi", "hitung ulang"), { harusOk: true });
    await banding("tidak ada", "owner", ...ub("00000000-0000-0000-0000-000000000001", 1, "2026-12-01", null, null));
    const hp = (tid: string, al: string | null) => [`select hapus_titipan_masuk('${tid}', ${lit(al)})`, (k: Konteks) => Ti.hapusTitipanMasuk(k, { p_id: tid, p_alasan: al })] as const;
    await banding("hapus", "finance", ...hp(t1, "  dobel input  "), { harusOk: true });
    await banding("hapus tanpa alasan", "gudang", ...hp(t2, null));
    await banding("hapus barista ditolak", "barista1", ...hp(t1, "x"));
  });

  // ---------------- laporan Mitra ----------------
  it("setujui_laporan_mitra", { timeout: T }, async () => {
    const REIM = { id: "6f1c2a8e-1b2c-4d5e-8f90-123456789abc", tanggal: "2026-12-10", keperluan: "Beli gas", kategori: "Listrik", sudah_tercatat: true, jumlah: 50000, penerima_key: "transfer:1", penerima_nama: "Budi" };
    const snap = (periode: string, reimburse: unknown[] = [], rincianNull = false) => ({ periode, outlet_id: "draft", nama_outlet: "Ruma Kopiaksa", mitra: "Mitra A", pj_laporan: "PJ", karyawan: ["A", "B"], modal_awal: 1000000, persediaan_awal: 0,
      pembelian: 250000.5, persediaan_akhir: 0, pendapatan: [{ nama: "Tunai", jumlah: 500000 }], diskon: 0, persen_sedekah: 2.5, sedekah: 1000, beban: [{ nama: "Listrik", jumlah: 100000 }],
      bagi_hasil: [], transfer: [{ atas_nama: "Budi", keterangan: "Mitra", jumlah: 300000 }], tgl_terbit: periode.slice(0, 8) + "05", kota_terbit: "Purbalingga", catatan: null, laba_bersih: 123.45,
      tagihan_titipan: 0, reimburse, ...(rincianNull ? { rincian_titipan: null } : {}) });
    const VERSI = "2026-12-20 10:00:00.123456";
    const siap = (periode: string, reimburse: unknown[] = [], rn = false) => ({
      pg: `select set_config('request.jwt.claims', '{"sub":"${id.owner}","role":"authenticated"}', true); insert into laporan_internal(outlet_id, periode, isian, snapshot, buka_at, updated_at)
        values ('${o1}', '${periode}', ${lit({ reimburse })}, ${lit(snap(periode, reimburse, rn))}, '2027-01-05 01:00:00+00', '${VERSI}+00')`,
      my: async (c: PoolConnection) => { await c.query("INSERT INTO laporan_internal (outlet_id, periode, isian, snapshot, buka_at, updated_at) VALUES (?, ?, ?, ?, '2027-01-05 01:00:00', ?)",
        [o1, periode, JSON.stringify({ reimburse }), JSON.stringify(snap(periode, reimburse, rn)), VERSI]); },
    });
    const s = (periode: string, versi: string, ganti: boolean) => [`select setujui_laporan_mitra('${o1}', '${periode}', ${lit(versi)}, ${ganti})`,
      (k: Konteks) => L.setujuiLaporanMitra(k, { p_outlet: o1, p_periode: periode, p_versi: versi, p_ganti: ganti })] as const;
    const v7 = "2026-12-20T17:00:00.123456+07:00";
    await banding("terbit baru", "owner", ...s("2026-12-01", v7, false), { harusOk: true, ...siap("2026-12-01"), hasil: samarId });
    await banding("rincian_titipan null (galat NOT NULL)", "owner", ...s("2026-12-01", v7, false), siap("2026-12-01", [], true));
    await banding("terbit baru + reimburse", "finance", ...s("2026-12-01", v7, false), { harusOk: true, ...siap("2026-12-01", [REIM]), hasil: samarId });
    await banding("reimburse melebihi beban", "owner", ...s("2026-12-01", v7, false), siap("2026-12-01", [{ ...REIM, jumlah: 200000 }]));
    await banding("reimburse penerima salah", "owner", ...s("2026-12-01", v7, false), siap("2026-12-01", [{ ...REIM, penerima_nama: "Andi" }]));
    await banding("versi berubah", "owner", ...s("2026-12-01", "2026-12-20T10:00:00.123+00:00", false), siap("2026-12-01"));
    await banding("sudah ada tanpa konfirmasi", "owner", ...s("2026-11-01", v7, false), siap("2026-11-01"));
    await banding("revisi (ganti)", "adminpusat", ...s("2026-11-01", v7, true), { ...siap("2026-11-01"), harusOk: true });
    await banding("revisi reimburse saat sudah ada pembayaran", "adminpusat", ...s("2026-11-01", v7, true), siap("2026-11-01", [{ ...REIM, tanggal: "2026-11-10" }]));
    await banding("belum ada draft", "owner", ...s("2026-10-01", v7, false));
    await banding("kasir ditolak", "kasir1", ...s("2026-12-01", v7, false), siap("2026-12-01"));
  });
});
