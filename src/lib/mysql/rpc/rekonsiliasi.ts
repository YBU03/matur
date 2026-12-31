// M2 batch E: rekonsiliasi kas (periksa, koreksi pengeluaran, verifikasi transaksi harian), revisi aktual kas,
// rincian koreksi penjualan. Sidik (md5) dihitung dari teks jsonb setara PostgreSQL agar pratinjau ↔ simpan konsisten.
import { createHash } from "node:crypto";
import { aturanTutupBuku, GalatRpc, q, satu, tambahHari, tglOp, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { catatLog, jsonbTeks, keJsonPg, waktuPgJson } from "./umum";
import { kasRingkas } from "./kas";
import { panjang, trimPg } from "./pengguna";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const md5 = (s: string) => createHash("md5").update(s).digest("hex");
const utc = (v: unknown) => new Date(String(v).replace(" ", "T") + "Z");
const PUSAT = ["owner", "admin_pusat", "finance"];
const uuidTeks = (v: unknown) => {
  if (v == null) return null;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  if (!/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(s)) throw new GalatRpc(`invalid input syntax for type uuid: "${s}"`);
  return s.toLowerCase();
};
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const bigintPg = (v: unknown) => {
  const s = teks(v);
  if (s == null) return null;
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type bigint: "${s}"`);
  return Number(s);
};
const tanggalPg = (v: unknown) => {
  const s = teks(v);
  if (s == null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.trim()) || Number.isNaN(Date.parse(`${s.trim()}T00:00:00Z`))) throw new GalatRpc(`invalid input syntax for type date: "${s}"`);
  return s.trim();
};

/** rekonsiliasi_internal.tanggal_sesi(sid) */
export async function tanggalSesi(k: Konteks, sid: string): Promise<string | null> {
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ?", [sid]);
  if (!s || !k.uid || !(await bolehOutlet(k, s.outlet_id as string))) return null;
  const tb = await aturanTutupBuku(k);
  const trx = await q(k, "SELECT created_at FROM transaksi WHERE sesi_kas_id = ? AND status NOT IN ('draft', 'dihapus')", [sid]);
  if (trx.length) return trx.map((t) => tglOp(utc(t.created_at), tb)).sort().at(-1)!;
  const b = await satu(k, "SELECT CAST(MAX(tanggal) AS CHAR) t FROM biaya_outlet WHERE sesi_kas_id = ? AND deleted_at IS NULL", [sid]);
  if (b?.t) return String(b.t);
  if (s.ditutup_at == null) return tglOp(new Date(), tb);
  return s.tanggal_shift != null ? String(s.tanggal_shift) : tglOp(utc(s.dibuka_at), tb);
}

/** rekonsiliasi_internal.cocok_sesi(sid, d) */
export async function cocokSesi(k: Konteks, sid: string | null, d: string | null): Promise<boolean> {
  if (!sid || d == null || !k.uid) return false;
  const s = await satu(k, "SELECT outlet_id, ditutup_at FROM sesi_kas WHERE id = ?", [sid]);
  if (!s || !(await bolehOutlet(k, s.outlet_id as string))) return false;
  if ((await tanggalSesi(k, sid)) === d) return true;
  const tb = await aturanTutupBuku(k);
  if (s.ditutup_at == null && d === tglOp(new Date(), tb)) return true;
  const trx = await q(k, "SELECT created_at FROM transaksi WHERE sesi_kas_id = ? AND status NOT IN ('draft', 'dihapus')", [sid]);
  return trx.some((t) => tglOp(utc(t.created_at), tb) === d);
}

/** rekonsiliasi_internal.sidik_transaksi(p_id) — md5 teks jsonb {transaksi, bayar, items}. */
export async function sidikTransaksi(k: Konteks, id: string): Promise<string | null> {
  const t = await satu(k, "SELECT * FROM transaksi WHERE id = ?", [id]);
  if (!t || !k.uid || !(await bolehOutlet(k, t.outlet_id as string))) return null;
  const bayar = (await q(k, "SELECT * FROM pembayaran WHERE transaksi_id = ? ORDER BY id", [id])).map((r) => keJsonPg("pembayaran", r));
  const items = (await q(k, "SELECT * FROM item_transaksi WHERE transaksi_id = ? ORDER BY id", [id])).map((r) => keJsonPg("item_transaksi", r));
  return md5(jsonbTeks({ transaksi: keJsonPg("transaksi", t), bayar, items }));
}

/** rekonsiliasi_internal.status_transaksi(p_id) — verifikasi aktif yang sidiknya masih cocok. */
export async function statusVerifikasi(k: Konteks, id: string): Promise<Json | null> {
  const sidik = await sidikTransaksi(k, id);
  if (sidik == null) return null;
  const v = await satu(k, "SELECT nama, created_at, alasan FROM rekonsiliasi_internal__verifikasi_transaksi WHERE transaksi_id = ? AND batal_at IS NULL AND sidik = ? ORDER BY created_at DESC LIMIT 1", [id, sidik]);
  return v ? { nama: v.nama, waktu: waktuPgJson(String(v.created_at)), alasan: v.alasan } : null;
}

/** verifikasi_transaksi_harian(p_id, p_sidik, p_alasan) */
export async function verifikasiTransaksiHarian(k: Konteks, a: { p_id: string; p_sidik: string | null; p_alasan: string | null }) {
  if (!k.uid || !(await punyaPeran(k, PUSAT))) throw new GalatRpc("Hanya Owner/Admin Pusat/Akunting");
  if (panjang(trimPg(a.p_alasan)) < 3 || panjang(a.p_alasan) > 500) throw new GalatRpc("Isi alasan pemeriksaan (3–500 huruf)");
  const t = await satu(k, "SELECT * FROM transaksi WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!t || t.status !== "lunas" || t.mode !== "asli" || !(await bolehOutlet(k, t.outlet_id as string))) throw new GalatRpc("Transaksi tidak tersedia");
  await k.c.query("SELECT id FROM pembayaran WHERE transaksi_id = ? ORDER BY id FOR UPDATE", [a.p_id]);
  await k.c.query("SELECT id FROM item_transaksi WHERE transaksi_id = ? ORDER BY id FOR UPDATE", [a.p_id]);
  const sidik = await sidikTransaksi(k, a.p_id);
  if (sidik !== a.p_sidik) throw new GalatRpc("Transaksi berubah. Muat ulang sebelum memverifikasi");
  if ((await statusVerifikasi(k, a.p_id)) != null) return null;
  const nama = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? "Akunting";
  await sisip(k, "rekonsiliasi_internal__verifikasi_transaksi", { transaksi_id: a.p_id, sidik, alasan: trimPg(a.p_alasan), pengguna_id: k.uid, nama });
  await catatLog(k, "verifikasi_transaksi", "transaksi", a.p_id, null,
    { alasan: trimPg(a.p_alasan), outlet_id: t.outlet_id, tanggal: tglOp(utc(t.created_at), await aturanTutupBuku(k)), sidik });
  return null;
}

/** periksa_rekonsiliasi_kas(p_sesi) — data pratinjau rekonsiliasi satu kas. */
export async function periksaRekonsiliasiKas(k: Konteks, a: { p_sesi: string }) {
  if (!k.uid || !(await punyaPeran(k, PUSAT))) throw new GalatRpc("Hanya Owner/Admin Pusat/Akunting");
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ?", [a.p_sesi]);
  if (!s || s.mode !== "asli" || !(await bolehOutlet(k, s.outlet_id as string))) throw new GalatRpc("Kas tidak tersedia");
  const t = (await tanggalSesi(k, s.id as string))!;
  const h = await kasRingkas(k, s.id as string);
  const tb = await aturanTutupBuku(k);
  const biayaRows = await q(k, "SELECT * FROM biaya_outlet WHERE outlet_id = ? AND mode = ? AND deleted_at IS NULL ORDER BY tanggal, created_at", [s.outlet_id, s.mode]);
  const biaya: Json[] = [];
  for (const x of biayaRows) {
    const tgl = String(x.tanggal);
    if (!(x.sesi_kas_id === s.id || (await cocokSesi(k, s.id as string, tgl)))) continue;
    biaya.push({ id: x.id, tanggal: tgl, jumlah: Number(x.jumlah), sumber: x.sumber, keterangan: x.keterangan ?? null, sesi_kas_id: x.sesi_kas_id ?? null,
      tanggal_shift: x.sesi_kas_id ? await tanggalSesi(k, x.sesi_kas_id as string) : null,
      tanggal_sesuai: await cocokSesi(k, x.sesi_kas_id as string | null, tgl), sidik: md5(jsonbTeks(keJsonPg("biaya_outlet", x))),
      dilindungi: !!(await satu(k, "SELECT 1 FROM belanja_bahan_outlet WHERE biaya_id = ?", [x.id])) });
  }
  const pilihan: Json[] = [];
  for (const x of await q(k, "SELECT * FROM sesi_kas WHERE outlet_id = ? AND mode = ? ORDER BY dibuka_at", [s.outlet_id, s.mode])) {
    const tx = await tanggalSesi(k, x.id as string);
    if (tx == null || tx < tambahHari(t, -31) || tx > tambahHari(t, 31)) continue;
    const tg = new Set((await q(k, "SELECT created_at FROM transaksi WHERE sesi_kas_id = ? AND status NOT IN ('draft', 'dihapus')", [x.id])).map((z) => tglOp(utc(z.created_at), tb)));
    if (x.ditutup_at == null) tg.add(tglOp(new Date(), tb));
    pilihan.push({ id: x.id, tanggal: tx, nama: x.nama_kasir ?? null, dibuka_at: waktuPgJson(String(x.dibuka_at)), ditutup_at: x.ditutup_at == null ? null : waktuPgJson(String(x.ditutup_at)), tanggal_terkait: [...tg].sort() });
  }
  const log = await q(k, "SELECT waktu, pengguna_id, nilai_lama, nilai_baru FROM log_aktivitas WHERE entitas = 'sesi_kas' AND entitas_id = ? AND aksi = 'rekonsiliasi_kas' ORDER BY waktu DESC LIMIT 20", [String(s.id)]);
  const js = (v: unknown) => (v == null ? null : typeof v === "string" ? JSON.parse(v) : v);
  const riwayat: Json[] = [];
  for (const l of log) {
    const baru = js(l.nilai_baru) as Json | null;
    riwayat.push({ waktu: waktuPgJson(String(l.waktu)), nama: (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [l.pengguna_id]))?.nama ?? null,
      alasan: baru?.alasan == null ? null : teks(baru.alasan), lama: js(l.nilai_lama), baru });
  }
  riwayat.sort((x, y) => (String(x.waktu) < String(y.waktu) ? 1 : String(x.waktu) > String(y.waktu) ? -1 : 0));
  const penyerahan = (await q(k, "SELECT * FROM pos_kas_keluar WHERE sesi_id = ?", [s.id])).map((r) => ({ jumlah: Number(r.jumlah), data: keJsonPg("pos_kas_keluar", r) }));
  return { sesi: keJsonPg("sesi_kas", s), tanggal: t, hitung: h, biaya, pilihan, riwayat, penyerahan };
}

/** koreksi_rekonsiliasi_kas(p) — pratinjau / simpan pemindahan pengeluaran antar shift (tanggal, nominal, sumber). */
export async function koreksiRekonsiliasiKas(k: Konteks, a: { p: Json | null }) {
  const p = a.p ?? {};
  const alasan = p.alasan == null ? null : trimPg(teks(p.alasan));
  const simpanS = teks(p.simpan);
  let simpan = false;
  if (simpanS != null) {
    const b = simpanS.trim().toLowerCase();
    if (["t", "true", "y", "yes", "on", "1"].includes(b)) simpan = true;
    else if (!["f", "false", "n", "no", "off", "0"].includes(b)) throw new GalatRpc(`invalid input syntax for type boolean: "${simpanS}"`);
  }
  if (!k.uid || !(await punyaPeran(k, PUSAT))) throw new GalatRpc("Hanya Owner/Admin Pusat/Akunting");
  let b = await satu(k, "SELECT * FROM biaya_outlet WHERE id = ?", [uuidTeks(p.id)]);
  if (!b || b.deleted_at != null || b.mode !== "asli" || !(await bolehOutlet(k, b.outlet_id as string))) throw new GalatRpc("Pengeluaran tidak tersedia");
  await k.c.query("SELECT id FROM outlet WHERE id = ? FOR UPDATE", [b.outlet_id]);
  const sesiTeks = teks(p.sesi_id);
  let target = sesiTeks == null || sesiTeks === "" ? null : uuidTeks(sesiTeks);
  const tanggal = tanggalPg(p.tanggal), jumlah = bigintPg(p.jumlah), sumber = teks(p.sumber);
  if (tanggal == null || jumlah == null || jumlah <= 0 || jumlah > 1e12 || sumber == null || !["laci", "pusat"].includes(sumber)) throw new GalatRpc("Isi tanggal, nominal dan sumber yang valid");
  if (sumber === "pusat") target = null;
  else if (target == null) throw new GalatRpc("Pilih shift untuk pengeluaran laci");
  const ids = [...new Set([b.sesi_kas_id as string | null, target].filter((x): x is string => x != null))].sort();
  if (ids.length) {
    await k.c.query("SELECT id FROM sesi_kas WHERE id IN (?) ORDER BY id FOR UPDATE", [ids]);
    await k.c.query("SELECT id FROM transaksi WHERE sesi_kas_id IN (?) ORDER BY id FOR UPDATE", [ids]);
    await k.c.query("SELECT pay.id FROM pembayaran pay JOIN transaksi t ON t.id = pay.transaksi_id WHERE t.sesi_kas_id IN (?) ORDER BY pay.id FOR UPDATE", [ids]);
    await k.c.query("SELECT id FROM biaya_outlet WHERE sesi_kas_id IN (?) ORDER BY id FOR UPDATE", [ids]);
  }
  b = (await satu(k, "SELECT * FROM biaya_outlet WHERE id = ? FOR UPDATE", [b.id]))!;
  const bJson = keJsonPg("biaya_outlet", b);
  if (b.deleted_at != null || md5(jsonbTeks(bJson)) !== teks(p.sidik_biaya)) throw new GalatRpc("Pengeluaran berubah. Muat ulang");
  if (target != null) {
    const x = await satu(k, "SELECT id FROM sesi_kas WHERE id = ? AND outlet_id = ? AND mode = ?", [target, b.outlet_id, b.mode]);
    if (!x || !(await cocokSesi(k, target, tanggal))) throw new GalatRpc("Tanggal pengeluaran harus sesuai tanggal shift tujuan");
  }
  const sebelum: Json[] = [], sesudah: Json[] = [];
  const daftarSesi = ids.length ? await q(k, "SELECT * FROM sesi_kas WHERE id IN (?) ORDER BY id", [ids]) : [];
  for (const s of daftarSesi) {
    if (s.outlet_id !== b.outlet_id || s.mode !== b.mode || Number(s.pending_offline ?? 0) > 0) throw new GalatRpc("Tunggu antrean offline selesai atau pilih kas outlet yang sesuai");
    const h = (await kasRingkas(k, s.id as string))!;
    const tgl = await tanggalSesi(k, s.id as string);
    sebelum.push({ id: s.id, tanggal: tgl, hitung: h, setoran: s.setoran == null ? null : Number(s.setoran), seharusnya: s.seharusnya == null ? null : Number(s.seharusnya), selisih: s.selisih == null ? null : Number(s.selisih) });
    const delta = (b.sesi_kas_id === s.id && b.sumber === "laci" ? Number(b.jumlah) : 0) - (target === s.id && sumber === "laci" ? jumlah : 0);
    const eks = h.seharusnya == null || s.modal_laci == null ? null : Number(h.seharusnya) - Number(s.modal_laci) + delta;
    const aktual = s.setoran == null ? null : Number(s.setoran);
    sesudah.push({ id: s.id, tanggal: tgl, setoran: aktual, seharusnya: eks, selisih: aktual == null || eks == null ? null : aktual - eks });
  }
  const sidik = md5(jsonbTeks({ biaya: bJson, sebelum, sesudah, tanggal, jumlah, sumber, target }));
  if (simpan) {
    if (panjang(alasan ?? "") < 3 || panjang(alasan) > 500) throw new GalatRpc("Isi alasan koreksi (3–500 huruf)");
    if (sidik !== teks(p.sidik)) throw new GalatRpc("Perhitungan berubah. Periksa pratinjau kembali");
    // matur.biaya_final = 1 → tempel_sesi_biaya & jaga_biaya_tutup dilewati; jaga_belanja tetap berlaku.
    if ((await satu(k, "SELECT 1 FROM belanja_bahan_outlet WHERE biaya_id = ?", [b.id])) && (jumlah !== Number(b.jumlah) || tanggal !== String(b.tanggal)))
      throw new GalatRpc("Pembelian terkait penerimaan: nominal, kategori, tanggal dan penghapusannya dilindungi. Gunakan koreksi terpisah agar riwayat stok tetap cocok.");
    k.biayaFinal = true;
    await ubah(k, "biaya_outlet", "id = ?", [b.id], { tanggal, jumlah, sumber, sesi_kas_id: target });
    for (const s of daftarSesi) {
      const h = (await kasRingkas(k, s.id as string))!;
      const eks = h.seharusnya == null || s.modal_laci == null ? null : Number(h.seharusnya) - Number(s.modal_laci);
      await ubah(k, "sesi_kas", "id = ?", [s.id], { kas_seharusnya: h.seharusnya, seharusnya: eks, selisih: s.setoran == null || eks == null ? null : Number(s.setoran) - eks });
      await catatLog(k, "rekonsiliasi_kas", "sesi_kas", String(s.id), keJsonPg("sesi_kas", s),
        { alasan, outlet_id: s.outlet_id, tanggal: await tanggalSesi(k, s.id as string), biaya_id: b.id, seharusnya: eks, selisih: s.setoran == null || eks == null ? null : Number(s.setoran) - eks });
    }
    await catatLog(k, "rekonsiliasi_pengeluaran", "biaya_outlet", String(b.id), bJson, { alasan, outlet_id: b.outlet_id, tanggal, jumlah, sumber, sesi_kas_id: target });
  }
  return { sidik, sebelum, sesudah, tersimpan: simpan };
}

/** revisi_aktual_kas(p) — revisi angka aktual kas final, dengan audit di revisi_aktual_kas. */
export async function revisiAktualKas(k: Konteks, a: { p: Json | null }) {
  const p = a.p ?? {};
  const v = bigintPg(p.aktual);
  if (!k.uid || !(await punyaPeran(k, PUSAT))) throw new GalatRpc("Hanya Accounting/Owner/Admin Pusat");
  if (v == null || v < 0 || v > 1e12 || panjang(trimPg(teks(p.alasan))) < 3) throw new GalatRpc("Isi nominal valid dan alasan revisi");
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [uuidTeks(p.sesi_id)]);
  if (!s || s.mode !== "asli" || s.ditutup_at == null) throw new GalatRpc("Pilih kas asli yang sudah ditutup");
  if (Number(s.pending_offline ?? 0) > 0) throw new GalatRpc("Tunggu transaksi offline selesai disinkronkan");
  const tim = Number(s.pos_tim) === 1;
  const lamaV = tim ? s.fisik_akhir : s.setoran;
  const lama = lamaV == null ? null : Number(lamaV);
  if (lama !== bigintPg(p.sebelum)) throw new GalatRpc("Angka sudah berubah. Muat ulang sebelum revisi");
  if (lama === v) return null;
  const nama = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? "Accounting";
  await sisip(k, "revisi_aktual_kas", { sesi_id: s.id, lama, baru: v, alasan: [...trimPg(teks(p.alasan))].slice(0, 500).join(""), pengguna_id: k.uid, nama });
  const kurang = (x: unknown, y: unknown) => (x == null || y == null ? null : Number(x) - Number(y));
  await ubah(k, "sesi_kas", "id = ?", [s.id], tim ? { fisik_akhir: v, setoran: kurang(v, s.modal_laci), selisih: kurang(v, s.kas_seharusnya) } : { setoran: v, selisih: kurang(v, s.seharusnya) });
  return null;
}

/** rincian_koreksi_penjualan(tid) — penjualan_internal.rincian. */
export async function rincianKoreksiPenjualan(k: Konteks, a: { tid: string }) {
  const t = await satu(k, "SELECT * FROM transaksi WHERE id = ? AND mode = 'asli'", [a.tid]);
  if (!t || !k.uid || !(await punyaPeran(k, PUSAT)) || !(await bolehOutlet(k, t.outlet_id as string))) return null;
  const items = (await q(k, "SELECT * FROM item_transaksi WHERE transaksi_id = ? ORDER BY id", [a.tid])).map((r) => keJsonPg("item_transaksi", r));
  const bayar = (await q(k, "SELECT * FROM pembayaran WHERE transaksi_id = ? ORDER BY id", [a.tid])).map((r) => keJsonPg("pembayaran", r));
  const js = (v: unknown) => (v == null ? null : typeof v === "string" ? JSON.parse(v) : v);
  const riwayat: Json[] = [];
  for (const l of await q(k, "SELECT * FROM log_aktivitas WHERE entitas = 'transaksi' AND entitas_id = ? ORDER BY waktu DESC LIMIT 30", [String(a.tid)]))
    riwayat.push({ waktu: waktuPgJson(String(l.waktu)), aksi: l.aksi, lama: js(l.nilai_lama), baru: js(l.nilai_baru), nama: (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [l.pengguna_id]))?.nama ?? null });
  riwayat.sort((x, y) => (String(x.waktu) < String(y.waktu) ? 1 : String(x.waktu) > String(y.waktu) ? -1 : 0));
  return { transaksi: keJsonPg("transaksi", t), sidik: await sidikTransaksi(k, a.tid), items, bayar, riwayat };
}

/** md5(to_jsonb(biaya_outlet)::text) — sidik baris pengeluaran (dipakai pratinjau koreksi). */
export async function sidikBiaya(k: Konteks, id: string) {
  const b = await satu(k, "SELECT * FROM biaya_outlet WHERE id = ?", [id]);
  return b ? md5(jsonbTeks(keJsonPg("biaya_outlet", b))) : null;
}
