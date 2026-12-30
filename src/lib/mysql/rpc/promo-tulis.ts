// M2 batch N: promo tulis — simpan_promo, arsip_promo, pesan_promo, lepas_promo_tercatat.
// Mengikuti definisi produksi promo_internal.simpan/pesan/arsip/lepas_tercatat (database/postgres-baseline/006_promo_produksi.sql).
// Log reservasi (promo_internal.catatan_reservasi) berjalan lewat lapisan tulis (sisip/ubah promo_internal__pesanan).
import { randomUUID } from "node:crypto";
import { GalatRpc, aturanTutupBuku, awalOp, q, satu, sekarangMysql, tambahHari, tglOp, type Konteks } from "./dasar";
import { catatLog, jsonbTeks, keJsonPg, sha256, urutNama, waktuPgJson } from "./umum";
import { bigintPg, boolPg, elemen, intPg, jenisJsonb, numericPg, tanggalPg, teks, uuidPg } from "./cast-pg";
import { akhirSlot, akses, cekKuota, kelola, muatPromo, pusat, sisaKuota, type Promo } from "./promo-baca";
import { cekVarianBerulang, perangkatLangsung } from "./pos-checkout";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const OJOL = ["gofood", "grabfood", "shopeefood", "tiktok"];
/** jsonb_array_elements(_text) atas p->'x': kunci tidak ada = nol baris. */
const elemenOpsional = (v: unknown) => (v === undefined ? [] : elemen(v));
const ptrim = (s: string | null) => (s == null ? null : s.replace(/^ +| +$/g, ""));
/** (teks)::time */
function jamPg(v: unknown) {
  const s = teks(v); if (s == null) return null;
  const m = s.match(/^\s*(\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?\s*$/);
  if (!m) throw new GalatRpc(`invalid input syntax for type time: "${s}"`);
  const h = Number(m[1]), mi = Number(m[2]), d = Number(m[3] ?? 0), f = m[4] ?? "";
  if (h > 24 || mi > 59 || d > 60 || (h === 24 && (mi > 0 || d > 0 || /[1-9]/.test(f)))) throw new GalatRpc(`date/time field value out of range: "${s}"`);
  return `${String(h).padStart(2, "0")}:${m[2]}:${String(d).padStart(2, "0")}${f}`;
}
const keDetik = (t: string) => { const [h, m, s] = t.split(":"); return Number(h) * 3600 + Number(m) * 60 + Number(s); };
const hhmmss = (t: string) => t.slice(0, 8);
const JAM_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
/** to_char(time,'HH24:MI:SS') dari kolom TIME MySQL. */
const jamKolom = (v: unknown) => String(v).slice(0, 8);

async function lockPromo(k: Konteks, id: string | null) {
  const r = id == null ? undefined : await satu(k, "SELECT * FROM promo_internal__promo WHERE id = ? FOR UPDATE", [id]);
  return r ? muatPromo(r) : null;
}
async function bolehUbah(k: Konteks, x: Promo) {
  if (!(await pusat(k)) && (x.semua_outlet || x.outlet_ids.length !== 1 || !(await kelola(k, x.outlet_ids[0])))) throw new GalatRpc("Tidak berwenang mengubah promo ini");
}
const lepasPesan = (k: Konteks, promo: string) => ubah(k, "promo_internal__pesanan", "promo_id = ? AND status = 'pesan'", [promo], { status: "lepas" });
const promoJson = async (k: Konteks, id: string) => keJsonPg("promo_internal__promo", (await satu(k, "SELECT * FROM promo_internal__promo WHERE id = ?", [id]))!);

// ---------------- simpan_promo ----------------
export async function simpanPromo(k: Konteks, a: { p: Json | null }) {
  const p = (a.p ?? {}) as Json;
  if (!k.uid) throw new GalatRpc("Masuk terlebih dahulu");
  const raw = elemenOpsional(p.outlet_ids).map((v) => uuidPg(v));
  const ids = [...new Set(raw)].sort((x, y) => (x == null ? 1 : y == null ? -1 : x < y ? -1 : x > y ? 1 : 0));
  const semua = boolPg(p.semua_outlet) ?? false;
  if (!(await pusat(k))) {
    if (semua || ids.length !== 1 || !(await kelola(k, ids[0]))) throw new GalatRpc("SPV hanya boleh mengatur outlet sendiri");
  }
  if (ids.length === 0 && !semua) throw new GalatRpc("Pilih minimal satu outlet");
  for (const v of ids) if (v == null || !(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND deleted_at IS NULL", [v]))) throw new GalatRpc("Outlet tidak tersedia");
  const aturan = p.aturan;
  if (jenisJsonb(aturan === undefined ? null : aturan) !== "array" || aturan === undefined || (aturan as unknown[]).length < 1 || (aturan as unknown[]).length > 200) throw new GalatRpc("Tambahkan aturan menu (maksimal 200)");
  const at = aturan as unknown[];
  const objek = (v: unknown) => (v != null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
  const menuIds = new Set(at.map((v) => teks(objek(v)?.menu_id)).filter((v) => v != null));
  if (menuIds.size !== at.length) throw new GalatRpc("Satu aturan per menu/kemasan");
  for (const av of at) {
    const ao = objek(av);
    const mid = uuidPg(ao?.menu_id), n = intPg(ao?.nilai);
    if (mid == null || !(await satu(k, "SELECT 1 FROM menu WHERE id = ? AND aktif AND deleted_at IS NULL AND mode = 'asli'", [mid]))) throw new GalatRpc("Menu tidak tersedia");
    const jenis = teks(ao?.jenis);
    if (jenis == null || !["persen", "potongan", "harga_akhir", "gratis"].includes(jenis) || n == null || n <= 0 || (jenis === "persen" && n > 100)) throw new GalatRpc("Nilai promo tidak valid");
    const vv = ao?.varian_ids === undefined ? [] : ao.varian_ids;
    if (jenisJsonb(vv) !== "array") throw new GalatRpc("Varian tidak valid");
    for (const v of vv as unknown[]) {
      const vid = uuidPg(v);
      if (!(await satu(k, "SELECT 1 FROM varian WHERE id = ? AND menu_id = ? AND deleted_at IS NULL", [vid, mid]))) throw new GalatRpc("Varian tidak sesuai menu");
    }
  }
  let x: Promo | null = null, lama: Json | null = null, id: string, versi: number;
  const pid = teks(p.id);
  if (pid != null && pid !== "") {
    x = await lockPromo(k, uuidPg(pid));
    if (!x) throw new GalatRpc("Promo tidak ditemukan");
    await bolehUbah(k, x);
    if (x.diarsipkan_at != null) throw new GalatRpc("Promo diarsipkan. Pulihkan dahulu sebelum mengedit");
    if (x.versi !== intPg(p.versi)) throw new GalatRpc("Promo diubah pengguna lain. Muat ulang");
    lama = x; id = x.id; versi = Number(x.versi);
  } else { id = randomUUID(); versi = 0; }
  const nilai = {
    nama: ptrim(teks(p.nama)), aktif: boolPg(p.aktif) ?? false, mulai: tanggalPg(p.mulai), selesai: tanggalPg(p.selesai),
    jam_mulai: jamPg(p.jam_mulai), jam_selesai: jamPg(p.jam_selesai), semua_outlet: semua, outlet_ids: JSON.stringify(ids),
    aturan: JSON.stringify(aturan), kuota: teks(p.kuota) === "" ? null : intPg(p.kuota), per_menu: boolPg(p.per_menu) ?? false,
    bersama: boolPg(p.bersama) ?? false, boleh_manual: boolPg(p.boleh_manual) ?? false, versi: versi + 1, diubah_oleh: k.uid,
  };
  const c = Object.keys(nilai) as (keyof typeof nilai)[];
  if (!x) await k.c.query(`INSERT INTO promo_internal__promo (id, ${c.join(", ")}, hari) VALUES (?, ${c.map(() => "?").join(", ")}, '[1,2,3,4,5,6,7]')`, [id, ...c.map((kk) => nilai[kk])]);
  else await k.c.query(`UPDATE promo_internal__promo SET ${c.map((kk) => `${kk} = ?`).join(", ")}, diubah_at = UTC_TIMESTAMP(6) WHERE id = ?`, [...c.map((kk) => nilai[kk]), id]);
  if (at.some((v) => teks(objek(v)?.jenis) === "gratis") && !(boolPg(p.subsidi) ?? false)) throw new GalatRpc("Gratis harus memakai subsidi");
  const nmSub = ptrim(teks(p.nama_subsidi));
  await k.c.query("UPDATE promo_internal__promo SET subsidi = ?, nama_subsidi = ? WHERE id = ?", [boolPg(p.subsidi) ?? false, nmSub == null || nmSub === "" ? "Subsidi Kantor" : nmSub, id]);
  const cak = teks(p.cakupan), trx = cak === "transaksi";
  await k.c.query("UPDATE promo_internal__promo SET cakupan = ?, nilai_voucher = ?, minimum_belanja = ?, per_menu = ? WHERE id = ?",
    [cak ?? "item", trx ? bigintPg(p.nilai_voucher) : null, bigintPg(p.minimum_belanja) ?? 0, trx ? false : (boolPg(p.per_menu) ?? false), id]);
  if (Array.isArray(p.slot) && p.slot.length > 0) {
    if (p.slot.length > 6) throw new GalatRpc("Maksimal 6 slot jam per promo");
    const sl = (p.slot as unknown[]).map((s) => objek(s));
    if (sl.some((s) => !JAM_RE.test(teks(s?.mulai) ?? "") || !JAM_RE.test(teks(s?.selesai) ?? "") || jamPg(s!.mulai) === jamPg(s!.selesai))) throw new GalatRpc("Jam promo tidak valid (jam mulai dan selesai harus berbeda)");
    const urut = sl.map((s) => ({ mulai: hhmmss(jamPg(s!.mulai)!), selesai: hhmmss(jamPg(s!.selesai)!) })).sort((u, v) => keDetik(u.mulai) - keDetik(v.mulai));
    await k.c.query("UPDATE promo_internal__promo SET slot = ? WHERE id = ?", [JSON.stringify(urut), id]);
  } else {
    const r = (await satu(k, "SELECT jam_mulai, jam_selesai FROM promo_internal__promo WHERE id = ?", [id]))!;
    await k.c.query("UPDATE promo_internal__promo SET slot = ? WHERE id = ?", [JSON.stringify([{ mulai: jamKolom(r.jam_mulai), selesai: jamKolom(r.jam_selesai) }]), id]);
  }
  if (Array.isArray(p.hari)) {
    const h = (p.hari as unknown[]).map((v) => teks(v));
    if (h.length === 0 || h.some((v) => v != null && !/^[1-7]$/.test(v))) throw new GalatRpc("Pilih minimal satu hari");
    const arr = [...new Set(h.map((v) => (v == null ? null : Number(v))))].sort((u, v) => (u == null ? 1 : v == null ? -1 : u - v));
    await k.c.query("UPDATE promo_internal__promo SET hari = ? WHERE id = ?", [JSON.stringify(arr), id]);
  } else if (pid == null || pid === "") await k.c.query("UPDATE promo_internal__promo SET hari = '[1,2,3,4,5,6,7]' WHERE id = ?", [id]);
  if (((x?.cakupan as string | null) ?? "item") !== (cak ?? "item")) await lepasPesan(k, id);
  const set: string[] = [], par: unknown[] = [];
  if ("batas_diskon" in p) { set.push("batas_diskon = ?"); par.push(teks(p.batas_diskon) === "" ? null : bigintPg(p.batas_diskon)); }
  if ("dasar_minimum" in p) { set.push("dasar_minimum = ?"); par.push(teks(p.dasar_minimum)); }
  if ("kanal_ids" in p) {
    if (p.kanal_ids === null) throw new GalatRpc("cannot extract elements from a scalar");
    set.push("kanal_ids = ?"); par.push(JSON.stringify([...new Set(elemen(p.kanal_ids).map((v) => teks(v)))].sort(urutNama)));
  }
  if (set.length) await k.c.query(`UPDATE promo_internal__promo SET ${set.join(", ")} WHERE id = ?`, [...par, id]);
  const baru = await promoJson(k, id);
  if (jsonbTeks([baru.batas_diskon, baru.dasar_minimum, baru.kanal_ids]) !== jsonbTeks([x?.batas_diskon ?? null, x?.dasar_minimum ?? "menu", x?.kanal_ids ?? []])) await lepasPesan(k, id);
  await catatLog(k, "atur_promo", "promo", id, lama, await promoJson(k, id));
  return id;
}

// ---------------- arsip_promo ----------------
export async function arsipPromo(k: Konteks, a: { i: string | null; v: number | null; pulihkan: boolean | null }) {
  if (!k.uid) throw new GalatRpc("Masuk terlebih dahulu");
  const x = await lockPromo(k, a.i);
  if (!x) throw new GalatRpc("Promo tidak ditemukan");
  await bolehUbah(k, x);
  if (x.versi !== (a.v ?? null)) throw new GalatRpc("Promo diubah pengguna lain. Muat ulang");
  if (a.pulihkan == null) throw new GalatRpc("Tindakan tidak valid");
  if (a.pulihkan && x.diarsipkan_at == null) throw new GalatRpc("Promo tidak berada di arsip");
  if (!a.pulihkan && x.diarsipkan_at != null) throw new GalatRpc("Promo sudah diarsipkan");
  const nama = a.pulihkan ? null : ((await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null);
  await k.c.query(`UPDATE promo_internal__promo SET aktif = FALSE, diarsipkan_at = IF(?, NULL, UTC_TIMESTAMP(6)), diarsipkan_oleh = IF(?, NULL, ?),
    diarsipkan_nama = ?, versi = versi + 1, diubah_at = UTC_TIMESTAMP(6), diubah_oleh = ? WHERE id = ?`, [a.pulihkan, a.pulihkan, k.uid, nama, k.uid, x.id]);
  await lepasPesan(k, x.id);
  await catatLog(k, a.pulihkan ? "pulihkan_promo" : "arsip_promo", "promo", x.id, x, await promoJson(k, x.id));
  return x.id;
}

// ---------------- lepas_promo_tercatat ----------------
const ALASAN = ["kasir_melepas", "keranjang_berubah", "respons_usang", "halaman_ditutup", "harga_berubah"];
export async function lepasPromoTercatat(k: Konteks, a: { i: string | null; alasan: string | null }) {
  if (!k.uid) throw new GalatRpc("Masuk terlebih dahulu");
  if (a.alasan == null || !ALASAN.includes(a.alasan)) throw new GalatRpc("Alasan pelepasan tidak valid");
  // promo_internal.lepas: kunci promo lalu reservasi (urutan sama dengan checkout)
  const r = await satu(k, "SELECT promo_id FROM promo_internal__pesanan WHERE id = ? AND pengguna_id = ?", [a.i, k.uid]);
  if (r) await q(k, "SELECT id FROM promo_internal__promo WHERE id = ? FOR UPDATE", [r.promo_id]);
  const k2: Konteks = { ...k, alasanLepas: a.alasan };
  await ubah(k2, "promo_internal__pesanan", "id = ? AND pengguna_id = ? AND status = 'pesan'", [a.i, k.uid], { status: "lepas" });
  return null;
}

// ---------------- pesan_promo ----------------
/** promo_internal.keranjang(p) */
function keranjang(p: Json) {
  const items = elemen(p.items).map((i) => {
    const io = (i != null && typeof i === "object" && !Array.isArray(i) ? i : {}) as Json;
    const vids = io.varian_ids === undefined ? [] : elemen(io.varian_ids).map((v) => teks(v));
    return { menu_id: teks(io.menu_id), qty: intPg(io.qty), varian_ids: [...vids].sort((u, v) => (u == null ? 1 : v == null ? -1 : urutNama(u, v))) };
  });
  return { items, kanal: teks(p.kanal), diskon: Math.max(bigintPg(p.diskon) ?? 0, 0) };
}
const js = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const undef = (v: unknown) => (v === undefined ? null : v);

export async function pesanPromo(k: Konteks, a: { p: Json | null }) {
  const p = (a.p ?? {}) as Json;
  const o = uuidPg(p.outlet_id);
  if (!(await akses(k, o))) throw new GalatRpc("Tidak diizinkan");
  if (boolPg(p.sinkron_offline) ?? false) throw new GalatRpc("Promo membutuhkan internet");
  const dev = o == null ? null : await perangkatLangsung(k, o, (teks(p.device_token) ?? undefined) as string | undefined);
  const izId = uuidPg(p.izin_id), sesiId = uuidPg(p.sesi_id);
  const iz = dev == null ? undefined : await satu(k, "SELECT * FROM matur_internal__pos_izin WHERE id = ? AND sesi_id = ? AND perangkat_id = ?", [izId, sesiId, dev]);
  const tok = teks(p.pos_token);
  if (!iz || iz.ditarik_at != null || new Date(`${iz.sampai_at}Z`) <= new Date() || tok == null || iz.token_hash !== sha256(tok)
    || !(await satu(k, "SELECT 1 FROM sesi_kas WHERE id = ? AND outlet_id = ? AND ditutup_at IS NULL", [iz.sesi_id, o]))) throw new GalatRpc("Sesi POS berubah. Muat ulang kasir");
  const katalog = js(iz.katalog) as { menu?: Record<string, Json>; varian?: Record<string, unknown> } | null;
  const x = await lockPromo(k, uuidPg(p.promo_id));
  const kini = new Date();
  if (!x || x.diarsipkan_at != null || !x.aktif || !(x.semua_outlet || x.outlet_ids.includes(o!)) || akhirSlot(x, kini) == null) throw new GalatRpc("Promo tidak aktif untuk outlet/waktu ini");
  const kanalIds = (x.kanal_ids as string[]) ?? [];
  if (kanalIds.length > 0 && !kanalIds.includes(teks(p.kanal) ?? "")) throw new GalatRpc("Promo tidak berlaku untuk kanal ini");
  if (!x.boleh_manual && (bigintPg(p.diskon) ?? 0) > 0) throw new GalatRpc("Promo ini tidak dapat digabung diskon manual");
  if (!Array.isArray(p.items) || p.items.length < 1 || p.items.length > 200) throw new GalatRpc("Keranjang tidak valid");
  const ker = keranjang(p);
  const reqId = uuidPg(p.request_id);
  const ada = reqId == null ? undefined : await satu(k, "SELECT * FROM promo_internal__pesanan WHERE id = ?", [reqId]);
  if (ada) {
    if (ada.pengguna_id !== k.uid || ada.promo_id !== x.id || ada.outlet_id !== o || jsonbTeks(js(ada.keranjang)) !== jsonbTeks(ker) || ada.izin_id !== iz.id) throw new GalatRpc("ID reservasi sudah digunakan");
    if (ada.status !== "pesan" || new Date(`${ada.sampai_at}Z`) <= new Date()) throw new GalatRpc("Reservasi berakhir. Pilih promo kembali");
    const s = js(ada.snapshot) as Json;
    return { id: ada.id, nama: teks(s.nama), diskon: Number(ada.diskon), subtotal: Number(ada.subtotal), sampai_at: waktuPgJson(String(ada.sampai_at)), sisa: undef(s.sisa),
      subsidi: s.subsidi == null ? false : boolPg(s.subsidi), nama_subsidi: s.nama_subsidi == null ? null : teks(s.nama_subsidi), cakupan: s.cakupan == null ? "item" : teks(s.cakupan),
      nilai_voucher: undef(s.nilai_voucher), minimum_belanja: undef(s.minimum_belanja), batas_diskon: undef(s.batas_diskon), dasar_minimum: undef(s.dasar_minimum),
      kanal_ids: undef(s.kanal_ids), diskon_sebelum_batas: undef(s.diskon_sebelum_batas), rincian: js(ada.rincian), lebih: s.lebih === undefined || s.lebih === null ? (s.lebih === null ? null : {}) : s.lebih };
  }
  const aturan = await aturanTutupBuku(k);
  const hari = tglOp(kini, aturan);
  let sisaK = x.kuota != null && ((x.cakupan as string) ?? "item") !== "transaksi" ? ((await sisaKuota(k, x, o, hari)) as Json) : null;
  let eligible = 0, sub = 0, pot = 0;
  const rin: Json = {}, lebih: Json = {};
  const ojol = OJOL.includes(teks(p.kanal) ?? "");
  for (const it of p.items as unknown[]) {
    const io = (it != null && typeof it === "object" && !Array.isArray(it) ? it : {}) as Json;
    const qty = intPg(io.qty);
    if (qty == null || qty < 1 || qty > 999) throw new GalatRpc("Jumlah tidak valid");
    const mtxt = teks(io.menu_id);
    if (mtxt == null || katalog?.menu?.[mtxt] == null || !(await satu(k, "SELECT 1 FROM menu WHERE id = ? AND aktif AND deleted_at IS NULL AND mode = 'asli'", [uuidPg(mtxt)]))) throw new GalatRpc("Menu tidak tersedia");
    const mid = uuidPg(mtxt)!;
    const vids = (io.varian_ids === undefined ? [] : elemen(io.varian_ids)).map((v) => uuidPg(v)) as string[];
    await cekVarianBerulang(k, mid, vids);
    for (const v of vids) if (katalog?.varian?.[v] == null || !(await satu(k, "SELECT 1 FROM varian WHERE id = ? AND menu_id = ? AND deleted_at IS NULL", [v, mid]))) throw new GalatRpc("Varian tidak tersedia");
    const harga = (bigintPg(katalog!.menu![mtxt][ojol ? "ojol" : "langsung"]) as number) + vids.reduce((s, v) => s + (bigintPg(katalog!.varian![v]) as number), 0);
    sub += harga * qty;
    const ar = elemen(x.aturan).find((v) => {
      const vo = (v != null && typeof v === "object" && !Array.isArray(v) ? v : {}) as Json;
      if (teks(vo.menu_id) !== mtxt) return false;
      const w = (vo.varian_ids === undefined ? [] : elemen(vo.varian_ids)).map((z) => uuidPg(z));
      return w.every((z) => z != null && vids.includes(z));
    }) as Json | undefined;
    if (ar) {
      eligible += harga * qty;
      const jenis = teks(ar.jenis);
      const unit = jenis === "gratis" ? harga : jenis === "persen" ? Math.floor((harga * (numericPg(ar.nilai) as number)) / 100)
        : jenis === "potongan" ? Math.min(harga, bigintPg(ar.nilai) ?? harga) : Math.max(harga - (bigintPg(ar.nilai) ?? harga), 0);
      if (unit > 0) {
        let dapat = qty;
        if (sisaK != null) {
          const kk = x.per_menu ? mtxt : "semua";
          const sk = sisaK[kk] == null ? 0 : Number(teks(sisaK[kk]));
          dapat = Math.min(dapat, Math.max(sk, 0));
          sisaK = { ...sisaK, [kk]: sk - dapat };
          if (dapat < qty) lebih[mtxt] = (lebih[mtxt] == null ? 0 : Number(lebih[mtxt])) + qty - dapat;
        }
        if (dapat > 0) { pot += unit * dapat; rin[mtxt] = (rin[mtxt] == null ? 0 : Number(rin[mtxt])) + dapat; }
      }
    }
  }
  const minimum = Number(x.minimum_belanja);
  if (x.dasar_minimum === "keranjang") { if (sub < minimum) throw new GalatRpc(`Minimum total belanja Rp${minimum} (sebelum potongan)`); }
  else if (eligible < minimum) throw new GalatRpc(`Minimum belanja menu terpilih Rp${minimum} (sebelum potongan)`);
  let rincian: Json = rin;
  if (x.cakupan === "transaksi") { pot = Math.min(Number(x.nilai_voucher), eligible); rincian = pot > 0 ? { voucher: 1 } : {}; }
  const potAwal = pot;
  if (x.batas_diskon != null) pot = Math.min(pot, Number(x.batas_diskon));
  if (pot <= 0 && Object.keys(lebih).length > 0) throw new GalatRpc("Kuota promo tidak cukup (sisa 0). Kurangi jumlah atau pilih promo lain");
  if (pot <= 0) throw new GalatRpc("Tidak ada item yang memenuhi promo");
  const sisaBayar = sub - pot - Math.max(bigintPg(p.diskon) ?? 0, 0);
  if (sisaBayar < 0 || (sisaBayar === 0 && !x.subsidi)) throw new GalatRpc("Total pembayaran harus lebih dari nol");
  const sisa = await cekKuota(k, x, o, hari, rincian, null);
  const batas = [new Date(Date.now() + 15 * 60e3), akhirSlot(x, new Date())!, new Date(`${awalOp(tambahHari(tglOp(new Date(), aturan), 1), aturan).replace(" ", "T")}Z`)];
  const sampai = new Date(Math.min(...batas.map((d) => d.getTime())));
  const snapshot = { id: x.id, nama: x.nama, versi: x.versi, aturan: x.aturan, diskon: pot, sisa, subsidi: x.subsidi, nama_subsidi: x.nama_subsidi, cakupan: x.cakupan,
    nilai_voucher: x.nilai_voucher, minimum_belanja: x.minimum_belanja, batas_diskon: x.batas_diskon, dasar_minimum: x.dasar_minimum, kanal_ids: x.kanal_ids, diskon_sebelum_batas: potAwal, lebih };
  if (reqId == null) throw new GalatRpc('null value in column "id" violates not-null constraint');
  const r = await sisip(k, "promo_internal__pesanan", { id: reqId, promo_id: x.id, pengguna_id: k.uid, outlet_id: o, sesi_id: iz.sesi_id, izin_id: iz.id, tanggal: hari,
    sampai_at: sekarangMysql(sampai), keranjang: ker, katalog, subtotal: sub, diskon: pot, rincian, snapshot });
  return { id: reqId, nama: x.nama, diskon: pot, subtotal: sub, sampai_at: waktuPgJson(String(r.sampai_at)), sisa, subsidi: x.subsidi, nama_subsidi: x.nama_subsidi, cakupan: x.cakupan,
    nilai_voucher: x.nilai_voucher, minimum_belanja: x.minimum_belanja, batas_diskon: x.batas_diskon, dasar_minimum: x.dasar_minimum, kanal_ids: x.kanal_ids, diskon_sebelum_batas: potAwal, rincian, lebih };
}
