// M2: simpan_koreksi_penjualan (penjualan_internal.simpan) — tambah/edit/hapus/pulihkan penjualan oleh Akunting.
// Pratinjau (pratinjau=true) menjalankan seluruh perhitungan lalu dibatalkan (SAVEPOINT) dan mengembalikan hasil.
// Catatan: sidik_preview dihitung dari bahan yang sama dengan PostgreSQL, tetapi teks JSON-nya tidak identik byte
// (skala numeric), jadi pratinjau dari database lama tidak berlaku sesudah pindah — cukup lihat pratinjau ulang.
import { catatOutlet } from "../siaran";
import { createHash, randomUUID } from "node:crypto";
import { GalatRpc, aturanTutupBuku, awalOp, q, satu, tambahHari, tglOp, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { catatLog, jsonbTeks, keJsonPg, kunci, waktuPgJson } from "./umum";
import { bigintPg, boolPg, elemen, intPg, jenisJsonb, tanggalPg, teks, uuidPg } from "./cast-pg";
import { kasRingkas } from "./kas";
import { rincianKoreksiPenjualan, sidikTransaksi } from "./rekonsiliasi";
import { panjang, trimPg } from "./pengguna";
import { KANAL, METODE, enumPg } from "./transaksi";
import { geserStok } from "./pos-checkout";
import { ubah } from "./tulis";

type Json = Record<string, unknown>;
const md5 = (s: string) => createHash("md5").update(s).digest("hex");

// ---------- desimal tepat (skala 20) untuk takaran/stok ----------
const B0 = BigInt(0), B2 = BigInt(2), SATU = BigInt(10) ** BigInt(20);
function dec(v: unknown): bigint {
  if (v == null) return B0;
  let s = typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(20)) : String(v);
  s = s.trim();
  const neg = s.startsWith("-"); if (neg || s.startsWith("+")) s = s.slice(1);
  const [a, b = ""] = s.split(".");
  const n = BigInt(a || "0") * SATU + BigInt((b + "0".repeat(20)).slice(0, 20) || "0");
  return neg ? -n : n;
}
function teksDec(n: bigint): string {
  const neg = n < B0; const m = neg ? -n : n;
  const a = m / SATU, b = (m % SATU).toString().padStart(20, "0").replace(/0+$/, "");
  return `${neg && m !== B0 ? "-" : ""}${a}${b ? "." + b : ""}`;
}
const angka = (n: bigint) => Number(teksDec(n));
/** round(numeric) setengah menjauhi nol → bilangan bulat */
const bulat = (n: bigint) => { const h = SATU / B2; return Number(n >= B0 ? (n + h) / SATU : -((-n + h) / SATU)); };
const jumlahVarian = (v: string, ids: string[]) => ids.filter((x) => x === v).length;

/** Pemakaian resep (negatif) per bahan untuk satu baris menu. */
async function resepBaris(k: Konteks, menu: string, vids: string[], qty: number) {
  const out = new Map<string, bigint>();
  for (const r of await q(k, "SELECT bahan_id, CAST(takaran AS CHAR) takaran, varian_id FROM resep WHERE menu_id = ? AND deleted_at IS NULL", [menu])) {
    if (r.varian_id != null && !vids.includes(r.varian_id as string)) continue;
    const c = r.varian_id == null ? 1 : jumlahVarian(r.varian_id as string, vids);
    out.set(r.bahan_id as string, (out.get(r.bahan_id as string) ?? B0) + dec(r.takaran) * BigInt(qty * c));
  }
  return out;
}
async function hppResep(k: Konteks, menu: string, vids: string[]) {
  let s = B0, ada = false;
  for (const r of await q(k, "SELECT CAST(r.takaran AS CHAR) takaran, CAST(b.harga_pokok AS CHAR) hp, r.varian_id FROM resep r JOIN bahan b ON b.id = r.bahan_id WHERE r.menu_id = ? AND r.deleted_at IS NULL", [menu])) {
    if (r.varian_id != null && !vids.includes(r.varian_id as string)) continue;
    const c = r.varian_id == null ? 1 : jumlahVarian(r.varian_id as string, vids);
    if (r.hp == null) continue;
    ada = true;
    s += (dec(r.takaran) * dec(r.hp) / SATU) * BigInt(c);
  }
  return ada ? bulat(s) : 0;
}
const tanpa = (o: Json | null, ...kunciHapus: string[]) => (o == null ? null : Object.fromEntries(Object.entries(o).filter(([kk]) => !kunciHapus.includes(kk))));
const mdRows = (rows: unknown[]) => md5(jsonbTeks(rows));

export async function simpanKoreksiPenjualan(k: Konteks, a: { p: Json | null }) {
  const p = (a.p ?? {}) as Json;
  const uid = k.uid, req = uuidPg(p.request_id), idTeks = teks(p.id);
  let tid = idTeks == null || idTeks === "" ? null : uuidPg(idTeks);
  const aksi = teks(p.aksi), alasan = p.alasan == null ? null : trimPg(teks(p.alasan));
  let o = uuidPg(p.outlet_id);
  const disk = bigintPg(p.diskon) ?? 0, preview = boolPg(p.pratinjau) ?? false;
  if (uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Hanya Owner/Admin Pusat/Akunting");
  if (req == null || aksi == null || !["tambah", "edit", "hapus", "pulihkan"].includes(aksi) || panjang(alasan ?? "") < 3 || panjang(alasan) > 500) throw new GalatRpc("Isi aksi dan alasan (3–500 huruf)");
  await kunci(k, `koreksi-penjualan:${req}`);
  const tersimpan = await satu(k, "SELECT * FROM penjualan_internal__permintaan WHERE id = ?", [req]);
  if (tersimpan) {
    if (tersimpan.pengguna !== uid || tersimpan.payload !== md5(jsonbTeks(p))) throw new GalatRpc("ID permintaan sudah dipakai untuk data berbeda");
    return typeof tersimpan.hasil === "string" ? JSON.parse(tersimpan.hasil) : tersimpan.hasil;
  }
  let t: Json | undefined;
  if (aksi !== "tambah") {
    t = tid == null ? undefined : await satu(k, "SELECT * FROM transaksi WHERE id = ?", [tid]);
    if (!t || t.mode !== "asli" || !(await bolehOutlet(k, t.outlet_id as string))) throw new GalatRpc("Transaksi tidak tersedia");
    o = t.outlet_id as string;
  }
  if (o == null || !(await bolehOutlet(k, o))) throw new GalatRpc("Outlet tidak diizinkan");
  if (!(await satu(k, "SELECT id FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [o]))) throw new GalatRpc("Outlet tidak tersedia");
  const sid = aksi === "tambah" ? uuidPg(p.sesi_id) : (t!.sesi_kas_id as string | null);
  const s = sid == null ? undefined : await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [sid]);
  if (!s || s.outlet_id !== o || s.mode !== "asli" || s.ditutup_at == null || Number(s.pending_offline ?? 0) > 0) throw new GalatRpc("Pilih shift tertutup tanpa antrean offline");
  if (await satu(k, "SELECT 1 FROM pos_perangkat WHERE outlet_id = ? AND COALESCE(antrean_jumlah, 0) > 0", [o])) throw new GalatRpc("Masih ada antrean offline outlet. Sinkronkan dahulu agar tidak dobel");
  let sebelum: Json | null = null;
  if (aksi !== "tambah") {
    t = (await satu(k, "SELECT * FROM transaksi WHERE id = ? FOR UPDATE", [tid]))!;
    if (t.sesi_kas_id !== s.id || (await sidikTransaksi(k, tid!)) !== teks(p.sidik)) throw new GalatRpc("Transaksi berubah. Muat ulang");
    sebelum = (await rincianKoreksiPenjualan(k, { tid: tid! })) as Json | null;
    if (aksi === "pulihkan") {
      if (t.status !== "dihapus" || t.status_sebelum !== "lunas") throw new GalatRpc("Hanya penjualan lunas di tempat sampah yang bisa dipulihkan");
    } else if (t.status !== "lunas") throw new GalatRpc("Hanya transaksi lunas yang bisa diperbaiki");
  }
  // sidik pratinjau: shift, hitungan kas, rincian transaksi, stok outlet, SO terakhir, resep, HPP bahan, menu, dan isi permintaan
  const so = (await satu(k, "SELECT MAX(created_at) m FROM opname WHERE outlet_id = ?", [o]))?.m;
  const sidikPreview = md5(jsonbTeks({
    sesi: keJsonPg("sesi_kas", s), hitung: await kasRingkas(k, s.id as string), transaksi: sebelum,
    stok: mdRows((await q(k, "SELECT * FROM stok WHERE outlet_id = ? ORDER BY id", [o])).map((r) => keJsonPg("stok", r))),
    so: so == null ? null : waktuPgJson(String(so)),
    resep: mdRows((await q(k, "SELECT * FROM resep ORDER BY id")).map((r) => keJsonPg("resep", r))),
    hpp: mdRows((await q(k, "SELECT id, CAST(harga_pokok AS CHAR) h FROM bahan ORDER BY id")).map((r) => [r.id, r.h == null ? null : Number(r.h)])),
    menu: mdRows((await q(k, "SELECT id, titipan, harga_titip, deleted_at FROM menu ORDER BY id")).map((r) => [r.id, !!Number(r.titipan), r.harga_titip == null ? null : Number(r.harga_titip), r.deleted_at == null ? null : waktuPgJson(String(r.deleted_at))])),
    p: tanpa(p, "pratinjau", "sidik_preview"),
  }));
  if (!preview && sidikPreview !== teks(p.sidik_preview)) throw new GalatRpc("Perhitungan berubah. Lihat pratinjau kembali");

  await k.c.query("SAVEPOINT koreksi_penjualan");
  const aturan = await aturanTutupBuku(k);
  let stokBaru = new Map<string, bigint>(), waktu: Date | null = null;
  const resepLama = new Map<string, bigint>();
  if (aksi === "tambah" || aksi === "edit") {
    if (aksi === "edit") {
      for (const it of await q(k, "SELECT menu_id, varian_ids, qty FROM item_transaksi WHERE transaksi_id = ?", [tid])) {
        const vids = (typeof it.varian_ids === "string" ? JSON.parse(it.varian_ids) : it.varian_ids) as string[];
        for (const [b, j] of await resepBaris(k, it.menu_id as string, vids, Number(it.qty))) resepLama.set(b, (resepLama.get(b) ?? B0) + j);
      }
      for (const [b, j] of resepLama) resepLama.set(b, -j);
      if (t!.sumber_penjualan != null) throw new GalatRpc("Impor dokumen lama: perbaiki dari dokumen sumber agar rincian dan laporan tidak bertentangan");
      if (t!.promo_snapshot != null || (await satu(k, "SELECT 1 FROM pembayaran WHERE transaksi_id = ? GROUP BY transaksi_id HAVING COUNT(*) <> 1", [tid])))
        throw new GalatRpc("Transaksi promo/split: gunakan koreksi kanal/metode atau batalkan dan catat pengganti dengan bukti");
    }
    const tanggal = tanggalPg(p.tanggal);
    const kini = new Date();
    const tglShift = s.tanggal_shift == null ? tglOp(new Date(`${String(s.dibuka_at).replace(" ", "T")}Z`), aturan) : String(s.tanggal_shift);
    if (tanggal == null || tanggal !== tglShift || tanggal > tglOp(kini, aturan)) throw new GalatRpc("Tanggal harus sesuai shift asli dan tidak boleh masa depan");
    const dibuat = t ? new Date(`${String(t.created_at).replace(" ", "T")}Z`) : null;
    if (aksi === "edit" && tanggal !== tglOp(dibuat!, aturan)) throw new GalatRpc("Pemindahan tanggal: batalkan dan catat pengganti pada shift tujuan");
    if (aksi === "edit") waktu = dibuat;
    else {
      const jamT = teks(p.jam), jam = jamT == null || jamT === "" ? "21:00" : jamT;
      const m = jam.match(/^\s*(\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?\s*$/);
      if (!m) throw new GalatRpc(`invalid input syntax for type time: "${jam}"`);
      const [jj, mm, dd] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
      if (jj > 24 || mm > 59 || dd > 60 || (jj === 24 && (mm > 0 || dd > 0))) throw new GalatRpc(`date/time field value out of range: "${jam}"`);
      const tglDasar = jj < 3 ? tambahHari(tanggal, 1) : tanggal;
      if (m[3] !== undefined || jj === 24 || jam !== jam.trim()) throw new GalatRpc(`invalid input syntax for type timestamp with time zone: "${tglDasar}T${jam}:00+07:00"`);
      waktu = new Date(Date.parse(`${tglDasar}T${m[1].padStart(2, "0")}:${m[2]}:00+07:00`));
    }
    if (tglOp(waktu!, aturan) !== tanggal) throw new GalatRpc("Jam di luar tanggal operasional");
    const kanal = enumPg(teks(p.kanal), "kanal_jual", KANAL), metode = enumPg(teks(p.metode), "metode_bayar", METODE);
    if (kanal == null || metode == null) throw new GalatRpc("Pilih kanal dan metode pembayaran");
    if (jenisJsonb(p.items === undefined ? null : p.items) !== "array" || (p.items as unknown[]).length < 1 || (p.items as unknown[]).length > 100) throw new GalatRpc("Isi 1–100 baris menu");
    const items: Json[] = [];
    let sub = 0, biaya = 0;
    for (const itv of p.items as unknown[]) {
      const it = (itv != null && typeof itv === "object" && !Array.isArray(itv) ? itv : {}) as Json;
      const mid = uuidPg(it.menu_id);
      const m = mid == null ? undefined : await satu(k, "SELECT * FROM menu WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [mid]);
      if (!m) throw new GalatRpc("Menu tidak tersedia");
      const qty = intPg(it.qty), harga = bigintPg(it.harga);
      if (qty == null || qty < 1 || qty > 1000 || harga == null || harga < 0 || harga > 100000000) throw new GalatRpc("Jumlah/harga menu tidak valid");
      const vids = (it.varian_ids === undefined ? [] : elemen(it.varian_ids)).map((x) => uuidPg(x)) as string[];
      for (const v of vids) if (v == null || !(await satu(k, "SELECT 1 FROM varian WHERE id = ? AND menu_id = ? AND deleted_at IS NULL", [v, m.id]))) throw new GalatRpc("Varian tidak sesuai menu");
      let oldi: Json | undefined;
      if (aksi === "edit") {
        const iid = teks(it.id) === "" ? null : uuidPg(it.id);
        oldi = (await q(k, "SELECT * FROM item_transaksi WHERE transaksi_id = ? AND id = ? AND menu_id = ?", [tid, iid, m.id]))
          .find((r) => jsonbTeks(typeof r.varian_ids === "string" ? JSON.parse(r.varian_ids) : r.varian_ids) === jsonbTeks(vids));
      }
      const ih = oldi ? Number(oldi.hpp_teoritis) : Number(m.titipan) ? Number(m.harga_titip ?? 0) : await hppResep(k, m.id as string, vids);
      items.push({ menu_id: m.id, nama: oldi ? oldi.nama : m.nama, qty, harga, hpp: ih, varian_ids: vids });
      sub += qty * harga; biaya += qty * ih;
      for (const [b, j] of await resepBaris(k, m.id as string, vids, qty)) stokBaru.set(b, (stokBaru.get(b) ?? B0) - j);
    }
    if (disk < 0 || disk >= sub) throw new GalatRpc("Diskon harus lebih kecil dari subtotal");
    if (aksi === "tambah") {
      tid = randomUUID();
      const no = Number((await satu(k, "SELECT COALESCE(MAX(nomor), 0) + 1 n FROM transaksi WHERE outlet_id = ? AND created_at >= ? AND created_at < ?",
        [o, awalOp(tanggal, aturan), awalOp(tambahHari(tanggal, 1), aturan)]))!.n);
      const kor = { jenis: "susulan_akunting", jam_pasti: boolPg(p.jam_pasti) ?? false, alasan, dicatat_at: waktuPgJson(new Date().toISOString().replace("T", " ").replace("Z", "")), hpp_basis: "Resep/HPP saat pencatatan; data baru dibekukan" };
      await k.c.query(`INSERT INTO transaksi (id, client_id, outlet_id, sesi_kas_id, nomor, kanal, tipe, catatan, subtotal, diskon, total, hpp_teoritis, status, status_pesanan, dibuat_oleh, operator_nama, created_at, koreksi_penjualan)
        VALUES (?, ?, ?, ?, ?, ?, 'take_away', ?, ?, ?, ?, ?, 'lunas', 'diambil', ?, 'Koreksi Akunting', ?, ?)`,
      [tid, req, o, s.id, no, kanal, alasan, sub, disk, sub - disk, biaya, uid, waktu!.toISOString().replace("T", " ").replace("Z", ""), JSON.stringify(kor)]);
    } else {
      await ubah(k, "transaksi", "id = ?", [tid], { kanal, subtotal: sub, diskon: disk, total: sub - disk, hpp_teoritis: biaya });
      await k.c.query("DELETE FROM item_transaksi WHERE transaksi_id = ?", [tid]);
      await k.c.query("DELETE FROM pembayaran WHERE transaksi_id = ?", [tid]);
    }
    for (const it of items)
      await k.c.query("INSERT INTO item_transaksi (id, transaksi_id, menu_id, nama, qty, harga, hpp_teoritis, varian_ids) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)", [tid, it.menu_id, it.nama, it.qty, it.harga, it.hpp, JSON.stringify(it.varian_ids)]);
    if (metode === "qris" && (await satu(k, "SELECT 1 FROM transaksi t JOIN outlet o ON o.id = t.outlet_id WHERE t.id = ? AND o.qris_mode = 'dinamis'", [tid]))) throw new GalatRpc("QRIS dinamis menunggu konfigurasi penyedia. Pilih metode lain");
    await k.c.query("INSERT INTO pembayaran (id, transaksi_id, metode, nominal, diterima) VALUES (UUID(), ?, ?, ?, ?)", [tid, metode, sub - disk, metode === "tunai" ? sub - disk : null]);
    // trigger rekonsiliasi_internal.batalkan_verifikasi (item & pembayaran berubah)
    await k.c.query("UPDATE rekonsiliasi_internal__verifikasi_transaksi SET batal_at = UTC_TIMESTAMP(6) WHERE transaksi_id = ? AND batal_at IS NULL", [tid]);
  } else if (aksi === "hapus") {
    stokBaru = new Map();
    await ubah(k, "transaksi", "id = ?", [tid], (l) => ({ status_sebelum: l.status, status: "dihapus", dihapus_at: new Date().toISOString().replace("T", " ").replace("Z", ""), dihapus_oleh: uid, dihapus_alasan: alasan }));
  } else {
    const l = await satu(k, "SELECT JSON_EXTRACT(nilai_baru, '$.stok_sebelum') s FROM log_aktivitas WHERE entitas = 'transaksi' AND entitas_id = ? AND aksi = 'akunting_hapus' ORDER BY waktu DESC LIMIT 1", [String(tid)]);
    const sb = l?.s == null ? null : (typeof l.s === "string" ? JSON.parse(l.s) : l.s);
    if (sb == null) throw new GalatRpc("Pulihkan transaksi lama melalui tempat sampah Laporan POS");
    stokBaru = new Map(Object.entries(sb as Json).map(([b, v]) => [b, dec(v)]));
    await ubah(k, "transaksi", "id = ?", [tid], { status: "lunas", status_sebelum: null, dihapus_at: null, dihapus_oleh: null, dihapus_alasan: null });
  }
  const stokLama = new Map<string, bigint>();
  for (const r of await q(k, "SELECT bahan_id, CAST(SUM(jumlah) AS CHAR) j FROM mutasi_stok WHERE ref_id = ? AND jenis IN ('pemakaian','koreksi','void') GROUP BY bahan_id", [tid])) stokLama.set(r.bahan_id as string, dec(r.j));
  if (aksi === "edit") {
    for (const b of new Set([...stokLama.keys(), ...stokBaru.keys(), ...resepLama.keys()]))
      stokBaru.set(b, (stokLama.get(b) ?? B0) + (stokBaru.get(b) ?? B0) - (resepLama.get(b) ?? B0));
  }
  const dilewati: string[] = [];
  const acuan = t ? String(t.created_at) : waktu!.toISOString().replace("T", " ").replace("Z", "");
  for (const b of [...new Set([...stokLama.keys(), ...stokBaru.keys()])].sort()) {
    const delta = (stokBaru.get(b) ?? B0) - (stokLama.get(b) ?? B0);
    if (delta === B0) continue;
    if (await satu(k, "SELECT 1 FROM opname op JOIN item_opname io ON io.opname_id = op.id WHERE op.outlet_id = ? AND op.mode = 'asli' AND io.bahan_id = ? AND op.created_at >= ?", [o, b, acuan])) { dilewati.push(b); continue; }
    await geserStok(k, "asli", o, b, teksDec(delta), aksi === "tambah" ? "pemakaian" : aksi === "hapus" ? "void" : "koreksi", tid, `Akunting ${aksi}: ${alasan}`);
  }
  const h = (await kasRingkas(k, s.id as string))!;
  const cash = h.seharusnya == null || s.modal_laci == null ? null : Number(h.seharusnya) - Number(s.modal_laci);
  const setoran = s.setoran == null ? null : Number(s.setoran);
  await k.c.query("UPDATE sesi_kas SET seharusnya = ?, kas_seharusnya = ?, selisih = ? WHERE id = ?", [cash, h.seharusnya, setoran == null || cash == null ? null : setoran - cash, s.id]);
  await catatOutlet(k, String(s.outlet_id), ["transaksi", "item_transaksi", "pembayaran", "sesi_kas"], { antrean: true });
  const sesudah = (await rincianKoreksiPenjualan(k, { tid: tid! })) as Json | null;
  const lamaObj: Json = {};
  for (const [b, j] of stokLama) lamaObj[b] = angka(j);
  await catatLog(k, `akunting_${aksi}`, "transaksi", String(tid), tanpa(sebelum, "riwayat"), {
    alasan, data: tanpa(sesudah, "riwayat"), kas_lama: keJsonPg("sesi_kas", s), seharusnya: cash, setoran_tetap: setoran, stok_sebelum: lamaObj, stok_dilewati_so: dilewati,
    hpp_basis: "HPP lama dipertahankan untuk item yang sama; item baru memakai resep sekarang",
  });
  const total = (sesudah?.transaksi as Json | undefined)?.total;
  const hasil = {
    id: tid, total: total == null ? null : Number(total), ok: "Tersimpan. Laporan dan kas diperbarui; setoran aktual dipertahankan.", stok_dilewati_so: dilewati,
    sidik_preview: sidikPreview, pratinjau: preview,
    kas_sebelum: { setoran, seharusnya: s.seharusnya == null ? null : Number(s.seharusnya), selisih: s.selisih == null ? null : Number(s.selisih) },
    kas_sesudah: { setoran, seharusnya: cash, selisih: setoran == null || cash == null ? null : setoran - cash },
  };
  if (preview) { await k.c.query("ROLLBACK TO SAVEPOINT koreksi_penjualan"); return hasil; }
  await k.c.query("RELEASE SAVEPOINT koreksi_penjualan");
  await k.c.query("INSERT INTO penjualan_internal__permintaan (id, payload, hasil, pengguna) VALUES (?, ?, ?, ?)", [req, md5(jsonbTeks(p)), JSON.stringify(hasil), uid]);
  return hasil;
}
