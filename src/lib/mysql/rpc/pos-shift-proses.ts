// M2 batch K: alur shift opsional — proses (mulai/serah/tutup/draft/lanjut dengan PIN outlet) dan laporan shift.
import { GalatRpc, q, satu, sekarangMysql, type Konteks } from "./dasar";
import { randomUUID } from "node:crypto";
import { bolehOutlet } from "./izin";
import { catatLog, jsonbTeks, keJsonPg, kunci, peranDiOutlet, sha256 } from "./umum";
import { adminPosOutlet, cocokBf } from "./pos-akses";
import { perangkatLangsung, siapkanLangsung } from "./pos-checkout";
import { kasRingkas } from "./kas";
import { ringkasShift, rosterShift, tutupLangsung } from "./pos-shift";
import { bigintPg, elemen, teks, uuidPg } from "./cast-pg";
import { ubah } from "./tulis";

type Json = Record<string, unknown>;
const kiri = (v: string, n: number) => [...v].slice(0, n).join("");
const urutKunci = (o: Json) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => Buffer.from(a).length - Buffer.from(b).length || Buffer.compare(Buffer.from(a), Buffer.from(b))));

/** pos_kas_internal.verifier_pin(o, d, pin) — null bila cocok, selain itu pesan galat (percobaan tetap tercatat). */
async function verifierPin(k: Konteks, o: string, d: string, pin: string | null) {
  const dev = await perangkatLangsung(k, o, d);
  if (!dev) throw new GalatRpc("Akun perangkat tidak sesuai");
  const a = await satu(k, "SELECT pin_hash FROM pos_kas_internal__aturan_shift WHERE outlet_id = ?", [o]);
  await k.c.query("INSERT IGNORE INTO pos_kas_internal__pin_percobaan (perangkat_id) VALUES (?)", [dev]);
  const p = (await satu(k, "SELECT jumlah, sejak < UTC_TIMESTAMP(6) - INTERVAL 1 MINUTE basi FROM pos_kas_internal__pin_percobaan WHERE perangkat_id = ? FOR UPDATE", [dev]))!;
  let jumlah = Number(p.jumlah);
  if (Number(p.basi) === 1) { await k.c.query("UPDATE pos_kas_internal__pin_percobaan SET jumlah = 0, sejak = UTC_TIMESTAMP(6) WHERE perangkat_id = ?", [dev]); jumlah = 0; }
  if (jumlah >= 8) return "Terlalu banyak percobaan PIN. Tunggu satu menit lalu coba lagi";
  if (a?.pin_hash == null || pin == null || !cocokBf(pin, a.pin_hash)) {
    await k.c.query("UPDATE pos_kas_internal__pin_percobaan SET jumlah = jumlah + 1 WHERE perangkat_id = ?", [dev]);
    return "PIN outlet tidak sesuai";
  }
  await k.c.query("UPDATE pos_kas_internal__pin_percobaan SET jumlah = 0 WHERE perangkat_id = ?", [dev]);
  return null;
}

const buka = (k: Konteks, dev: string | null, sesi: string, hash: string) =>
  k.c.query("INSERT INTO pos_kas_internal__shift_unlock (perangkat_id, sesi_id, token_hash) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash)", [dev, sesi, hash]);

/** pos_kas_internal.modal_langsung(sid, rahasia, jumlah) */
async function modalLangsung(k: Konteks, sid: string, d: string, jumlah: number) {
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [sid]);
  if (!s || !(await perangkatLangsung(k, s.outlet_id as string, d))) throw new GalatRpc("Kas bukan milik outlet akun ini");
  if (s.ditutup_at != null || jumlah < 0 || jumlah > 1e12) throw new GalatRpc("Modal/kas tidak valid");
  await ubah(k, "sesi_kas", "id = ?", [sid], { modal_laci: jumlah });
  await catatLog(k, "atur_modal_pos", "sesi_kas", sid, { modal: s.modal_laci == null ? null : Number(s.modal_laci) }, { modal: jumlah });
}

/** proses_alur_shift_pos(p_outlet, p_device, p_token, p) → pos_kas_internal.proses_shift */
export async function prosesAlurShiftPos(k: Konteks, a: { p_outlet: string; p_device: string | null; p_token: string | null; p: Json | null }) {
  const o = a.p_outlet, d = a.p_device as string, t = a.p_token, p = (a.p ?? null) as Json;
  // variabel deklarasi PG dievaluasi lebih dulu (cast request_id)
  const alasan = (teks(p?.alasan) ?? "").replace(/^ +| +$/g, "");
  const req = uuidPg(p?.request_id);
  const aksi = teks(p?.aksi);
  if (!(await perangkatLangsung(k, o, d ?? undefined))) throw new GalatRpc("Masuk kembali dengan akun outlet");
  await kunci(k, `pos-outlet:${o}`);
  if (req == null) throw new GalatRpc("Identitas permintaan wajib");
  if (Buffer.byteLength(jsonbTeks(p)) > 64000) throw new GalatRpc("Catatan terlalu panjang");
  const lap = p.laporan === undefined ? {} : p.laporan;
  if (lap === null || typeof lap !== "object") throw new GalatRpc("cannot delete from scalar");
  if (Array.isArray(lap)) throw new GalatRpc("Format laporan tidak valid");
  const L = lap as Json;
  const nta = bigintPg(L.non_tunai_aktual);
  const notes: Json = { stok: kiri(teks(L.stok) ?? "", 6000), barang: kiri(teks(L.barang) ?? "", 6000), order: kiri(teks(L.order) ?? "", 6000), non_tunai_aktual: nta };
  if (nta != null && (nta < 0 || nta > 1e12)) throw new GalatRpc("Non tunai aktual tidak valid");
  const { pin: _pin, ...tanpaPin } = p;
  const hashReq = sha256(jsonbTeks(tanpaPin));
  const tok = sha256(t || d);
  const lama = await satu(k, "SELECT * FROM pos_kas_internal__shift_baru WHERE request_id = ?", [req]);
  if (lama) {
    if (!(await satu(k, "SELECT 1 FROM sesi_kas WHERE id = ? AND outlet_id = ?", [lama.sesi_id, o]))) throw new GalatRpc("Permintaan tidak sesuai outlet");
    if (lama.request_hash !== hashReq) throw new GalatRpc("Identitas permintaan sudah dipakai untuk data lain");
    if (aksi === "mulai") {
      const e = await verifierPin(k, o, d, teks(p.pin));
      if (e != null) return { error: e };
      await buka(k, await perangkatLangsung(k, o, d), lama.sesi_id as string, tok);
    }
    return { ok: true, id: lama.id };
  }
  // Penutupan retry memakai request tersimpan pada laporan.
  if (await satu(k, `SELECT 1 FROM pos_kas_internal__shift_baru b JOIN sesi_kas sk ON sk.id = b.sesi_id WHERE sk.outlet_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(b.laporan, '$.request_tutup')) = ?`, [o, req])) return { ok: true };
  // pos_kas_internal.status_shift
  const r = await siapkanLangsung({ ...k, sekarang: new Date() }, o, d, t ?? undefined);
  const s = r.sesi.id as string;
  const aturan = await satu(k, "SELECT aktif, diubah_at FROM pos_kas_internal__aturan_shift WHERE outlet_id = ?", [o]);
  const sh0 = await satu(k, "SELECT id FROM pos_kas_internal__shift_baru WHERE sesi_id = ? AND selesai_at IS NULL LIMIT 1", [s]);
  const alur = Boolean(sh0) || (Number(aturan?.aktif ?? 0) === 1 && aturan?.diubah_at != null && String(r.sesi.dibuka_at) >= String(aturan.diubah_at));
  const boleh = alur && Boolean(sh0) && Boolean(await satu(k, "SELECT 1 FROM pos_kas_internal__shift_unlock WHERE sesi_id = ? AND perangkat_id <=> ? AND token_hash = ?", [s, await perangkatLangsung(k, o, d), tok]));
  if (!alur) throw new GalatRpc("Alur shift mulai berlaku setelah kas berjalan ditutup");
  const sh = await satu(k, "SELECT * FROM pos_kas_internal__shift_baru WHERE sesi_id = ? AND selesai_at IS NULL LIMIT 1 FOR UPDATE", [s]);
  if (aksi != null && ["serah", "tutup", "draft"].includes(aksi) && !boleh) throw new GalatRpc("Masukkan PIN outlet untuk melanjutkan shift dahulu");
  if (uuidPg(p.shift_id) !== ((sh?.id as string | undefined) ?? null)) throw new GalatRpc("Shift sudah berubah. Muat ulang untuk melanjutkan");
  if (aksi == null || !["mulai", "serah", "tutup", "draft", "lanjut"].includes(aksi)) throw new GalatRpc("Aksi tidak dikenal");
  if (aksi === "draft") {
    if (!sh) throw new GalatRpc("Belum ada shift");
    await k.c.query("UPDATE pos_kas_internal__shift_baru SET laporan = ? WHERE id = ?", [JSON.stringify(notes), sh.id]);
    return { ok: true };
  }
  let dev: string | null = null, pic: string | null = null, nama: string | null = null, label: string | null = null;
  if (aksi === "mulai" || aksi === "serah" || aksi === "lanjut") {
    dev = await perangkatLangsung(k, o, d);
    const e = await verifierPin(k, o, d, teks(p.pin));
    if (e != null) return { error: e };
    if (aksi === "lanjut") {
      if (!sh) throw new GalatRpc("Shift sudah berubah. Muat ulang");
      await buka(k, dev, s, tok);
      return { ok: true, id: sh.id };
    }
    pic = uuidPg(p.pic_id);
    const u = await satu(k, `SELECT id, nama FROM pengguna WHERE id = ? AND status = 'aktif' AND NOT akun_tablet
      AND EXISTS (SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ? AND peran IN ('kasir', 'barista', 'spv'))`, [pic, pic, o]);
    if (!u) throw new GalatRpc("Pilih staf aktif outlet");
    nama = u.nama as string;
    label = ((await rosterShift(k, o)).find((x) => x.id === pic && x.terjadwal)?.label as string | undefined) ?? null;
    if (label == null && [...alasan].length < 3) throw new GalatRpc("Isi alasan memilih petugas pengganti");
    label ??= "Pengganti";
  }
  let baru: string | null = null, fisik: number | null;
  if (aksi === "mulai") {
    if (sh || (await satu(k, "SELECT 1 FROM pos_kas_internal__shift_baru WHERE sesi_id = ?", [s]))) throw new GalatRpc("Shift sudah dimulai");
    fisik = bigintPg(p.modal);
    if (fisik == null || fisik < 0 || fisik > 1e12) throw new GalatRpc("Isi modal awal yang valid");
    await modalLangsung(k, s, d, fisik);
    baru = randomUUID();
    await k.c.query("INSERT INTO pos_kas_internal__shift_baru (id, sesi_id, pic_id, nama, label, awal, alasan, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [baru, s, pic, nama, label, fisik, alasan, req]);
  } else {
    if (!sh) throw new GalatRpc("Belum ada shift aktif");
    fisik = bigintPg(p.aktual);
    const h = (await ringkasShift(k, sh.id as string))!;
    if (fisik == null || fisik < 0 || fisik > 1e12) throw new GalatRpc("Isi uang fisik termasuk modal");
    const cat = teks(p.catatan);
    if (fisik !== (h.seharusnya == null ? null : Number(h.seharusnya)) && [...(cat ?? "").replace(/^ +| +$/g, "")].length < 3) throw new GalatRpc("Isi catatan selisih kas");
    const w = new Date();
    await k.c.query("UPDATE pos_kas_internal__shift_baru SET selesai_at = ?, aktual = ?, catatan = ?, laporan = ? WHERE id = ?", [sekarangMysql(w), fisik, kiri(cat ?? "", 1000), JSON.stringify({ ...notes, request_tutup: req }), sh.id]);
    if (aksi === "serah") {
      baru = randomUUID();
      await k.c.query("INSERT INTO pos_kas_internal__shift_baru (id, sesi_id, pic_id, nama, label, mulai_at, awal, alasan, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", [baru, s, pic, nama, label, sekarangMysql(w), fisik, alasan, req]);
    } else {
      const pend = p.pending == null ? [] : (elemen(p.pending).map((x) => uuidPg(x)) as string[]);
      await tutupLangsung(k, s, d, fisik, cat, pend);
    }
  }
  if (baru) {
    await buka(k, dev, s, tok);
    const tim = (await rosterShift(k, o)).filter((x) => x.id === pic || (x.terjadwal && x.label === label)).map((x) => ({ id: x.id, nama: x.nama }));
    await k.c.query("UPDATE pos_kas_internal__shift_baru SET request_hash = ?, tim = ? WHERE id = ?", [hashReq, JSON.stringify(tim), baru]);
  }
  await catatLog(k, `shift_pos_${aksi}`, "sesi_kas", s, null, { shift_id: baru ?? sh!.id, pic_id: pic, aktual: fisik });
  return { ok: true, id: baru ?? sh!.id };
}

/** laporan_alur_shift_pos(p_outlet, p_device, p_sesi) → pos_kas_internal.laporan_shift */
export async function laporanAlurShiftPos(k: Konteks, a: { p_outlet: string; p_device: string | null; p_sesi: string }) {
  const o = a.p_outlet, sid = a.p_sesi;
  if (!(await perangkatLangsung(k, o, a.p_device ?? undefined)) && !(await adminPosOutlet(k, o)) && !((await peranDiOutlet(k, o, ["kasir", "barista", "spv"])) && (await bolehOutlet(k, o))))
    throw new GalatRpc("Tidak berwenang");
  if (!(await satu(k, "SELECT 1 FROM sesi_kas WHERE id = ? AND outlet_id = ?", [sid, o]))) throw new GalatRpc("Kas tidak sesuai outlet");
  const h = (await kasRingkas(k, sid))!;
  const bayar = await q(k, `SELECT IF(t.kanal NOT IN ('langsung', 'tumbler', 'offline', 'dine_in', 'takeaway'), t.kanal, p.metode) label, CAST(SUM(p.nominal) AS SIGNED) total
    FROM pembayaran p JOIN transaksi t ON t.id = p.transaksi_id WHERE t.sesi_kas_id = ? AND t.status = 'lunas' AND p.metode <> 'tunai' GROUP BY 1`, [sid]);
  const sesi = (await satu(k, "SELECT * FROM sesi_kas WHERE id = ?", [sid]))!;
  const shifts = [];
  for (const x of await q(k, "SELECT id FROM pos_kas_internal__shift_baru WHERE sesi_id = ? ORDER BY mulai_at", [sid])) shifts.push(await ringkasShift(k, x.id as string));
  const keluar = await q(k, "SELECT keterangan, jumlah FROM biaya_outlet WHERE sesi_kas_id = ? AND sumber = 'laci' AND deleted_at IS NULL ORDER BY created_at", [sid]);
  const kanal = await q(k, "SELECT kanal, CAST(SUM(total) AS SIGNED) total FROM transaksi WHERE sesi_kas_id = ? AND status = 'lunas' GROUP BY kanal", [sid]);
  const datang = [];
  for (const kr of await q(k, `SELECT kk.id, kk.nomor, CAST(kk.tanggal AS CHAR) tanggal, kk.status FROM kiriman kk JOIN sesi_kas s ON s.id = ?
      WHERE kk.outlet_id = ? AND kk.deleted_at IS NULL AND kk.diterima_at >= s.dibuka_at AND (s.ditutup_at IS NULL OR kk.diterima_at <= s.ditutup_at) ORDER BY kk.created_at`, [sid, o])) {
    const items = await q(k, "SELECT nama, CAST(qty_diterima AS CHAR) qty, satuan, catatan FROM item_kiriman WHERE kiriman_id = ?", [kr.id]);
    datang.push({ nomor: kr.nomor, tanggal: kr.tanggal, status: kr.status, items: items.map((i) => ({ nama: i.nama, qty: i.qty == null ? null : Number(i.qty), satuan: i.satuan, catatan: i.catatan ?? null })) });
  }
  const sementara = Boolean(await satu(k, "SELECT 1 FROM pos_perangkat WHERE outlet_id = ? AND status = 'aktif' AND (antrean_jumlah > 0 OR antrean_at IS NULL OR antrean_at < UTC_TIMESTAMP(6) - INTERVAL 2 MINUTE)", [o]))
    || Boolean(await satu(k, "SELECT 1 FROM matur_internal__pos_pending WHERE sesi_id = ?", [sid]));
  return {
    outlet: (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [o]))?.nama ?? null,
    pembayaran: urutKunci(Object.fromEntries(bayar.map((x) => [x.label, Number(x.total)]))),
    kas: h,
    sesi: { ...keJsonPg("sesi_kas", sesi), selisih: sesi.fisik_akhir == null || h.seharusnya == null ? null : Number(sesi.fisik_akhir) - Number(h.seharusnya) },
    shifts,
    pengeluaran: keluar.map((x) => ({ keterangan: x.keterangan, jumlah: Number(x.jumlah) })),
    kanal: urutKunci(Object.fromEntries(kanal.map((x) => [x.kanal, Number(x.total)]))),
    barang_datang: datang,
    sementara,
  };
}
