// Uji pembanding M2 batch A: pengaturan POS & akses akun outlet. PG vs MySQL, semua di-ROLLBACK.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { hashBf, lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 60000;
const isoMy = (v: unknown) => String(v).replace(" ", "T") + "Z";

d("M2 batch A: pengaturan POS & akses outlet (PG vs MySQL)", async () => {
  const S = await import("../rpc/pengaturan-pos");
  const A = await import("../rpc/pos-akses");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const baris = async (sql: string, p: unknown[] = []) => (await u.p.query<RowDataPacket[]>(sql, p))[0];

  it("atur_alur_shift_pos", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const v1 = Number((await baris("SELECT versi FROM pos_kas_internal__aturan_shift WHERE outlet_id = ?", [o1]))[0].versi);
    const v2 = Number((await baris("SELECT versi FROM pos_kas_internal__aturan_shift WHERE outlet_id = ?", [o2]))[0]?.versi ?? 0);
    const s = (o: string, aktif: boolean | null, pin: string | null, versi: number | null) =>
      [`select atur_alur_shift_pos('${o}', ${aktif}, ${lit(pin)}, ${versi ?? "null"})`, (k: Konteks) => S.aturAlurShiftPos(k, { p_outlet: o, p_aktif: aktif, p_pin: pin, p_versi: versi })] as const;
    await banding("aktifkan + PIN baru", "owner", ...s(o1, true, "5678", v1), { harusOk: true });
    await banding("nonaktifkan tanpa PIN", "hrd", ...s(o1, false, "", v1), { harusOk: true });
    await banding("versi lama", "owner", ...s(o1, true, null, v1 + 5));
    await banding("PIN huruf", "owner", ...s(o1, true, "12ab", v1));
    const hapusO2 = { pg: `delete from pos_kas_internal.aturan_shift where outlet_id = '${o2}'`, my: async (c: PoolConnection) => { await c.query("DELETE FROM pos_kas_internal__aturan_shift WHERE outlet_id = ?", [o2]); } };
    await banding("outlet baru tanpa PIN", "owner", ...s(o2, true, null, 0), hapusO2);
    await banding("outlet baru dengan PIN", "gudang", ...s(o2, true, "4321", 0), { ...hapusO2, harusOk: true });
    await banding("outlet 2 ganti PIN", "gudang", ...s(o2, true, "4321", v2), { harusOk: true });
    await banding("kasir ditolak", "kasir1", ...s(o1, true, "5678", v1));
  });

  it("atur_modal_pos", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const sesi = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL", [o1]))[0].id as string;
    const s = (dv: string, j: number | null) => [`select atur_modal_pos('${sesi}', ${lit(dv)}, ${j ?? "null"})`, (k: Konteks) => S.aturModalPos(k, { p_sesi: sesi, p_device: dv, p_jumlah: j })] as const;
    await banding("modal", "tablet", ...s("rahasia-uji", 150000), { harusOk: true });
    await banding("modal nol", "tablet", ...s("rahasia-uji", 0), { harusOk: true });
    await banding("negatif", "tablet", ...s("rahasia-uji", -1));
    await banding("rahasia salah", "tablet", ...s("salah", 1000));
    await banding("bukan tablet", "kasir1", ...s("rahasia-uji", 1000));
    await banding("shift baru sudah ada", "tablet", ...s("rahasia-uji", 1000),
      { pg: `insert into pos_kas_internal.shift_baru(sesi_id, pic_id, nama, label, awal, request_id) values ('${sesi}', '${u.id.kasir1}', 'Kasir', 'Pagi', 0, gen_random_uuid())`,
        my: async (c) => { await c.query("INSERT INTO pos_kas_internal__shift_baru (id, sesi_id, pic_id, nama, label, awal, request_id, mulai_at) VALUES (UUID(), ?, ?, 'Kasir', 'Pagi', 0, UUID(), UTC_TIMESTAMP(6))", [sesi, u.id.kasir1]); } });
  });

  it("atur_posisi_jadwal / atur_posisi_outlet", { timeout: T }, async () => {
    const { banding, o1, id } = u;
    const shift = (await baris("SELECT id FROM shift_outlet WHERE outlet_id = ? LIMIT 1", [o1]))[0].id as string;
    const J = "0d000000-0000-4000-8000-000000000001";
    const pg = `insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, posisi) values ('${J}', '${o1}', '${shift}', '${id.kasir1}', '2026-12-28', 'Kasir')`;
    const my = async (c: PoolConnection) => { await c.query("INSERT INTO jadwal_shift (id, outlet_id, shift_id, pengguna_id, tanggal, posisi) VALUES (?, ?, ?, ?, '2026-12-28', 'Kasir')", [J, o1, shift, id.kasir1]); };
    const pj = (jid: string, pos: string | null) => [`select atur_posisi_jadwal('${jid}', ${lit(pos)})`, (k: Konteks) => S.aturPosisiJadwal(k, { p_id: jid, p_posisi: pos })] as const;
    await banding("posisi owner", "owner", ...pj(J, "  Bar  "), { pg, my, harusOk: true });
    await banding("posisi kosong spv", "spv", ...pj(J, "   "), { pg, my, harusOk: true });
    await banding("posisi kasir ditolak", "kasir1", ...pj(J, "Bar"), { pg, my });
    await banding("jadwal tidak ada", "owner", ...pj("0d000000-0000-4000-8000-000000000009", "Bar"));
    const po = (o: string, p: unknown) => [`select atur_posisi_outlet('${o}', ${lit(p)})`, (k: Konteks) => S.aturPosisiOutlet(k, { p_outlet: o, p_posisi: p })] as const;
    await banding("posisi outlet", "owner", ...po(o1, [{ nama: " Bar ", min: 2 }, { nama: "", min: 1 }, { nama: "Kitchen", min: 30 }, { nama: "Kasir" }, { nama: "Runner", min: "-3" }, "teks", { min: 1 }]), { harusOk: true });
    await banding("posisi kosong", "spv", ...po(o1, []), { harusOk: true });
    await banding("lebih dari 12", "owner", ...po(o1, Array.from({ length: 13 }, (_, i) => ({ nama: `P${i}` }))));
    await banding("bukan daftar", "owner", ...po(o1, { nama: "Bar" }));
    await banding("min pecahan", "owner", ...po(o1, [{ nama: "Bar", min: 2.5 }]));
    await banding("kasir ditolak", "kasir1", ...po(o1, []));
  });

  it("atur_qris_integrasi / atur_struk_outlet / atur_tampil_dashboard_pos / testing", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const q = (o: string, payload: string | null, dinamis: boolean | null) => [`select atur_qris_integrasi('${o}', 'https://qr.example/x', ${lit(payload)}, '  Ruma QR  ', ${dinamis}, '  BNI  ', ${lit("M".repeat(130))})`,
      (k: Konteks) => S.aturQrisIntegrasi(k, { p_outlet: o, p_url: "https://qr.example/x", p_payload: payload, p_nama: "  Ruma QR  ", p_dinamis: dinamis, p_penyedia: "  BNI  ", p_merchant: "M".repeat(130) })] as const;
    await banding("qris dinamis", "owner", ...q(o1, "000201010212", true), { harusOk: true });
    await banding("qris kosong statis", "gudang", ...q(o2, "", null), { harusOk: true });
    await banding("qris salah", "owner", ...q(o1, "999", false));
    await banding("qris outlet tidak ada", "owner", ...q("0d000000-0000-4000-8000-000000000009", null, false));
    await banding("qris kasir ditolak", "kasir1", ...q(o1, null, false));

    const st = (p: unknown) => [`select atur_struk_outlet(${lit(p)})`, (k: Konteks) => S.aturStrukOutlet(k, { p: p as never })] as const;
    await banding("struk ubah", "owner", ...st({ outlet_id: o1, judul: "  ", alamat: " Jl. A ", wifi: 123, tampil_logo: "false", lain: true }), { harusOk: true });
    await banding("struk outlet 2", "gudang", ...st({ outlet_id: o2, judul: "RUMA 2", tampil_logo: true }), { harusOk: true });
    await banding("struk outlet hapus baris", "adminpusat", ...st({ outlet_id: o2 }), { harusOk: true, pg: `delete from struk_outlet where outlet_id = '${o2}'`, my: async (c) => { await c.query("DELETE FROM struk_outlet WHERE outlet_id = ?", [o2]); } });
    await banding("struk alamat kepanjangan", "owner", ...st({ outlet_id: o1, alamat: "x".repeat(201) }));
    await banding("struk logo salah", "owner", ...st({ outlet_id: o1, tampil_logo: "mungkin" }));
    await banding("struk uuid salah", "owner", ...st({ outlet_id: "bukan-uuid" }));
    await banding("struk tanpa outlet", "owner", ...st({}));
    await banding("struk hrd ditolak", "hrd", ...st({ outlet_id: o1 }));

    const tampil = Boolean(Number((await baris("SELECT tampil_dashboard_pos t FROM outlet WHERE id = ?", [o1]))[0].t));
    const td = (o: string, seb: boolean | null, ta: boolean | null) => [`select atur_tampil_dashboard_pos('${o}', ${seb}, ${ta})`, (k: Konteks) => S.aturTampilDashboardPos(k, { p_outlet: o, p_sebelum: seb, p_tampil: ta })] as const;
    await banding("tampil ubah", "owner", ...td(o1, tampil, !tampil), { harusOk: true });
    await banding("tampil sudah berubah", "adminpusat", ...td(o1, !tampil, tampil));
    await banding("tampil null", "owner", ...td(o1, null, true));
    await banding("tampil hrd ditolak", "hrd", ...td(o1, tampil, !tampil));
    await banding("atur_testing_pos", "owner", `select atur_testing_pos('${o1}', true, now())`, () => S.aturTestingPos());
    await banding("status_testing_pos", "kasir1", `select status_testing_pos('${o1}')`, () => S.statusTestingPos());
  });

  it("akses akun outlet: simpan / hapus / lihat sandi / simpan sandi lama", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const H = hashBf("sandi-outlet-uji");
    const ak = (await baris("SELECT diubah_at FROM matur_internal__pos_outlet_akses WHERE outlet_id = ?", [o1]))[0];
    const V = isoMy(ak.diubah_at);
    const siap = {
      pg: `update matur_internal.pos_outlet_akses set username = 'outlet-satu', password_hash = ${lit(H)} where outlet_id = '${o1}'; update matur_internal.pos_outlet_akses set username = 'outlet-dua' where outlet_id = '${o2}'`,
      my: async (c: PoolConnection) => {
        await c.query("UPDATE matur_internal__pos_outlet_akses SET username = 'outlet-satu', password_hash = ?, password_secret_id = NULL WHERE outlet_id = ?", [H, o1]);
        await c.query("UPDATE matur_internal__pos_outlet_akses SET username = 'outlet-dua' WHERE outlet_id = ?", [o2]);
      },
    };
    const sa = (o: string, un: string | null, pw: string | null, aktif: boolean | null, baru: boolean | null, v: string | null) =>
      [`select simpan_akses_pos_outlet('${o}', ${lit(un)}, ${lit(pw)}, ${aktif}, ${baru}, ${lit(v)})`,
        (k: Konteks) => S.simpanAksesPosOutlet(k, { p_outlet: o, p_username: un, p_password: pw, p_aktif: aktif, p_baru: baru, p_versi: v })] as const;
    await banding("edit + password", "owner", ...sa(o1, " Outlet.Satu ", "sandibaru-123", true, false, V), { ...siap, harusOk: true });
    await banding("edit tanpa password, nonaktif", "hrd", ...sa(o1, "outlet-satu", "", false, false, V), { ...siap, harusOk: true });
    await banding("edit versi lama", "owner", ...sa(o1, "outlet-satu", "", true, false, "2020-01-01T00:00:00Z"), siap);
    await banding("tambah saat sudah ada", "owner", ...sa(o1, "outlet-satu", "sandibaru-123", true, true, null), siap);
    await banding("username dipakai outlet lain", "owner", ...sa(o1, "outlet-dua", "", true, false, V), siap);
    await banding("username salah", "owner", ...sa(o1, "ab", "", true, false, V), siap);
    await banding("password pendek", "owner", ...sa(o1, "outlet-satu", "pendek", true, false, V), siap);
    await banding("pilihan null", "owner", ...sa(o1, "outlet-satu", "", true, null, V), siap);
    await banding("tambah setelah dihapus", "adminpusat", ...sa(o1, "outlet-baru", "sandibaru-123", true, true, null),
      { harusOk: true, pg: siap.pg + `; update matur_internal.pos_outlet_akses set deleted_at = now() where outlet_id = '${o1}'`,
        my: async (c) => { await siap.my(c); await c.query("UPDATE matur_internal__pos_outlet_akses SET deleted_at = UTC_TIMESTAMP(6) WHERE outlet_id = ?", [o1]); } });
    await banding("kasir ditolak", "kasir1", ...sa(o1, "outlet-satu", "", true, false, V), siap);

    const ha = (v: string | null) => [`select hapus_akses_pos_outlet('${o1}', ${lit(v)})`, (k: Konteks) => S.hapusAksesPosOutlet(k, { p_outlet: o1, p_versi: v })] as const;
    await banding("hapus akses", "owner", ...ha(V), { ...siap, harusOk: true });
    await banding("hapus versi lama", "owner", ...ha("2020-01-01T00:00:00Z"), siap);
    await banding("hapus kasir ditolak", "kasir1", ...ha(V), siap);

    const pgSandi = siap.pg + `; select matur_internal.simpan_sandi_pos('${o1}', 'sandi-outlet-uji')`;
    const mySandi = async (c: PoolConnection) => { await siap.my(c); await A.simpanSandiPos({ c, uid: null }, o1, "sandi-outlet-uji"); };
    const ls = [`select lihat_sandi_pos_outlet('${o1}')`, (k: Konteks) => S.lihatSandiPosOutlet(k, { p_outlet: o1 })] as const;
    await banding("lihat belum tersimpan", "owner", ...ls, siap);
    await banding("lihat tersimpan", "hrd", ...ls, { pg: pgSandi, my: mySandi, harusOk: true });
    await banding("lihat kasir ditolak", "kasir1", ...ls, { pg: pgSandi, my: mySandi });

    const sl = (s: string | null, v: string | null) => [`select simpan_sandi_pos_lama('${o1}', ${lit(s)}, ${lit(v)})`, (k: Konteks) => S.simpanSandiPosLama(k, { p_outlet: o1, p_sandi: s, p_versi: v })] as const;
    await banding("sandi lama benar", "owner", ...sl("sandi-outlet-uji", V), { ...siap, harusOk: true });
    await banding("sandi lama benar (sudah tersimpan)", "gudang", ...sl("sandi-outlet-uji", V), { pg: pgSandi, my: mySandi, harusOk: true });
    await banding("sandi lama salah", "owner", ...sl("salah", V), siap);
    await banding("sandi lama versi", "owner", ...sl("sandi-outlet-uji", null), siap);
  });
});
