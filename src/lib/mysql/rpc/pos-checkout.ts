// M2 tulis: checkout POS — port public.buat_transaksi → pos_kas_internal.checkout_shift → checkout_langsung
// → matur_internal.buat_transaksi (DEFINISI PRODUKSI 30 Des 2026) + trigger terkait.
// Jalur akun tablet outlet (POS sehari-hari). Jalur lama akun non-tablet (checkout_lama) BELUM diport → galat jelas.
// Sinyal realtime (sinyal_dashboard/sinyal_antrean/siar_perubahan) TIDAK di sini: dikirim aplikasi setelah COMMIT (M5).
import { catatOutlet } from "../siaran";
import { randomUUID } from "node:crypto";
import { GalatRpc, n, q, satu, sekarangMysql, type Konteks } from "./dasar";
import { catatLog, jsonbTeks, keJsonPg, jumlahVarian, kunci, menuBoleh, peranDiOutlet, sha256, waktuPgJson } from "./umum";
import { kasRingkas } from "./kas";
import { ubah } from "./tulis";

type Json = Record<string, unknown>;
type Katalog = { menu: Record<string, { langsung: number; ojol: number }>; varian: Record<string, number>; resep_hash: string };
const OJOL = new Set(["gofood", "grabfood", "shopeefood", "tiktok"]);
const JAUH = "2099-12-31 23:59:59.000000";
const dt = (d: Date) => sekarangMysql(d);
const uuidAtauNull = (v: unknown) => (v == null || v === "" ? null : String(v));

export type KonteksPos = Konteks & { sekarang: Date };

// ---------------- perangkat, katalog, izin ----------------
export async function perangkatLangsung(k: Konteks, o: string, rahasia: string | undefined): Promise<string | null> {
  if (!k.uid || !rahasia) return null;
  const r = await satu(k, `SELECT d.id FROM pos_perangkat d JOIN matur_internal__pos_perangkat_rahasia h ON h.perangkat_id = d.id
    JOIN pengguna u ON u.id = d.akun_id AND u.id = :uid AND u.status = 'aktif'
    JOIN matur_internal__pos_outlet_akses a ON a.outlet_id = d.outlet_id AND a.aktif AND a.deleted_at IS NULL
    JOIN outlet ot ON ot.id = d.outlet_id AND ot.deleted_at IS NULL
    WHERE d.outlet_id = :o AND d.status = 'aktif' AND d.kredensial_at >= a.diubah_at AND h.hash = :h
      AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = u.id AND t.peran = 'tablet' AND t.outlet_id = :o)`, { uid: k.uid, o, h: sha256(rahasia) });
  return (r?.id as string) ?? null;
}

/**
 * matur_internal.katalog_pos(o). Harga identik dengan PostgreSQL. resep_hash memakai serialisasi sistem baru
 * (DECIMAL MySQL tidak menyimpan skala asli numeric), jadi berbeda dari hash era Supabase: setelah cutover izin POS
 * diterbitkan ulang otomatis saat online; transaksi offline yang menunggu WAJIB disinkronkan sebelum cutover (cek M7).
 */
export async function katalogPos(k: Konteks, o: string): Promise<Katalog | null> {
  if (!k.uid) return null;
  const pilih = `SELECT m.* FROM menu m JOIN outlet ot ON ot.id = :o WHERE m.mode = 'asli' AND m.mode = ot.mode AND ot.deleted_at IS NULL
    AND (m.outlet_id = :o OR (m.outlet_id IS NULL AND ot.katalog_bersama AND (m.outlet_ids IS NULL OR JSON_CONTAINS(m.outlet_ids, JSON_QUOTE(:o)))))`;
  const menu = await q(k, `SELECT id, harga_langsung, harga_ojol, aktif, deleted_at, titipan, harga_titip FROM (${pilih}) s ORDER BY id`, { o });
  const ids = menu.map((m) => m.id as string);
  const varian = ids.length ? await q(k, "SELECT id, tambahan_harga FROM varian WHERE mode = 'asli' AND deleted_at IS NULL AND menu_id IN (:ids) ORDER BY id", { ids }) : [];
  const resep = ids.length ? await q(k, "SELECT * FROM resep WHERE mode = 'asli' AND deleted_at IS NULL AND menu_id IN (:ids) ORDER BY id", { ids }) : [];
  const bahan = await q(k, "SELECT id, harga_pokok FROM bahan WHERE mode = 'asli' AND deleted_at IS NULL ORDER BY id");
  const kanon = JSON.stringify([resep.map(({ outlet_id: _o, ...r }) => r), bahan.map((b) => [b.id, String(b.harga_pokok)]), menu.filter((m) => m.deleted_at == null).map((m) => [m.id, Boolean(m.titipan), m.harga_titip])]);
  return {
    menu: Object.fromEntries(menu.filter((m) => m.aktif && m.deleted_at == null).map((m) => [m.id, { langsung: n(m.harga_langsung), ojol: n(m.harga_ojol) }])),
    varian: Object.fromEntries(varian.map((v) => [v.id, n(v.tambahan_harga)])),
    resep_hash: sha256(kanon),
  };
}

/** pos_kas_internal.siapkan_langsung: kas harian tim + izin perangkat. */
export async function siapkanLangsung(k: KonteksPos, o: string, rahasia: string, token: string | undefined) {
  const dev = await perangkatLangsung(k, o, rahasia);
  if (!dev) throw new GalatRpc("Masuk kembali dengan username/password outlet yang aktif");
  await kunci(k, "pos-outlet:" + o);
  const nama = (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [o]))?.nama as string;
  let s = await satu(k, "SELECT * FROM sesi_kas WHERE outlet_id = ? AND mode = 'asli' AND pos_tim AND ditutup_at IS NULL FOR UPDATE", [o]);
  const kini = dt(k.sekarang);
  if (!s) {
    const id = randomUUID();
    const tglWib = new Date(k.sekarang.getTime() + 7 * 36e5).toISOString().slice(0, 10);
    await k.c.query(`INSERT INTO sesi_kas (id, outlet_id, kasir_id, dibuka_oleh, nama_kasir, pos_tim, kas_harian, modal_laci, tanggal_shift, perangkat_id, batas_at, dibuka_at)
      VALUES (?, ?, ?, ?, ?, TRUE, TRUE, 0, ?, ?, ?, ?)`, [id, o, k.uid, k.uid, "Kas " + nama, tglWib, dev, JAUH, kini]);
    await catatLog(k, "buka_kas_pos_langsung", "sesi_kas", id, null, { modal: 0, otomatis: true });
    await catatOutlet(k, o, ["sesi_kas"]);
    s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ?", [id]);
  } else if (s.batas_at !== JAUH || !Number(s.kas_harian)) {
    await k.c.query("UPDATE sesi_kas SET batas_at = ?, kas_harian = TRUE WHERE id = ?", [JAUH, s.id]);
    await catatOutlet(k, o, ["sesi_kas"]);
    s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ?", [s.id]);
  }
  const kat = await katalogPos(k, o);
  const kunciToken = token || rahasia;
  const th = sha256(kunciToken);
  const daftar = await q(k, "SELECT * FROM matur_internal__pos_izin WHERE sesi_id = ? AND perangkat_id = ? AND token_hash = ? AND ditarik_at IS NULL ORDER BY mulai_at DESC", [s!.id, dev, th]);
  const sama = (x: unknown) => JSON.stringify(x) === JSON.stringify(kat); // pembanding katalog dalam bentuk kanonik sistem baru
  let iz = daftar.find((x) => sama(normalKatalog(x.katalog)));
  if (!iz) {
    const id = randomUUID();
    await k.c.query("INSERT INTO matur_internal__pos_izin (id, sesi_id, perangkat_id, diverifikasi_oleh, token_hash, sampai_at, katalog, mulai_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [id, s!.id, dev, k.uid, th, JAUH, JSON.stringify(kat), kini]);
    iz = await satu(k, "SELECT * FROM matur_internal__pos_izin WHERE id = ?", [id]);
  } else if (iz.sampai_at !== JAUH) {
    await k.c.query("UPDATE matur_internal__pos_izin SET sampai_at = ? WHERE id = ?", [JAUH, iz.id]);
  }
  return { dev, sesi: s!, izin: iz!, katalog: kat! };
}
const normalKatalog = (x: unknown) => { const v = typeof x === "string" ? JSON.parse(x) : x; return v && { menu: v.menu, varian: v.varian, resep_hash: v.resep_hash }; };

/** pos_kas_internal.status_shift — hanya bagian yang dipakai checkout: alur_shift & boleh. */
async function statusShiftCheckout(k: KonteksPos, o: string, d: string, t: string | undefined) {
  const r = await siapkanLangsung(k, o, d, t);
  const s = r.sesi.id as string;
  const aturan = await satu(k, "SELECT aktif, diubah_at FROM pos_kas_internal__aturan_shift WHERE outlet_id = ?", [o]);
  const sh = await satu(k, "SELECT id FROM pos_kas_internal__shift_baru WHERE sesi_id = ? AND selesai_at IS NULL LIMIT 1", [s]);
  const alur = Boolean(sh) || (Boolean(Number(aturan?.aktif)) && String(r.sesi.dibuka_at) >= String(aturan?.diubah_at));
  if (!alur) return { alur_shift: false, boleh: true };
  const boleh = Boolean(sh) && Boolean(await satu(k, "SELECT 1 FROM pos_kas_internal__shift_unlock z WHERE z.sesi_id = ? AND z.perangkat_id = ? AND z.token_hash = ?", [s, r.dev, sha256(t || d)]));
  return { alur_shift: true, boleh };
}

// ---------------- checkout ----------------
/** public.buat_transaksi(p) */
export async function buatTransaksi(k: KonteksPos, p: Json) {
  return checkoutShift(k, p);
}

async function akunTablet(k: Konteks) {
  return Boolean(Number((await satu(k, "SELECT akun_tablet FROM pengguna WHERE id = ?", [k.uid]))?.akun_tablet));
}

async function checkoutShift(k: KonteksPos, p: Json) {
  const off = p.sinkron_offline === true || p.sinkron_offline === "true";
  if (!(await akunTablet(k))) return checkoutLangsung(k, p);
  await kunci(k, "pos-outlet:" + p.outlet_id);
  if (await satu(k, "SELECT 1 FROM transaksi WHERE client_id = ?", [p.client_id])) return checkoutLangsung(k, p);
  if (!off) {
    const r = await statusShiftCheckout(k, String(p.outlet_id), String(p.device_token ?? ""), p.pos_token as string | undefined);
    if (r.alur_shift && !r.boleh) throw new GalatRpc("Pilih petugas dan mulai shift dahulu");
  }
  const s = String(p.sesi_id);
  const w = off ? new Date(String(p.waktu_asli)) : new Date();
  if (off) {
    const butuh = await satu(k, "SELECT 1 FROM pos_kas_internal__aturan_shift a JOIN sesi_kas x ON x.outlet_id = a.outlet_id WHERE x.id = ? AND a.aktif AND x.dibuka_at >= a.diubah_at", [s]);
    if (butuh && !(await satu(k, "SELECT 1 FROM pos_kas_internal__shift_baru WHERE sesi_id = ?", [s]))) throw new GalatRpc("Mulai shift sebelum transaksi offline");
  }
  const sh = await satu(k, "SELECT id, pic_id, nama FROM pos_kas_internal__shift_baru WHERE sesi_id = ? AND mulai_at <= ? AND (selesai_at IS NULL OR selesai_at > ?) ORDER BY mulai_at DESC LIMIT 1", [s, dt(w), dt(w)]);
  const hasil = await checkoutLangsung(k, p);
  if (!off) await k.c.query("UPDATE transaksi SET created_at = ? WHERE id = ?", [dt(w), hasil.id]);
  if (sh) await k.c.query("UPDATE transaksi SET operator_id = ?, operator_nama = ? WHERE id = ?", [sh.pic_id, sh.nama, hasil.id]);
  return hasil;
}

async function checkoutLangsung(k: KonteksPos, p0: Json) {
  if (!(await akunTablet(k))) throw new GalatRpc("Checkout akun non-tablet (checkout_lama) belum diport ke MySQL");
  const p: Json = { ...p0 };
  delete p._katalog;
  const o = String(p.outlet_id);
  const off = p.sinkron_offline === true || p.sinkron_offline === "true";
  const client = uuidAtauNull(p.client_id);
  const sid = uuidAtauNull(p.sesi_id);
  const dev = await perangkatLangsung(k, o, p.device_token as string | undefined);
  if (!dev) throw new GalatRpc("Akun atau perangkat tidak sesuai outlet");
  if (!client || !sid) throw new GalatRpc("Identitas transaksi/kas wajib");
  await kunci(k, "transaksi:" + client);
  const { device_token: _d, pos_token: _t, sinkron_offline: _s, ...untukHash } = p;
  const h = sha256(jsonbTeks(untukHash));
  const lama = await satu(k, "SELECT * FROM transaksi WHERE client_id = ?", [client]);
  if (lama) {
    if (lama.outlet_id !== o || lama.pos_payload_hash !== h) throw new GalatRpc("ID transaksi sudah dipakai untuk data lain");
    return { id: lama.id as string, nomor: n(lama.nomor), subtotal: n(lama.subtotal), diskon: n(lama.diskon), total: n(lama.total), kembalian: 0, ulang: true };
  }
  let s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? AND outlet_id = ? AND pos_tim FOR UPDATE", [sid, o]);
  let sidAktif = sid;
  const iz = await satu(k, "SELECT * FROM matur_internal__pos_izin WHERE id = ? AND sesi_id = ? AND perangkat_id = ?", [p.izin_id ?? null, sid, dev]);
  if (!s || !iz || (!off && iz.token_hash !== sha256(String((p.pos_token as string) || p.device_token)))) throw new GalatRpc("Kas atau identitas transaksi tidak valid");
  const katalog = (typeof iz.katalog === "string" ? JSON.parse(iz.katalog) : iz.katalog) as Katalog;
  const w = off ? new Date(String(p.waktu_asli)) : k.sekarang;
  if (isNaN(w.getTime()) || w < new Date(new Date(iz.mulai_at + "Z").getTime() - 5000) || w > new Date(k.sekarang.getTime() + 30000)) throw new GalatRpc("Waktu transaksi tidak valid");
  if (!off && s.ditutup_at != null) throw new GalatRpc("Kas baru sudah tersedia. Muat ulang POS");
  if (off) {
    // transaksi offline sesudah kas ditutup → masuk kas harian berikutnya (dibuka bila perlu)
    if (s.ditutup_at != null && dt(w) > String(s.ditutup_at)) {
      const r = await siapkanLangsung(k, o, String(p.device_token ?? ""), (p.pos_token as string | undefined) ?? undefined);
      sidAktif = r.sesi.id as string;
      await catatLog(k, "sinkron_pos_ke_kas_baru", "transaksi", client, null, { kas_asal: s.id, kas_tujuan: sidAktif, waktu_asli: waktuPgJson(dt(w)) });
      s = (await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [sidAktif]))!;
      p.sesi_id = sidAktif;
    }
    const bayarAda = Object.prototype.hasOwnProperty.call(p, "pembayaran") && p.pembayaran !== null;
    if (p.metode !== "tunai" || bayarAda || uuidAtauNull(p.draft_id) || uuidAtauNull(p.otorisasi)) throw new GalatRpc("Offline hanya transaksi tunai tanpa split/draft/persetujuan khusus");
  }
  if (uuidAtauNull(p.draft_id) && !(await satu(k, "SELECT 1 FROM pesanan_draft WHERE id = ? AND outlet_id = ? AND status = 'draft'", [p.draft_id, o]))) throw new GalatRpc("Draft bukan milik outlet atau sudah dibayar");
  const items = (Array.isArray(p.items) ? p.items : []) as Json[];
  for (const z of items) {
    const m = await satu(k, "SELECT 1 FROM menu WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [z.menu_id]);
    if (!katalog.menu?.[String(z.menu_id)] || Number(z.qty) <= 0 || !m) throw new GalatRpc("Item/jumlah tidak valid");
  }
  for (const z of items) for (const vid of ((z.varian_ids as string[]) ?? [])) {
    if (katalog.varian?.[vid] == null || !(await satu(k, "SELECT 1 FROM varian WHERE id = ? AND menu_id = ?", [vid, z.menu_id]))) throw new GalatRpc("Varian tidak sesuai menu");
  }
  if (off && katalog.resep_hash !== (await katalogPos(k, o))?.resep_hash) throw new GalatRpc("Resep/HPP berubah. Cocokkan transaksi tersimpan dahulu");
  await kunci(k, "nomor-pos:" + o);
  const hasil = await buatTransaksiInti(k, { ...p, _katalog: katalog });
  const tglWib = new Date(w.getTime() + 7 * 36e5).toISOString().slice(0, 10);
  const nomor = n((await satu(k, "SELECT COALESCE(MAX(nomor), 0) + 1 x FROM transaksi WHERE outlet_id = ? AND id <> ? AND DATE(created_at + INTERVAL 7 HOUR) = ?", [o, hasil.id, tglWib]))?.x);
  const namaOp = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null;
  await k.c.query("UPDATE transaksi SET operator_id = ?, operator_nama = ?, pos_payload_hash = ?, sinkron_offline = ?, diterima_server_at = ?, created_at = ?, nomor = ? WHERE id = ?",
    [k.uid, namaOp, h, off, dt(k.sekarang), dt(w), nomor, hasil.id]);
  if (off && s.ditutup_at != null) { // sinkron ke kas yang sudah ditutup: kurangi antrean & hitung ulang kas
    await k.c.query("DELETE FROM matur_internal__pos_pending WHERE client_id = ? AND sesi_id = ?", [client, sidAktif]);
    const cnt = Number((await satu(k, "SELECT COUNT(*) n FROM matur_internal__pos_pending WHERE sesi_id = ?", [sidAktif]))!.n);
    const kr = await kasRingkas(k, sidAktif!);
    const se = kr?.seharusnya == null ? null : Number(kr.seharusnya);
    await k.c.query(`UPDATE sesi_kas SET pending_offline = ?, kas_seharusnya = ?, seharusnya = ? - modal_laci, selisih = fisik_akhir - ?,
      rekap_status = IF(? = 0, 'final', 'sementara') WHERE id = ?`, [cnt, se, se, se, cnt, sidAktif]);
  }
  return { ...hasil, nomor };
}

/** matur_internal.buat_transaksi (versi produksi). */
async function buatTransaksiInti(k: KonteksPos, p: Json) {
  const outlet = String(p.outlet_id), kanal = String(p.kanal);
  const ada = await satu(k, "SELECT id, nomor, subtotal, diskon, total FROM transaksi WHERE client_id = ?", [uuidAtauNull(p.client_id)]);
  if (ada) return { id: ada.id as string, nomor: n(ada.nomor), subtotal: n(ada.subtotal), diskon: n(ada.diskon), total: n(ada.total), kembalian: 0, ulang: true };
  const items = (Array.isArray(p.items) ? p.items : []) as Json[];
  for (const x of items) if (!(await menuBoleh(k, outlet, String(x.menu_id)))) throw new GalatRpc("Menu bukan katalog outlet ini");
  if (!(await peranDiOutlet(k, outlet, ["kasir", "barista", "spv"]))) throw new GalatRpc("Tidak diizinkan bertransaksi di outlet ini");
  const offline = p.sinkron_offline === true || p.sinkron_offline === "true";
  let sesi: string | null = null;
  if (uuidAtauNull(p.sesi_id)) sesi = ((await satu(k, "SELECT id FROM sesi_kas WHERE id = ? AND outlet_id = ? AND (ditutup_at IS NULL OR (? AND rekap_status = 'sementara'))", [p.sesi_id, outlet, offline]))?.id as string) ?? null;
  if (!sesi) sesi = ((await satu(k, "SELECT id FROM sesi_kas WHERE outlet_id = ? AND kasir_id = ? AND (ditutup_at IS NULL OR (? AND rekap_status = 'sementara')) LIMIT 1", [outlet, k.uid, offline]))?.id as string) ?? null;
  if (!sesi) throw new GalatRpc("Buka shift terlebih dahulu");
  if (!items.length) throw new GalatRpc("Keranjang kosong");

  let katalog = p._katalog as Katalog | undefined;
  let quote: Json | null = null;
  if (uuidAtauNull(p.promo_quote)) {
    quote = await ambilPromo(k, p);
    katalog = (typeof quote.katalog === "string" ? JSON.parse(quote.katalog) : quote.katalog) as Katalog;
  }
  const id = randomUUID();
  const awalHariWib = new Date(Date.UTC(...(ymd(new Date(k.sekarang.getTime() + 7 * 36e5)) as [number, number, number])) - 7 * 36e5);
  const nomor = n((await satu(k, "SELECT COALESCE(MAX(nomor), 0) + 1 x FROM transaksi WHERE outlet_id = ? AND created_at >= ?", [outlet, dt(awalHariWib)]))?.x);
  const draft = uuidAtauNull(p.draft_id);
  await k.c.query(`INSERT INTO transaksi (draft_id, id, client_id, outlet_id, sesi_kas_id, nomor, kanal, tipe, pelanggan, meja, catatan, subtotal, total, created_at, mode, status, status_pesanan, dibuat_oleh)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'asli', 'lunas', 'baru', ?)`,
    [draft, id, uuidAtauNull(p.client_id), outlet, sesi, nomor, kanal, (p.tipe as string) ?? "dine_in", (p.pelanggan as string) || null, (p.meja as string) || null, (p.catatan as string) || null, dt(k.sekarang), k.uid]);
  if (draft) await tutupDraftDibayar(k, draft, id);

  let sub = 0, hpp = 0;
  for (const it of items) {
    const m = await satu(k, "SELECT * FROM menu WHERE id = ? AND deleted_at IS NULL AND aktif", [it.menu_id]);
    if (!m) throw new GalatRpc("Menu tidak tersedia");
    const qty = Math.max(Number(it.qty), 1);
    const vids = ((it.varian_ids as string[]) ?? []).map(String);
    await cekVarianBerulang(k, m.id as string, vids);
    const vRows = vids.length ? await q(k, "SELECT id, menu_id, nama, grup, tambahan_harga FROM varian WHERE id IN (?)", [[...new Set(vids)]]) : [];
    const dasar = OJOL.has(kanal) ? (katalog?.menu?.[m.id]?.ojol ?? n(m.harga_ojol)) : (katalog?.menu?.[m.id]?.langsung ?? n(m.harga_langsung));
    const tambah = vRows.filter((v) => v.menu_id === m.id).reduce((s, v) => s + (katalog?.varian?.[v.id] ?? n(v.tambahan_harga)) * jumlahVarian(v.id, vids), 0);
    const harga = dasar + tambah;
    const urutV = [...vRows].sort((a, b) => cmpPg(a.grup, b.grup) || cmpPg(a.nama, b.nama));
    const nama = m.nama + (urutV.length ? " (" + urutV.map((v) => v.nama + (jumlahVarian(v.id, vids) > 1 ? " ×" + jumlahVarian(v.id, vids) : "")).join(", ") + ")" : "");
    let itemHpp = n((await satu(k, `SELECT ROUND(SUM(r.takaran * b.harga_pokok * IF(r.varian_id IS NULL, 1, ((CHAR_LENGTH(:v) - CHAR_LENGTH(REPLACE(:v, r.varian_id, ''))) DIV 36)))) s
      FROM resep r JOIN bahan b ON b.id = r.bahan_id WHERE r.menu_id = :m AND r.deleted_at IS NULL AND (r.varian_id IS NULL OR JSON_CONTAINS(:v, JSON_QUOTE(r.varian_id)))`, { v: JSON.stringify(vids), m: m.id }))?.s);
    if (Number(m.titipan)) itemHpp = n(m.harga_titip);
    await k.c.query("INSERT INTO item_transaksi (id, transaksi_id, menu_id, varian_ids, nama, qty, harga, hpp_teoritis, catatan) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?)",
      [id, m.id, JSON.stringify(vids), nama, qty, harga, itemHpp, (it.catatan as string) || null]);
    sub += harga * qty;
    hpp += itemHpp * qty;
  }
  let diskon = Math.max(Number(p.diskon ?? 0) || 0, 0), promo = 0;
  if (quote) promo = await pakaiPromo(k, p, id, sub);
  const batas = (await satu(k, "SELECT batas_diskon_persen b FROM perusahaan LIMIT 1"))?.b;
  if (diskon + promo > sub) throw new GalatRpc("Diskon melebihi subtotal");
  if (diskon * 100 > (sub - promo) * Number(batas ?? 0) && !(await peranDiOutlet(k, outlet, ["spv"]))) {
    const oto = await satu(k, "SELECT * FROM otorisasi WHERE id = ? AND outlet_id = ? AND jenis = 'diskon' AND dipakai_at IS NULL AND created_at > ? - INTERVAL 10 MINUTE FOR UPDATE", [uuidAtauNull(p.otorisasi), outlet, dt(k.sekarang)]);
    if (!oto || diskon * 100 > (sub - promo) * Number(oto.nilai)) throw new GalatRpc(`Diskon di atas ${batas ?? ""} persen perlu persetujuan SPV`);
    await k.c.query("UPDATE otorisasi SET dipakai_at = ? WHERE id = ?", [dt(k.sekarang), oto.id]);
    await k.c.query("UPDATE transaksi SET catatan = CONCAT_WS(' · ', catatan, 'Diskon disetujui SPV') WHERE id = ?", [id]);
  }
  diskon += promo;
  const total = sub - diskon;
  let bayar = (Array.isArray(p.pembayaran) && p.pembayaran.length ? p.pembayaran : [{ metode: p.metode, nominal: total, diterima: p.diterima ?? total }]) as Json[];
  const subsidi = quote && (typeof quote.snapshot === "string" ? JSON.parse(quote.snapshot) : quote.snapshot)?.subsidi === true;
  if (total === 0 && subsidi) {
    if ((Array.isArray(p.pembayaran) && p.pembayaran.length) || Number(p.diterima ?? 0) > 0) throw new GalatRpc("Subsidi penuh tidak menerima pembayaran pelanggan");
    bayar = [];
  }
  let jumlah = 0, kembali = 0;
  for (const b of bayar) {
    const nom = Number(b.nominal);
    if (!(nom > 0)) throw new GalatRpc("Nominal pembayaran tidak valid");
    jumlah += nom;
    if (b.metode === "tunai") {
      const diterima = b.diterima == null ? nom : Number(b.diterima);
      if (diterima < nom) throw new GalatRpc("Uang diterima kurang");
      kembali += diterima - nom;
    }
  }
  if (jumlah !== total) throw new GalatRpc(`Jumlah pembayaran (${jumlah}) tidak sama dengan total (${total})`);
  await k.c.query("UPDATE transaksi SET subtotal = ?, diskon = ?, total = ?, hpp_teoritis = ? WHERE id = ?", [sub, diskon, total, hpp, id]);
  for (const b of bayar) {
    if (b.metode === "qris" && (await satu(k, "SELECT 1 FROM transaksi t JOIN outlet o ON o.id = t.outlet_id WHERE t.id = ? AND o.qris_mode = 'dinamis'", [id]))) throw new GalatRpc("QRIS dinamis menunggu konfigurasi penyedia. Pilih metode lain");
    await k.c.query("INSERT INTO pembayaran (id, transaksi_id, metode, nominal, diterima) VALUES (UUID(), ?, ?, ?, ?)", [id, b.metode, Number(b.nominal), b.metode === "tunai" ? (b.diterima == null ? Number(b.nominal) : Number(b.diterima)) : null]);
  }
  await batalkanVerifikasi(k, id);
  await catatOutlet(k, outlet, ["transaksi", "item_transaksi", "pembayaran", "sesi_kas"], { antrean: true });
  // kasir → gudang: potong stok sesuai resep (agregat per bahan)
  const pakai = await q(k, `SELECT r.bahan_id, SUM(r.takaran * x.qty * IF(r.varian_id IS NULL, 1, ((CHAR_LENGTH(CAST(x.varian_ids AS CHAR)) - CHAR_LENGTH(REPLACE(CAST(x.varian_ids AS CHAR), CAST(r.varian_id AS CHAR), ''))) DIV 36))) jml
    FROM item_transaksi x JOIN resep r ON r.menu_id = x.menu_id AND r.deleted_at IS NULL AND (r.varian_id IS NULL OR JSON_CONTAINS(x.varian_ids, JSON_QUOTE(r.varian_id)))
    WHERE x.transaksi_id = ? GROUP BY r.bahan_id`, [id]);
  for (const r of pakai) await geserStok(k, "asli", outlet, r.bahan_id as string, `-${String(r.jml).replace(/^-/, "")}`, "pemakaian", id, "POS #" + nomor);
  return { id, nomor, subtotal: sub, diskon, total, kembalian: kembali };
}

const ymd = (d: Date) => [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
/** Urutan teks PostgreSQL (collation default proyek: C/byte untuk ASCII). */
const cmpPg = (a: string, b: string) => Buffer.compare(Buffer.from(a ?? ""), Buffer.from(b ?? ""));

export async function cekVarianBerulang(k: Konteks, menu: string, ids: string[]) {
  const hit = new Map<string, number>();
  for (const x of ids) hit.set(x, (hit.get(x) ?? 0) + 1);
  if (ids.length > 100) throw new GalatRpc("Jumlah additional tidak valid (Extra Shot maksimal 10)");
  for (const [x, c] of hit) {
    if (c > 10) throw new GalatRpc("Jumlah additional tidak valid (Extra Shot maksimal 10)");
    if (c > 1 && !(await satu(k, "SELECT 1 FROM varian v WHERE v.id = ? AND v.menu_id = ? AND v.grup = 'Extra' AND LOWER(TRIM(v.nama)) IN ('extra shot','extra shoot')", [x, menu]))) throw new GalatRpc("Jumlah additional tidak valid (Extra Shot maksimal 10)");
  }
}

/** public.geser_stok + trigger log_stok (catat_log) pada stok. Jumlah sebagai teks desimal agar presisi utuh. */
export async function geserStok(k: Konteks, mode: string, outlet: string | null, bahan: string, jumlah: string, jenis: string, ref: string | null, ket: string | null) {
  if (outlet == null) await kunci(k, "gudang-stok:asli");
  const lama = await satu(k, "SELECT * FROM stok WHERE mode = ? AND outlet_id <=> ? AND bahan_id = ? FOR UPDATE", [mode, outlet, bahan]);
  if (lama) {
    await k.c.query("UPDATE stok SET jumlah = jumlah + CAST(? AS DECIMAL(38,10)), updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [jumlah, lama.id]);
    const baru = await satu(k, "SELECT * FROM stok WHERE id = ?", [lama.id]);
    await catatLog(k, "update", "stok", String(lama.id), keJsonPg("stok", lama), keJsonPg("stok", baru!));
  } else {
    const id = randomUUID();
    await k.c.query("INSERT INTO stok (id, mode, outlet_id, bahan_id, jumlah) VALUES (?, ?, ?, ?, CAST(? AS DECIMAL(38,10)))", [id, mode, outlet, bahan, jumlah]);
    await catatLog(k, "create", "stok", id, null, keJsonPg("stok", (await satu(k, "SELECT * FROM stok WHERE id = ?", [id]))!));
  }
  // trigger gudang_internal.snapshot_mutasi: hanya untuk stok gudang (outlet NULL) mode asli
  let hppGudang: unknown = null;
  if (outlet == null && mode === "asli") {
    if (jenis === "opname") hppGudang = (await satu(k, "SELECT hpp FROM item_opname_gudang WHERE opname_id = ? AND bahan_id = ?", [ref, bahan]))?.hpp ?? null;
    if (hppGudang == null) hppGudang = (await satu(k, "SELECT NULLIF(harga_pokok, 0) h FROM bahan WHERE id = ?", [bahan]))?.h ?? null;
  }
  await k.c.query("INSERT INTO mutasi_stok (id, mode, outlet_id, bahan_id, jumlah, jenis, ref_id, keterangan, hpp_gudang, dibuat_oleh, created_at) VALUES (UUID(), ?, ?, ?, CAST(? AS DECIMAL(38,10)), ?, ?, ?, ?, ?, UTC_TIMESTAMP(6))",
    [mode, outlet, bahan, jumlah, jenis, ref, ket, hppGudang, k.uid]);
  await catatOutlet(k, outlet, ["stok", "mutasi_stok"]);
}

/** trigger tutup_draft_dibayar (+ isi_nama_draft & log_pesanan_draft pada UPDATE). */
async function tutupDraftDibayar(k: KonteksPos, draft: string, transaksi: string) {
  const lama = await satu(k, "SELECT * FROM pesanan_draft WHERE id = ? AND status = 'draft' FOR UPDATE", [draft]);
  if (!lama) return;
  const penutup = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null;
  await k.c.query("UPDATE pesanan_draft SET status = 'dibayar', transaksi_id = ?, selesai_at = ?, updated_at = ?, diubah_oleh = ?, nama_penutup = ? WHERE id = ?", [transaksi, dt(k.sekarang), dt(k.sekarang), k.uid, penutup, draft]);
  await catatLog(k, "update", "pesanan_draft", draft, lama, await satu(k, "SELECT * FROM pesanan_draft WHERE id = ?", [draft]));
}

/** trigger rekonsiliasi_internal.batalkan_verifikasi untuk transaksi baru (item/pembayaran ditambahkan). */
async function batalkanVerifikasi(k: Konteks, transaksi: string) {
  await k.c.query("UPDATE rekonsiliasi_internal__verifikasi_transaksi SET batal_at = UTC_TIMESTAMP(6) WHERE transaksi_id = ? AND batal_at IS NULL", [transaksi]);
}

// ---------------- promo (reservasi yang sudah dibuat oleh pesan_promo) ----------------
const keranjangPromo = (p: Json) => ({
  items: ((p.items as Json[]) ?? []).map((i) => ({ menu_id: i.menu_id, qty: Number(i.qty), varian_ids: [...((i.varian_ids as string[]) ?? [])].sort() })),
  kanal: p.kanal ?? null,
  diskon: Math.max(Number(p.diskon ?? 0) || 0, 0),
});
async function ambilPromo(k: Konteks, p: Json): Promise<Json> {
  const r = await satu(k, "SELECT * FROM promo_internal__pesanan WHERE id = ?", [p.promo_quote]);
  const ker = r && (typeof r.keranjang === "string" ? JSON.parse(r.keranjang) : r.keranjang);
  if (!r || r.pengguna_id !== k.uid || r.outlet_id !== p.outlet_id || r.sesi_id !== p.sesi_id || r.izin_id !== p.izin_id || jsonbTeks(ker) !== jsonbTeks(keranjangPromo(p)) || p.sinkron_offline === true) throw new GalatRpc("Reservasi promo tidak sesuai keranjang/sesi");
  if (!(await satu(k, "SELECT 1 FROM promo_internal__promo WHERE id = ? AND diarsipkan_at IS NULL FOR UPDATE", [r.promo_id]))) throw new GalatRpc("Reservasi promo dibatalkan karena promo diarsipkan. Pilih promo kembali atau gunakan harga normal");
  const x = (await satu(k, "SELECT * FROM promo_internal__pesanan WHERE id = ? FOR UPDATE", [r.id]))!;
  if (x.status !== "pesan" || new Date(x.sampai_at + "Z") <= new Date()) throw new GalatRpc("Reservasi promo berakhir. Pilih promo kembali");
  return x as Json;
}
async function pakaiPromo(k: Konteks, p: Json, t: string, sub: number) {
  const r = await satu(k, "SELECT * FROM promo_internal__pesanan WHERE id = ? FOR UPDATE", [p.promo_quote]);
  if (!r || r.pengguna_id !== k.uid || r.status !== "pesan" || n(r.subtotal) !== sub || new Date(r.sampai_at + "Z") <= new Date()) throw new GalatRpc("Harga/reservasi promo berubah. Pilih kembali");
  await ubah(k, "promo_internal__pesanan", "id = ?", [r.id], { status: "pakai", transaksi_id: t });
  const snap = typeof r.snapshot === "string" ? JSON.parse(r.snapshot) : r.snapshot;
  await k.c.query("UPDATE transaksi SET promo_snapshot = ? WHERE id = ?", [JSON.stringify(snap), t]);
  if (snap?.subsidi === true) await k.c.query("INSERT INTO promo_internal__tagihan (id, transaksi_id, promo_id, outlet_id, tanggal, nama, nominal_awal, nominal) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)", [t, r.promo_id, r.outlet_id, r.tanggal, snap.nama_subsidi ?? null, n(r.diskon), n(r.diskon)]);
  return n(r.diskon);
}
