// Uji pembanding RPC alur POS tim/perangkat yang terlewat (akses staf, tablet, operasional outlet, reset, gabung/tutup/
// perpanjang tim, pindah perangkat, tutup sesi lama).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { createHash } from "node:crypto";
import { hashBf, lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000011${String(n).padStart(2, "0")}`;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const DEV_O1 = "2e7f7bb5-2fa2-45a1-a383-9e9664b826fc", DEV_O2 = "7d761303-6b80-4ea6-b599-f98bca4959bd", DEV_O1B = "fc0a9ee5-fe84-4783-9e4c-7c8f8fd846fe";
const SESI_HARIAN = "39d37d34-9eb6-450b-8a07-929a3886c6ee", SESI_LAMA = "dbd48063-532a-4b0b-8b3f-7f500112e55d";
const RH_O2 = "perangkat-o2-uji-" + "x".repeat(30), RH_BARU = "perangkat-baru-uji-" + "y".repeat(30), RH_O1B = "perangkat-o1b-uji-" + "z".repeat(30);
const H_PIN = hashBf("2468");

function fixture(sql: string[], pgSaja: string[] = [], mySaja: string[] = []) {
  const my = (s: string) => s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/matur_internal\./g, "matur_internal__").replace(/\+00'/g, "'");
  return {
    pg: ["set session_replication_role = replica", ...sql, ...pgSaja, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of [...sql.map(my), ...mySaja]) await c.query(s); },
  };
}

d("RPC terlewat: POS tim & perangkat (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${cast[kk]?.endsWith("[]") && Array.isArray(v) ? (v.length ? `array[${v.map((x) => `'${x}'`).join(",")}]::${cast[kk]}` : `'{}'::${cast[kk]}`) : `${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;
  const ok = { harusOk: true };

  it("akses staf, tablet, email, operasional outlet", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const ak = (uid: string, o: string, boleh: boolean, siapa = "hrd") => [siapa, ...rpc("akses_pos_staf", { p_uid: uid, p_outlet: o, p_boleh: boleh }, { p_uid: "uuid", p_outlet: "uuid" })] as const;
    await banding("izin kasir barista", ...ak(id.barista1, o1, true), ok);
    await banding("cabut kasir", ...ak(id.kasir1, o1, false), ok);
    await banding("cabut spv (tetap spv)", ...ak(id.spv, o1, false), ok);
    await banding("staf luar outlet", ...ak(id.kasir2, o1, true), {});
    await banding("akses oleh spv", ...ak(id.kasir1, o1, true, "spv"), {});
    const tb = (dev: string, aktif: boolean, al: string | null, siapa = "owner") => [siapa, ...rpc("atur_tablet_pos", { p_id: dev, p_aktif: aktif, p_alasan: al }, { p_id: "uuid" })] as const;
    await banding("cabut tablet", ...tb(DEV_O1, false, "hilang"), ok);
    await banding("aktifkan tablet spv", ...tb(DEV_O1B, true, "ganti baru", "spv"), ok);
    await banding("tablet alasan pendek", ...tb(DEV_O1, false, "x"), {});
    await banding("tablet tak ada", ...tb(ID(99), false, "hilang"), {});
    await banding("tablet kasir", ...tb(DEV_O1, false, "hilang", "kasir1"), {});
    await banding("tablet hrd", ...tb(DEV_O2, false, "hilang", "hrd"), {});
    const em = (uid: string, e: string | null, pw: string | null, siapa = "hrd") => [siapa, ...rpc("email_login_staf", { p_uid: uid, p_email: e, p_password: pw }, { p_uid: "uuid" })] as const;
    await banding("email staf", ...em(id.kasir1, "  Kasir.Baru@Contoh.ID ", "sandi-baru-1"), { ...ok, abaikan: ["akun.email_confirmed_at", "akun.updated_at"] });
    await banding("email format salah", ...em(id.kasir1, "kasir@contoh", "sandi-baru-1"), {});
    await banding("email pin", ...em(id.kasir1, "x@pin.matur.id", "sandi-baru-1"), {});
    await banding("password pendek", ...em(id.kasir1, "kasir@contoh.id", "1234567"), {});
    await banding("email dipakai", ...em(id.kasir1, "OWNER@matur.id", "sandi-baru-1"), {});
    await banding("bukan akun kode", ...em(id.spv, "spv@contoh.id", "sandi-baru-1"), {});
    await banding("email oleh kasir", ...em(id.kasir1, "kasir@contoh.id", "sandi-baru-1", "kasir1"), {});
    const op = (o: string, awal: number | null, off: number | null, lat: number | null, lng: number | null, rad: number | null, siapa = "owner") =>
      [siapa, ...rpc("atur_operasional_outlet", { p_outlet: o, p_awal: awal, p_offline: off, p_lat: lat, p_lng: lng, p_radius: rad }, { p_outlet: "uuid", p_awal: "int", p_offline: "int", p_lat: "float8", p_lng: "float8", p_radius: "int" })] as const;
    await banding("operasional gps", ...op(o1, 15, 60, -7.4245, 109.2302, 150), ok);
    await banding("operasional tanpa gps", ...op(o2, 0, 1, null, null, 20), ok);
    await banding("operasional lat saja", ...op(o1, 15, 60, -7.4, null, 150), {});
    await banding("operasional radius kecil", ...op(o1, 15, 60, null, null, 10), {});
    await banding("operasional kasir", ...op(o1, 15, 60, null, null, 100, "kasir1"), {});
    await banding("operasional outlet tak ada", ...op(ID(98), 15, 60, null, null, 100), {});
  });

  it("reset akses, tablet baru, pindah perangkat", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const rs = (o: string | null, al: string | null, siapa = "owner") => [siapa, ...rpc("reset_akses_pos", { p_outlet: o, p_alasan: al }, { p_outlet: "uuid" })] as const;
    await banding("reset o1 (izin offline berlaku)", ...rs(o1, "tablet rusak total"), {});
    await banding("reset o2", ...rs(o2, "tablet rusak total"), ok);
    const tanpaIzin = fixture(["delete from matur_internal.pos_izin", `insert into matur_internal.pos_pin_gagal(pengguna_id, perangkat_id, at) values ('${id.kasir1}', '${DEV_O1}', '2026-12-31 01:00:00+00')`]);
    await banding("reset semua", ...rs(null, "reset awal tahun"), { ...tanpaIzin, harusOk: true });
    await banding("reset alasan pendek", ...rs(o1, "abc"), {});
    await banding("reset kasir", ...rs(o1, "tablet rusak total", "kasir1"), {});
    const mt = (o: string, nm: string | null, rh: string | null, siapa = "kasir1") => [siapa, ...rpc("minta_tablet_pos", { p_outlet: o, p_nama: nm, p_rahasia: rh }, { p_outlet: "uuid" })] as const;
    await banding("tablet baru", ...mt(o1, "  Tablet Bar  ", RH_BARU), { harusOk: true, hasil: samarId });
    await banding("tablet ada", ...mt(o1, "Tablet", "rahasia-uji" + "q".repeat(40)), { hasil: samarId });
    await banding("tablet rahasia pendek", ...mt(o1, "Tablet", "rahasia-uji"), {});
    await banding("tablet nama pendek", ...mt(o1, "Tb", RH_BARU), {});
    await banding("tablet outlet lain", ...mt(o2, "Tablet Bar", RH_BARU), {});
    const rhO1b = `insert into matur_internal.pos_perangkat_rahasia(perangkat_id, hash) values ('${DEV_O1B}', '${sha(RH_O1B)}')`;
    const rhO2 = `insert into matur_internal.pos_perangkat_rahasia(perangkat_id, hash) values ('${DEV_O2}', '${sha(RH_O2)}')`;
    const mp = (sesi: string, rh: string, nm: string, al: string, siapa = "owner") => [siapa, ...rpc("minta_pindah_pos", { p_sesi: sesi, p_rahasia: rh, p_nama: nm, p_info: "Android 14", p_alasan: al }, { p_sesi: "uuid" })] as const;
    const fxP = fixture([rhO1b, rhO2, "update matur_internal.pos_izin set sampai_at = '2026-12-31 00:00:00+00'"]);
    await banding("pindah ke tablet terdaftar", ...mp(SESI_HARIAN, RH_O1B, "Tablet Kasir 2", "tablet lama mati"), { ...fxP, harusOk: true, hasil: samarId });
    await banding("pindah ke tablet baru", ...mp(SESI_HARIAN, RH_BARU, "Tablet Kasir 3", "tablet lama mati"), { ...fxP, harusOk: true, hasil: samarId });
    await banding("pindah ke outlet lain", ...mp(SESI_HARIAN, RH_O2, "Tablet O2", "tablet lama mati"), fxP);
    await banding("pindah sesi lama", ...mp(SESI_LAMA, RH_O1B, "Tablet Kasir 2", "tablet lama mati"), fxP);
    await banding("pindah alasan pendek", ...mp(SESI_HARIAN, RH_O1B, "Tablet Kasir 2", "mati"), fxP);
    await banding("pindah oleh spv", ...mp(SESI_HARIAN, RH_O1B, "Tablet Kasir 2", "tablet lama mati", "spv"), fxP);
    const pindah = (aman: string, bersih: string | null) => `insert into matur_internal.pos_pindah(id, sesi_id, asal_id, tujuan_id, admin_id, alasan, aman_at, bersih_at) values ('${ID(1)}', '${SESI_HARIAN}', '${DEV_O1}', '${DEV_O1B}', '${id.owner}', 'uji pindah', '${aman}', ${bersih ? `'${bersih}'` : "null"})`;
    const sp = (rh: string, akui: boolean | null, siapa = "owner") => [siapa, ...rpc("selesaikan_pindah_pos", { p_id: ID(1), p_rahasia: rh, p_akui: akui }, { p_id: "uuid" })] as const;
    const fxS = fixture([rhO1b, pindah("2026-12-31 00:00:00+00", null)]);
    await banding("selesai tanpa akui", ...sp(RH_O1B, false), fxS);
    await banding("selesai akui risiko (PG produksi selalu galat)", ...sp(RH_O1B, true), fxS);
    await banding("selesai bersih", ...sp(RH_O1B, null), fixture([rhO1b, pindah("2099-01-01 00:00:00+00", "2026-12-31 02:00:00+00")]));
    await banding("selesai belum aman", ...sp(RH_O1B, true), fixture([rhO1b, pindah("2099-01-01 00:00:00+00", null)]));
    await banding("selesai perangkat salah", ...sp(RH_O2, true), { ...fixture([rhO1b, rhO2, pindah("2026-12-31 00:00:00+00", null)]) });
    await banding("selesai tak ada", ...sp(RH_O1B, true), {});
    const bp = (al: string, siapa = "owner") => [siapa, ...rpc("batal_pindah_pos", { p_id: ID(1), p_alasan: al }, { p_id: "uuid" })] as const;
    await banding("batal pindah", ...bp("salah pilih tablet"), { ...fxS, harusOk: true });
    await banding("batal alasan pendek", ...bp("abc"), fxS);
    await banding("batal kasir", ...bp("salah pilih tablet", "kasir1"), fxS);
  });

  it("gabung, kunci, perpanjang, tutup tim & tutup sesi lama", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const S = ID(10);
    const jam = (h: number) => new Date(Date.now() + h * 3600000).toISOString().replace("T", " ").slice(0, 19) + "+00";
    const sesiO2 = fixture([
      `insert into matur_internal.pos_perangkat_rahasia(perangkat_id, hash) values ('${DEV_O2}', '${sha(RH_O2)}')`,
      `insert into sesi_kas(id, mode, outlet_id, kasir_id, dibuka_at, modal_laci, pos_tim, perangkat_id, batas_at, rekap_status, pending_offline, kas_harian, tutup_otomatis) values ('${S}', 'asli', '${o2}', '${id.spv}', '${jam(-1)}', 100000, true, '${DEV_O2}', '${jam(1)}', 'sementara', 0, false, false)`,
      `insert into pos_tim_anggota(sesi_id, pengguna_id, absensi_id, nama) values ('${S}', '${id.kasir2}', 'b4f9b1ac-af5a-42aa-8880-1b2577e14770', 'Kasir Dua')`,
      `update matur_internal.pos_pin set kode = 'kasir-dua', pin_hash = '${H_PIN}' where pengguna_id = '${id.kasir2}'`,
      `delete from pesanan_draft where outlet_id = '${o2}'`,
    ]);
    const gb = (sesi: string, siapa: string) => [siapa, ...rpc("gabung_pos_tim", { p_sesi: sesi }, { p_sesi: "uuid" })] as const;
    await banding("gabung tanpa absen", ...gb(S, "spv"), sesiO2);
    await banding("gabung outlet lain", ...gb(S, "kasir1"), sesiO2);
    await banding("gabung sesi tak ada", ...gb(ID(97), "spv"), {});
    const kc = (o: string, dev: string, tok: string | null, siapa: string) => [siapa, ...rpc("kunci_pos_tim", { p_outlet: o, p_device: dev, p_token: tok }, { p_outlet: "uuid" })] as const;
    await banding("kunci tablet", ...kc(o1, "rahasia-uji", "token-uji", "kasir1"), ok);
    await banding("kunci tablet salah", ...kc(o1, "bukan", "token-uji", "kasir1"), {});
    const pp = (sesi: string, menit: number | null, al: string | null, siapa = "spv") => [siapa, ...rpc("perpanjang_pos_tim", { p_sesi: sesi, p_menit: menit, p_alasan: al }, { p_sesi: "uuid", p_menit: "int" })] as const;
    await banding("perpanjang 60", ...pp(S, 60, "ramai"), { ...sesiO2, harusOk: true });
    await banding("perpanjang lewat 20 jam", ...pp(S, 180, "ramai"), fixture([...sesiO2.pg.split(";\n").slice(1, -1), `update sesi_kas set batas_at = '${jam(18)}' where id = '${S}'`]));
    await banding("perpanjang 0", ...pp(S, 0, "ramai"), sesiO2);
    await banding("perpanjang kasir", ...pp(S, 30, "ramai", "kasir2"), sesiO2);
    await banding("perpanjang hrd", ...pp(S, 30, "ramai", "hrd"), sesiO2);
    const tt = (sesi: string, dev: string, kode: string, pin: string, aktual: number | null, cat: string | null, pend: string[] = [], siapa = "kasir2") =>
      [siapa, ...rpc("tutup_pos_tim", { p_sesi: sesi, p_device: dev, p_kode: kode, p_pin: pin, p_aktual: aktual, p_catatan: cat, p_pending: pend }, { p_sesi: "uuid", p_aktual: "bigint", p_pending: "uuid[]" })] as const;
    await banding("tutup tim pas", ...tt(S, RH_O2, "kasir-dua", "2468", 100000, null), { ...sesiO2, harusOk: true });
    await banding("tutup tim selisih + pending", ...tt(S, RH_O2, " Kasir-Dua ", "2468", 90000, "uang kurang", [ID(20), ID(21)]), { ...sesiO2, harusOk: true });
    await banding("tutup tim selisih tanpa catatan", ...tt(S, RH_O2, "kasir-dua", "2468", 90000, " "), sesiO2);
    await banding("tutup tim pin salah", ...tt(S, RH_O2, "kasir-dua", "1111", 100000, null), sesiO2);
    await banding("tutup tim pending ganda", ...tt(S, RH_O2, "kasir-dua", "2468", 100000, "x y z", [ID(20), ID(20)]), sesiO2);
    await banding("tutup tim tablet lain", ...tt(S, "rahasia-uji", "kasir-dua", "2468", 100000, null), sesiO2);
    await banding("tutup tim kas harian", ...tt(SESI_HARIAN, "rahasia-uji", "kasir-dua", "2468", 100000, null, [], "kasir1"), {});
    await banding("tutup tim draft", ...tt(S, RH_O2, "kasir-dua", "2468", 100000, null), fixture([...sesiO2.pg.split(";\n").slice(1, -2)]));
    const tl = (sesi: string, aktual: number | null, al: string | null, siapa = "owner") => [siapa, ...rpc("tutup_pos_lama", { p_sesi: sesi, p_aktual: aktual, p_alasan: al }, { p_sesi: "uuid", p_aktual: "bigint" })] as const;
    await banding("tutup sesi lama owner", ...tl(SESI_LAMA, 250000, "tutup manual"), ok);
    await banding("tutup sesi lama spv", ...tl(SESI_LAMA, 0, "uang sudah disetor", "spv"), ok);
    await banding("tutup sesi lama kasir", ...tl(SESI_LAMA, 0, "uang sudah", "kasir2"), {});
    await banding("tutup sesi lama alasan", ...tl(SESI_LAMA, 0, "x"), {});
    await banding("tutup sesi tim lewat lama", ...tl(SESI_HARIAN, 0, "tutup manual"), {});
  });
});
