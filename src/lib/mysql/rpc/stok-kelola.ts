// M3b: port kelola_stok_outlet (stok_outlet_internal.perintah) dan laporan_stok_outlet (stok_outlet_internal.laporan).
import { catatOutlet } from "../siaran";
import { randomUUID } from "node:crypto";
import { aturanTutupBuku, awalOp, GalatRpc, keUtcMikro, q, satu, tambahHari, tglOp, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog, keJsonPg, kunci, peranDiOutlet, urutNama, waktuPgJson } from "./umum";
import { boolPg, numericPg, tanggalPg, teks, uuidPg } from "./cast-pg";
import { sisip, ubah } from "./tulis";
import { geserStok } from "./pos-checkout";
import { lihatStokOutlet, penggunaAktif, stokPusat } from "./stok-outlet";

type Json = Record<string, unknown>;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const numNull = (v: unknown) => (v == null ? null : Number(v));
const waktu = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const urutTeks = (a: unknown, b: unknown) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : urutNama(a, b));
const trimPg = (s: string | null) => (s == null ? null : s.replace(/^ +| +$/g, ""));
const panjang = (s: string) => [...s].length;
const des = async (k: Konteks, ekspr: string, p: unknown[]) => String((await satu(k, `SELECT CAST(${ekspr} AS CHAR) v`, p))!.v);
const D = "CAST(? AS DECIMAL(38,10))";

/** stok_outlet_internal.kelola(o) */
async function kelolaStok(k: Konteks, o: string | null) {
  return (await lihatStokOutlet(k, o)) && ((await stokPusat(k)) || (o != null && (await peranDiOutlet(k, o, ["spv"]))));
}
/** INSERT stok (…, 0) ON CONFLICT DO NOTHING + trigger log_stok */
async function pastikanStok(k: Konteks, o: string, b: string) {
  if (await satu(k, "SELECT 1 FROM stok WHERE mode = 'asli' AND outlet_id = ? AND bahan_id = ?", [o, b])) return;
  const id = randomUUID();
  await k.c.query("INSERT INTO stok (id, mode, outlet_id, bahan_id, jumlah) VALUES (?, 'asli', ?, ?, 0)", [id, o, b]);
  await catatOutlet(k, o, ["stok"]);
  await catatLog(k, "create", "stok", id, null, keJsonPg("stok", (await satu(k, "SELECT * FROM stok WHERE id = ?", [id]))!));
}
const bahanAktif = (k: Konteks, b: string | null) => (b == null ? undefined : satu(k, "SELECT * FROM bahan WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [b]));

/** q <> round(q, 3) untuk teks numerik */
function lebih3Desimal(s: string) {
  const t = s.trim().toLowerCase();
  if (t.includes("e")) { const n = Number(t); return Math.round(n * 1000) / 1000 !== n; }
  const f = t.split(".")[1] ?? "";
  return /[1-9]/.test(f.slice(3));
}

/** kelola_stok_outlet(p) */
export async function kelolaStokOutlet(k: Konteks, a: { p: unknown }) {
  const p = (a.p ?? null) as Json | null;
  const get = (x: string) => (p && typeof p === "object" && !Array.isArray(p) ? p[x] : undefined);
  const req = uuidPg(get("request_id"));
  const op = teks(get("aksi"));
  let o = uuidPg(teks(get("outlet_id")) === "" ? null : get("outlet_id"));
  const b = uuidPg(teks(get("bahan_id")) === "" ? null : get("bahan_id"));
  const als = trimPg(teks(get("alasan")));
  const photo = teks(get("foto")) ?? "";
  if (!(await penggunaAktif(k))) throw new GalatRpc("Silakan login kembali");
  const pTeks = JSON.stringify(p);
  if (Buffer.byteLength(pTeks) > 50000 || req == null || panjang(als ?? "") < 3 || panjang(als!) > 1000) throw new GalatRpc("Isi alasan/catatan minimal 3 huruf");
  await kunci(k, `stok-outlet:${req}`);
  const ada = await satu(k, "SELECT hasil FROM stok_outlet_internal__perintah WHERE id = ? AND pengguna = ? AND JSON_EQUALS(payload, ?)", [req, k.uid, pTeks]);
  if (ada?.hasil != null) return typeof ada.hasil === "string" ? JSON.parse(ada.hasil) : ada.hasil;
  if (await satu(k, "SELECT 1 FROM stok_outlet_internal__perintah WHERE id = ?", [req])) throw new GalatRpc("Permintaan sudah dipakai untuk isi berbeda");
  let x: Json | undefined, tr: Json | undefined;
  if (op === "proses_restock" || op === "batal_restock") {
    x = await satu(k, "SELECT * FROM permintaan_stok_outlet WHERE id = ? FOR UPDATE", [uuidPg(get("id"))]); o = (x?.outlet_id as string) ?? null;
  } else if (op === "terima_transfer" || op === "batal_transfer") {
    tr = await satu(k, "SELECT * FROM transfer_stok_terima WHERE id = ? FOR UPDATE", [uuidPg(get("id"))]); o = (tr?.asal as string) ?? null;
  }
  if (op === "terima_transfer") { if (!(await kelolaStok(k, (tr?.tujuan as string) ?? null))) throw new GalatRpc("Hanya petugas outlet tujuan yang dapat menerima"); }
  else if (op === "batal_transfer") { if (!((await kelolaStok(k, (tr?.asal as string) ?? null)) || (await kelolaStok(k, (tr?.tujuan as string) ?? null)))) throw new GalatRpc("Tidak diizinkan"); }
  else if (!(await kelolaStok(k, o))) throw new GalatRpc("Tidak diizinkan mengubah stok outlet ini");
  if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [o]))) throw new GalatRpc("Outlet tidak tersedia");
  let kid: string | null = null;
  if (op === "setelan" || op === "koreksi" || op === "waste") {
    const bn = await bahanAktif(k, b);
    if (!bn) throw new GalatRpc("Bahan tidak tersedia");
    if (op === "setelan") {
      const mt = teks(get("minimum")); const mq = numericPg(mt);
      if (mq == null || mq < 0 || mq > 1e9 || lebih3Desimal(mt!)) throw new GalatRpc("Stok minimum tidak valid; maksimal 3 desimal");
      const aktif = boolPg(get("aktif")) ?? true;
      const min = await des(k, D, [mt!.trim()]);
      const kini = new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
      if (await satu(k, "SELECT 1 FROM setelan_stok_outlet WHERE outlet_id = ? AND bahan_id = ?", [o, b]))
        await ubah(k, "setelan_stok_outlet", "outlet_id = ? AND bahan_id = ?", [o, b], { aktif, minimum: min, alasan: als, diubah_oleh: k.uid, diubah_at: kini }, ["outlet_id", "bahan_id"]);
      else await sisip(k, "setelan_stok_outlet", { outlet_id: o, bahan_id: b, aktif, minimum: min, alasan: als, diubah_oleh: k.uid });
    } else {
      const jt = teks(get("jumlah")); const qn = numericPg(jt);
      if (qn == null || qn < 0 || qn > 1e9 || lebih3Desimal(jt!) || (op === "waste" && qn === 0)) throw new GalatRpc("Jumlah tidak valid; maksimal 3 desimal");
      await pastikanStok(k, o!, b!);
      const lama = String((await satu(k, "SELECT jumlah FROM stok WHERE mode = 'asli' AND outlet_id = ? AND bahan_id = ? FOR UPDATE", [o, b]))!.jumlah);
      const sbt = teks(get("stok_sebelum")); const sb = numericPg(sbt);
      if (sbt == null || Number(lama) !== sb) throw new GalatRpc("Stok berubah. Muat ulang dan periksa jumlah terbaru");
      if (op === "waste" && qn > Number(lama)) throw new GalatRpc("Waste melebihi stok tersedia");
      if (photo !== "" && (!photo.startsWith(`${o}/${k.uid}/`) || !(await fotoAda(k, photo)))) throw new GalatRpc("Bukti foto tidak tersedia");
      const geser = op === "waste" ? await des(k, `-${D}`, [jt!.trim()]) : await des(k, `${D} - ${D}`, [jt!.trim(), lama]);
      await geserStok(k, "asli", o!, b!, geser, op === "waste" ? "waste" : "koreksi", req, als);
      await catatLog(k, `stok_outlet_${op}`, "mutasi_stok", req, null, { outlet_id: o, bahan_id: b, sebelum: Number(lama), jumlah: qn, alasan: als, foto: photo });
    }
  } else if (op === "restock" || op === "transfer") {
    const items = get("items");
    if (!Array.isArray(items) || items.length < 1 || items.length > 50) throw new GalatRpc("Pilih 1-50 bahan");
    const seen = new Set<string>(); const arr: Json[] = [];
    for (const it of items as Json[]) {
      const g = (z: string) => (it && typeof it === "object" && !Array.isArray(it) ? it[z] : undefined);
      const bid = uuidPg(g("bahan_id")); const jt = teks(g("jumlah")); const qn = numericPg(jt);
      const bn = await bahanAktif(k, bid);
      if (!bn || seen.has(bid!) || qn == null || qn <= 0 || qn > 1e9 || lebih3Desimal(jt!)) throw new GalatRpc("Bahan/jumlah tidak valid atau berulang");
      if (await satu(k, "SELECT 1 FROM setelan_stok_outlet WHERE outlet_id = ? AND bahan_id = ? AND NOT aktif", [o, bid])) throw new GalatRpc("Aktifkan bahan pada outlet dahulu");
      seen.add(bid!); arr.push({ bahan_id: bid, nama: bn.nama, satuan: bn.satuan_pakai, jumlah: qn });
    }
    if (op === "restock") await sisip(k, "permintaan_stok_outlet", { id: req, outlet_id: o, items: JSON.stringify(arr), catatan: als, oleh: k.uid });
    else {
      const ke = uuidPg(get("tujuan"));
      if (ke === o || !(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [ke]))) throw new GalatRpc("Pilih outlet tujuan berbeda");
      await sisip(k, "transfer_stok_terima", { id: req, asal: o, tujuan: ke, items: JSON.stringify(arr), catatan: als, oleh: k.uid });
    }
  } else if (op === "proses_restock" || op === "batal_restock") {
    if (!x || x.status !== "diminta") throw new GalatRpc("Permintaan sudah diproses atau dibatalkan");
    if (op === "proses_restock") {
      if (!(await stokPusat(k))) throw new GalatRpc("Hanya Gudang/Pusat yang memproses");
      const nama = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null;
      const kr = await sisip(k, "kiriman", { outlet_id: o, tanggal: tglOp(new Date(), await aturanTutupBuku(k)), catatan: `Restock ${x.id}: ${als}`, pengirim: nama });
      kid = String(kr.id);
      const xi = (typeof x.items === "string" ? JSON.parse(x.items) : x.items) as Json[];
      for (const it of xi) {
        const bn = await bahanAktif(k, uuidPg(it.bahan_id));
        if (!bn || bn.satuan_pakai !== (it.satuan == null ? null : teks(it.satuan)) || Number(bn.konversi) <= 0) throw new GalatRpc("Bahan atau konversi sudah berubah/tidak tersedia");
        const qty = await des(k, `CAST(? AS DECIMAL(65,30)) / CAST(? AS DECIMAL(38,10))`, [teks(it.jumlah), bn.konversi]);
        await k.c.query("INSERT INTO item_kiriman (id, kiriman_id, bahan_id, nama, satuan, konversi, qty, harga) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)",
          [kid, bn.id, bn.nama, bn.satuan_beli, bn.konversi, qty, bn.harga_jual_gudang]);
      }
      const tot = (await satu(k, "SELECT COALESCE(SUM(ROUND(qty * harga)), 0) t FROM item_kiriman WHERE kiriman_id = ?", [kid]))!.t;
      await ubah(k, "kiriman", "id = ?", [kid], { total: String(tot) });
    }
    const kini = new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
    await ubah(k, "permintaan_stok_outlet", "id = ?", [x.id], { status: op === "proses_restock" ? "diproses" : "batal", kiriman_id: kid, updated_at: kini });
  } else if (op === "terima_transfer" || op === "batal_transfer") {
    if (!tr || tr.status !== "menunggu") throw new GalatRpc("Transfer sudah diselesaikan");
    const items = (typeof tr.items === "string" ? JSON.parse(tr.items) : tr.items) as Json[];
    if (op === "terima_transfer") {
      if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [tr.tujuan]))) throw new GalatRpc("Outlet tujuan tidak tersedia");
      for (const bid of items.map((z) => uuidPg(z.bahan_id)!).sort()) {
        await pastikanStok(k, String(tr.asal), bid); await pastikanStok(k, String(tr.tujuan), bid);
        await q(k, "SELECT id FROM stok WHERE mode = 'asli' AND bahan_id = ? AND outlet_id IN (?, ?) ORDER BY outlet_id FOR UPDATE", [bid, tr.asal, tr.tujuan]);
      }
      const nTujuan = (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [tr.tujuan]))?.nama, nAsal = (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [tr.asal]))?.nama;
      for (const it of items) {
        const bid = uuidPg(it.bahan_id)!; const jt = teks(it.jumlah)!;
        const lama = (await satu(k, "SELECT jumlah FROM stok WHERE mode = 'asli' AND outlet_id = ? AND bahan_id = ?", [tr.asal, bid]))?.jumlah;
        if (lama != null && Number(lama) < Number(jt)) throw new GalatRpc(`Stok asal tidak cukup untuk ${teks(it.nama) ?? ""}; hubungi pengirim`);
        if (!(await satu(k, "SELECT 1 FROM bahan WHERE id = ? AND deleted_at IS NULL AND satuan_pakai = ?", [bid, teks(it.satuan)]))) throw new GalatRpc("Bahan dinonaktifkan secara global");
        await geserStok(k, "asli", String(tr.asal), bid, await des(k, `-${D}`, [jt]), "transfer_keluar", String(tr.id), nTujuan == null ? null : `Transfer ke ${nTujuan}: ${als}`);
        await geserStok(k, "asli", String(tr.tujuan), bid, await des(k, D, [jt]), "transfer_masuk", String(tr.id), nAsal == null ? null : `Transfer dari ${nAsal}: ${als}`);
      }
    }
    const kini = new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
    await ubah(k, "transfer_stok_terima", "id = ?", [tr.id], { status: op === "terima_transfer" ? "diterima" : "batal", diputus_oleh: k.uid, diputus_at: kini, alasan: als });
  } else throw new GalatRpc("Tindakan tidak dikenal");
  const r = { ok: "Tersimpan. Riwayat perubahan tercatat.", id: kid ?? req };
  await k.c.query("INSERT INTO stok_outlet_internal__perintah (id, pengguna, payload, hasil) VALUES (?, ?, ?, ?)", [req, k.uid, pTeks, JSON.stringify(r)]);
  return r;
}

/** storage.objects bucket stok-outlet-bukti — penyimpanan berkas dipindah pada M5; sebelum itu belum ada objek. */
async function fotoAda(k: Konteks, nama: string) {
  const t = await satu(k, "SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'storage__objects'");
  if (!t) return false;
  return Boolean(await satu(k, "SELECT 1 FROM storage__objects WHERE bucket_id = 'stok-outlet-bukti' AND name = ?", [nama]));
}

/** laporan_stok_outlet(p_outlet, p_awal, p_akhir, p_bahan, p_cursor_waktu, p_cursor_id, p_batas) */
export async function laporanStokOutlet(k: Konteks, a: { p_outlet: string | null; p_awal: string | null; p_akhir: string | null; p_bahan?: string | null; p_cursor_waktu?: string | null; p_cursor_id?: string | null; p_batas?: string | null }) {
  const o = a.p_outlet, b = a.p_bahan ?? null;
  const cw = keUtcMikro(a.p_cursor_waktu ?? null), cid = a.p_cursor_id ?? null;
  const sekarang = new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
  const baca = keUtcMikro(a.p_batas ?? null) ?? sekarang;
  if (!(await penggunaAktif(k))) throw new GalatRpc("Tidak diizinkan");
  if (baca > sekarang) throw new GalatRpc("Batas baca tidak valid");
  const d = tanggalPg(a.p_awal), ak = tanggalPg(a.p_akhir);
  const aturan = await aturanTutupBuku(k);
  if (d == null || ak == null || ak < d || Math.round((Date.parse(ak) - Date.parse(d)) / 864e5) > 365 || ak > tglOp(new Date(), aturan)) throw new GalatRpc("Pilih periode maksimal 366 hari sampai hari operasional ini");
  if ((cw == null) !== (cid == null)) throw new GalatRpc("Kursor tidak valid");
  if (o != null && !(await lihatStokOutlet(k, o))) throw new GalatRpc("Tidak diizinkan");
  if (o == null && !((await stokPusat(k)) || (await punyaPeran(k, ["finance", "hrd", "manajer_area"])))) throw new GalatRpc("Pilih outlet yang diizinkan");
  const mulai = awalOp(d, aturan), selesai = awalOp(tambahHari(ak, 1), aturan);
  const kand = await q(k, `SELECT id, nama FROM outlet WHERE mode = 'asli' AND deleted_at IS NULL ${o != null ? "AND id = ?" : ""}`, o != null ? [o] : []);
  const lokasi: Json[] = [];
  for (const l of kand) if (await lihatStokOutlet(k, String(l.id))) lokasi.push(l);
  const ids = lokasi.length ? lokasi.map((l) => l.id) : [""];
  const nm = new Map(lokasi.map((l) => [String(l.id), l.nama]));
  const fb = b != null ? "AND m.bahan_id = ?" : "";
  const rentang = `SELECT m.* FROM mutasi_stok m WHERE m.outlet_id IN (?) AND m.mode = 'asli' AND m.created_at >= ? AND m.created_at < ? AND m.created_at <= ? ${fb}`;
  const pr = [ids, mulai, selesai, baca, ...(b != null ? [b] : [])];
  const rows = await q(k, `WITH rentang AS (${rentang}),
    kunci AS (SELECT s.outlet_id, s.bahan_id FROM stok s WHERE s.outlet_id IN (?) AND s.mode = 'asli' ${b != null ? "AND s.bahan_id = ?" : ""}
      UNION SELECT outlet_id, bahan_id FROM rentang
      UNION SELECT s.outlet_id, s.bahan_id FROM setelan_stok_outlet s WHERE s.outlet_id IN (?) ${b != null ? "AND s.bahan_id = ?" : ""}),
    agr AS (SELECT outlet_id, bahan_id, SUM(jumlah) net,
      COALESCE(SUM(IF(jumlah > 0 AND jenis NOT IN ('void','opname','koreksi','pemakaian','waste','marketing'), jumlah, NULL)), 0) masuk,
      COALESCE(-SUM(IF(jenis = 'pemakaian', jumlah, NULL)), 0) pakai, COALESCE(SUM(IF(jenis = 'void', jumlah, NULL)), 0) kembali,
      COALESCE(-SUM(IF(jenis = 'waste', jumlah, NULL)), 0) waste, COALESCE(-SUM(IF(jenis = 'marketing', jumlah, NULL)), 0) marketing,
      COALESCE(SUM(IF(jenis = 'opname', jumlah, NULL)), 0) so, COALESCE(SUM(IF(jenis = 'koreksi', jumlah, NULL)), 0) koreksi,
      COALESCE(-SUM(IF(jumlah < 0 AND jenis NOT IN ('pemakaian','waste','marketing','opname','koreksi','void'), jumlah, NULL)), 0) keluar_lain
      FROM rentang GROUP BY outlet_id, bahan_id),
    sesudah AS (SELECT m.outlet_id, m.bahan_id, SUM(m.jumlah) jumlah FROM mutasi_stok m WHERE m.outlet_id IN (?) AND m.mode = 'asli' AND m.created_at >= ? ${fb} GROUP BY m.outlet_id, m.bahan_id)
    SELECT kk.outlet_id, kk.bahan_id, bh.nama, bh.satuan_pakai satuan,
      COALESCE(s.jumlah, 0) - COALESCE(z.jumlah, 0) - COALESCE(g.net, 0) awal, COALESCE(s.jumlah, 0) - COALESCE(z.jumlah, 0) akhir, COALESCE(s.jumlah, 0) sekarang,
      COALESCE(cfg.minimum, bh.stok_min) minimum, COALESCE(cfg.aktif, TRUE) aktif,
      COALESCE(g.masuk, 0) masuk, COALESCE(g.pakai, 0) pakai, COALESCE(g.kembali, 0) kembali, COALESCE(g.waste, 0) waste,
      COALESCE(g.marketing, 0) marketing, COALESCE(g.so, 0) so, COALESCE(g.koreksi, 0) koreksi, COALESCE(g.keluar_lain, 0) keluar_lain
    FROM kunci kk JOIN bahan bh ON bh.id = kk.bahan_id
    LEFT JOIN stok s ON s.mode = 'asli' AND s.outlet_id = kk.outlet_id AND s.bahan_id = kk.bahan_id
    LEFT JOIN setelan_stok_outlet cfg ON cfg.outlet_id = kk.outlet_id AND cfg.bahan_id = kk.bahan_id
    LEFT JOIN agr g ON g.outlet_id = kk.outlet_id AND g.bahan_id = kk.bahan_id LEFT JOIN sesudah z ON z.outlet_id = kk.outlet_id AND z.bahan_id = kk.bahan_id`,
  [...pr, ids, ...(b != null ? [b] : []), ids, ...(b != null ? [b] : []), ids, selesai, ...(b != null ? [b] : [])]);
  const ring = rows.map((r) => ({ outlet_id: r.outlet_id, outlet: nm.get(String(r.outlet_id)), bahan_id: r.bahan_id, nama: r.nama, satuan: r.satuan,
    awal: num(r.awal), akhir: num(r.akhir), sekarang: num(r.sekarang), minimum: numNull(r.minimum), aktif: Boolean(Number(r.aktif)),
    masuk: num(r.masuk), pakai: num(r.pakai), kembali: num(r.kembali), waste: num(r.waste), marketing: num(r.marketing), so: num(r.so), koreksi: num(r.koreksi), keluar_lain: num(r.keluar_lain) }))
    .sort((x, y) => urutTeks(x.outlet, y.outlet) || urutTeks(x.nama, y.nama));
  const riw = await q(k, `SELECT m.id, m.created_at, m.outlet_id, m.bahan_id, bh.nama, bh.satuan_pakai satuan, m.jenis, m.jumlah, m.keterangan, m.ref_id, u.nama petugas,
      JSON_UNQUOTE(JSON_EXTRACT(cmd.payload, '$.foto')) foto, JSON_TYPE(JSON_EXTRACT(cmd.payload, '$.foto')) tfoto
    FROM (${rentang}) m JOIN bahan bh ON bh.id = m.bahan_id LEFT JOIN pengguna u ON u.id = m.dibuat_oleh LEFT JOIN stok_outlet_internal__perintah cmd ON cmd.id = m.ref_id
    WHERE ? IS NULL OR (m.created_at, m.id) < (?, ?) ORDER BY m.created_at DESC, m.id DESC LIMIT 501`, [...pr, cw, cw, cid]);
  const set = await q(k, `SELECT c.created_at, c.payload, JSON_UNQUOTE(JSON_EXTRACT(c.payload, '$.outlet_id')) o, bh.nama, u.nama petugas
    FROM stok_outlet_internal__perintah c JOIN bahan bh ON bh.id = NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.payload, '$.bahan_id')), '') JOIN pengguna u ON u.id = c.pengguna
    WHERE JSON_UNQUOTE(JSON_EXTRACT(c.payload, '$.aksi')) = 'setelan' AND c.created_at >= ? AND c.created_at < ? AND c.created_at <= ? ${b != null ? "AND bh.id = ?" : ""}
      AND NULLIF(JSON_UNQUOTE(JSON_EXTRACT(c.payload, '$.outlet_id')), '') IN (?) ORDER BY c.created_at DESC LIMIT 100`, [mulai, selesai, baca, ...(b != null ? [b] : []), ids]);
  const awalR = (await satu(k, "SELECT MIN(created_at) t FROM mutasi_stok WHERE mode = 'asli' AND outlet_id IN (?)", [ids]))?.t;
  const fotoJson = (r: Json) => (r.tfoto == null || r.tfoto === "NULL" ? null : r.tfoto === "STRING" ? r.foto : String(r.foto));
  return {
    ringkasan: ring,
    riwayat: riw.slice(0, 500).map((r) => ({ id: r.id, created_at: waktu(r.created_at), outlet_id: r.outlet_id, outlet: nm.get(String(r.outlet_id)), bahan_id: r.bahan_id, nama: r.nama,
      satuan: r.satuan, jenis: r.jenis, jumlah: num(r.jumlah), keterangan: r.keterangan, ref_id: r.ref_id, petugas: r.petugas, foto: fotoJson(r) })),
    lanjut: riw.length > 500, mulai: waktu(mulai), selesai: waktu(selesai), dibaca_at: waktu(baca),
    setelan: set.map((r) => { const pl = (typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload) as Json;
      return { created_at: waktu(r.created_at), outlet: nm.get(String(r.o)), nama: r.nama, petugas: r.petugas, alasan: teks(pl.alasan), minimum: pl.minimum ?? null, aktif: pl.aktif ?? null }; }),
    awal_riwayat: waktu(awalR),
  };
}
