// M2 batch I: POS tim — void langsung dari tablet (tanpa PIN), simpan/batal draft pesanan.
import { randomUUID } from "node:crypto";
import { GalatRpc, q, satu, sekarangMysql, type Konteks } from "./dasar";
import { bolehOutlet } from "./izin";
import { catatLog, kunci, peranDiOutlet, sha256, waktuPgJson } from "./umum";
import { geserStok, katalogPos } from "./pos-checkout";
import { cekPinTim, perangkatTim } from "./pos-akses";
import { statusPosTim } from "./pos-shift";
import { panjang, trimPg } from "./pengguna";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const negasi = (j: string) => (j.startsWith("-") ? j.slice(1) : `-${j}`);
/** to_char(n, 'FM999G999G999') — lebih dari 9 digit menjadi tanda pagar seperti PostgreSQL. */
const rupiah = (n: number) => (Math.abs(n) >= 1e9 ? "###,###,###" : (n < 0 ? "-" : "") + Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ","));

/** void_pos_langsung(p_outlet, p_device, p_transaksi, p_kategori, p_catatan, p_nama) */
export async function voidPosLangsung(k: Konteks, a: { p_outlet: string; p_device: string | null; p_transaksi: string; p_kategori: string | null; p_catatan: string | null; p_nama: string | null }) {
  const kat = trimPg(a.p_kategori), cat = trimPg(a.p_catatan), nm = trimPg(a.p_nama);
  if (!(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  if (!(await perangkatTim(k, a.p_outlet, a.p_device))) throw new GalatRpc("Gunakan tablet outlet yang disetujui");
  const o = await satu(k, "SELECT * FROM outlet WHERE id = ?", [a.p_outlet]);
  if (Number(o?.void_wajib_pin ?? 0) === 1) throw new GalatRpc("Outlet ini mewajibkan PIN SPV untuk void");
  if (kat === "" || panjang(kat) > 40) throw new GalatRpc("Pilih alasan pembatalan");
  if (panjang(cat) < 3 || panjang(cat) > 300) throw new GalatRpc("Catatan pembatalan wajib diisi (min. 3 huruf)");
  if (panjang(nm) < 2 || panjang(nm) > 60) throw new GalatRpc("Isi nama yang membatalkan");
  const t = await satu(k, "SELECT * FROM transaksi WHERE id = ? AND outlet_id = ? AND status = 'lunas' FOR UPDATE", [a.p_transaksi, a.p_outlet]);
  if (!t) throw new GalatRpc("Transaksi tidak ditemukan atau sudah dibatalkan");
  if (!(await satu(k, "SELECT 1 FROM sesi_kas WHERE id = ? AND ditutup_at IS NULL", [t.sesi_kas_id]))) throw new GalatRpc("Kas shift transaksi ini sudah ditutup, void tidak bisa dari POS");
  await ubah(k, "transaksi", "id = ?", [t.id], { status: "void", void_oleh: k.uid, void_nama: nm, void_kategori: kat, void_alasan: `${kat}: ${cat}`, void_at: new Date() });
  for (const r of await q(k, "SELECT bahan_id, CAST(SUM(jumlah) AS CHAR) jml FROM mutasi_stok WHERE ref_id = ? AND jenis = 'pemakaian' GROUP BY bahan_id", [t.id]))
    await geserStok(k, t.mode as string, t.outlet_id as string, r.bahan_id as string, negasi(String(r.jml)), "void", t.id as string, `Void POS oleh ${nm}`);
  await catatLog(k, "void_pos", "transaksi", String(t.id), null, { kategori: kat, catatan: cat, nama: nm, total: Number(t.total), nomor: Number(t.nomor) });
  // info (bukan persetujuan) ke SPV outlet, HRD, Owner, Admin Pusat
  const penerima = await q(k, `SELECT DISTINCT pe.pengguna_id FROM penugasan pe JOIN pengguna g ON g.id = pe.pengguna_id AND g.status = 'aktif'
    WHERE (pe.outlet_id = ? AND pe.peran = 'spv') OR (pe.outlet_id IS NULL AND pe.peran IN ('owner', 'admin_pusat', 'hrd'))`, [a.p_outlet]);
  for (const u of penerima)
    await sisip(k, "notifikasi", { pengguna_id: u.pengguna_id, judul: `Void POS #${t.nomor} · ${o!.nama}`, isi: `Rp ${rupiah(Number(t.total))} dibatalkan oleh ${nm} · ${kat}: ${cat}`, tautan: `/void?transaksi=${t.id}` });
  return { ok: `Transaksi #${t.nomor} dibatalkan, stok dikembalikan.` };
}

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const uuidPg = (v: unknown) => { const s = teks(v); if (s == null) return null; if (!UUID.test(s)) throw new GalatRpc(`invalid input syntax for type uuid: "${s}"`); return s.toLowerCase(); };
const bigintPg = (v: unknown) => { const s = teks(v); if (s == null) return null; if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type bigint: "${s}"`); return Number(s); };
const KANAL = ["langsung", "gofood", "grabfood", "shopeefood", "tiktok", "ruma_app", "tumbler"];
const kiri = (v: string | null, n: number) => (v == null ? null : [...v].slice(0, n).join(""));

/** draft_pos_tim(p) — simpan/ubah/batal draft pesanan dari tablet yang sedang terbuka. */
export async function draftPosTim(k: Konteks, a: { p: Json | null }) {
  const p = a.p ?? {};
  const sid = uuidPg(p.sesi_id), o = uuidPg(p.outlet_id);
  const st = await statusPosTim(k, { p_outlet: o as string, p_device: teks(p.device_token), p_token: teks(p.pos_token), p_perbarui: false });
  if (!st.boleh || (st.sesi as Json).id !== sid) throw new GalatRpc("POS terkunci atau sesi shift berakhir");
  if (teks(p.aksi) === "batal") {
    const id = uuidPg(p.id);
    if (!(await satu(k, "SELECT 1 FROM pesanan_draft WHERE id = ? AND outlet_id = ? AND status = 'draft'", [id, o]))) throw new GalatRpc("Draft tidak tersedia");
    // matur_internal.batal_draft
    const d = await satu(k, "SELECT * FROM pesanan_draft WHERE id = ? FOR UPDATE", [id]);
    if (!d || d.status !== "draft") throw new GalatRpc("Draft tidak ditemukan atau sudah selesai");
    if (!(await peranDiOutlet(k, d.outlet_id as string, ["kasir", "spv"]))) throw new GalatRpc("Tidak diizinkan");
    if (trimPg(teks(p.alasan)) === "") throw new GalatRpc("Alasan pembatalan wajib diisi");
    const kini = new Date();
    await ubah(k, "pesanan_draft", "id = ?", [id], { status: "dibatalkan", alasan_batal: trimPg(teks(p.alasan)), dibatalkan_oleh: k.uid, selesai_at: kini, updated_at: kini });
    return id;
  }
  const items = p.items, total = bigintPg(p.total);
  if (!Array.isArray(items) || items.length < 1 || items.length > 100 || (total ?? -1) < 0) throw new GalatRpc("Draft tidak valid");
  const kanal = teks(p.kanal);
  if (kanal != null && !KANAL.includes(kanal)) throw new GalatRpc(`invalid input value for enum kanal_jual: "${kanal}"`);
  const diskonV = bigintPg(p.diskon);
  const diskon = diskonV == null ? 0 : Math.max(diskonV, 0); // greatest(NULL, 0) = 0
  const isi = { label: kiri(teks(p.label), 60), kanal, tipe: teks(p.tipe), pelanggan: kiri(teks(p.pelanggan), 100), meja: kiri(teks(p.meja), 50), diskon, items, total, sesi_kas_id: sid };
  const idTeks = teks(p.id);
  if (idTeks != null && idTeks !== "") {
    const v = await satu(k, "SELECT id FROM pesanan_draft WHERE id = ? AND outlet_id = ? AND status = 'draft' FOR UPDATE", [uuidPg(idTeks), o]);
    if (!v) throw new GalatRpc("Draft sudah dibayar/dibatalkan");
    await ubah(k, "pesanan_draft", "id = ?", [v.id], { ...isi, updated_at: new Date(), diubah_oleh: k.uid });
    return v.id;
  }
  const baru = await sisip(k, "pesanan_draft", { outlet_id: o, ...isi });
  return baru.id;
}

// ---------------- buka POS tim (skema PIN tim lama; outlet dengan akun POS outlet ditolak di awal) ----------------
const jamWib = (tgl: string, jam: string, tambahHari = 0) => new Date(Date.parse(`${tgl}T${jam}+07:00`) + tambahHari * 864e5);

/** buka_pos_tim(p_outlet, p_device, p_kode, p_pin, p_modal, p_anggota, p_token) */
export async function bukaPosTim(k: Konteks, a: { p_outlet: string; p_device: string | null; p_kode: string | null; p_pin: string | null; p_modal: number | null; p_anggota: string[] | null; p_token: string | null }) {
  const o = a.p_outlet;
  if (await satu(k, "SELECT 1 FROM matur_internal__pos_outlet_akses WHERE outlet_id = ?", [o])) throw new GalatRpc("Gunakan akun POS outlet dan pilih PIC sesuai shift");
  if (await satu(k, "SELECT 1 FROM sesi_kas WHERE outlet_id = ? AND kas_harian AND ditutup_at IS NULL", [o])) throw new GalatRpc("Gunakan akun POS outlet dan pilih PIC");
  const dev0 = await perangkatTim(k, o, a.p_device);
  const sid0 = (await satu(k, "SELECT id FROM sesi_kas WHERE outlet_id = ? AND mode = 'asli' AND ditutup_at IS NULL LIMIT 1 FOR UPDATE", [o]))?.id ?? null;
  if (await satu(k, "SELECT 1 FROM matur_internal__pos_pindah WHERE sesi_id = ? AND asal_id = ? AND selesai_at IS NULL AND batal_at IS NULL", [sid0, dev0])) throw new GalatRpc("Sesi sedang dipindahkan admin. Tunggu proses pindah selesai");
  // matur_internal.buka_pos_tim
  const dev = await perangkatTim(k, o, a.p_device);
  if (!dev) throw new GalatRpc("Tablet belum disetujui atau tidak sesuai outlet");
  const kode = a.p_kode == null ? null : trimPg(a.p_kode).toLowerCase();
  const uid = ((await satu(k, "SELECT p.pengguna_id FROM matur_internal__pos_pin p JOIN pengguna u ON u.id = p.pengguna_id AND u.status = 'aktif' WHERE p.kode = ?", [kode]))?.pengguna_id as string | undefined) ?? null;
  if (!(await cekPinTim(k, uid, a.p_pin, dev))) return { error: "Kode/PIN salah atau dibatasi 15 menit setelah 5 percobaan" };
  if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ? AND peran IN ('kasir', 'barista', 'spv')", [uid, o]))) throw new GalatRpc("Petugas tidak terdaftar di outlet ini");
  if ([...(a.p_token ?? "")].length < 40 || a.p_modal == null || a.p_modal < 0) throw new GalatRpc("Modal/token tidak valid");
  const j = await satu(k, `SELECT js.id, js.shift_id, CAST(js.tanggal AS CHAR) tanggal, CAST(sh.jam_mulai AS CHAR) jam_mulai, CAST(sh.jam_selesai AS CHAR) jam_selesai, sh.nama, o.pos_awal_menit, o.pos_offline_menit
    FROM absensi ab JOIN jadwal_shift js ON js.id = ab.jadwal_id JOIN shift_outlet sh ON sh.id = js.shift_id JOIN outlet o ON o.id = js.outlet_id
    WHERE ab.pengguna_id = ? AND ab.outlet_id = ? AND ab.pulang_at IS NULL AND ab.masuk_at > UTC_TIMESTAMP(6) - INTERVAL 20 HOUR AND js.status = 'terbit' ORDER BY ab.masuk_at DESC LIMIT 1`, [uid, o]);
  if (!j) throw new GalatRpc("Petugas wajib memiliki jadwal terbit dan sudah Clock In, belum Clock Out");
  const awal = jamWib(j.tanggal, j.jam_mulai);
  let akhir = jamWib(j.tanggal, j.jam_selesai, j.jam_selesai <= j.jam_mulai ? 1 : 0);
  await kunci(k, `pos-outlet:${o}`);
  const kini = new Date();
  let sid = ((await satu(k, "SELECT id FROM sesi_kas WHERE outlet_id = ? AND mode = 'asli' AND ditutup_at IS NULL LIMIT 1 FOR UPDATE", [o]))?.id as string | undefined) ?? null;
  if (sid) {
    if (await satu(k, "SELECT 1 FROM sesi_kas WHERE id = ? AND perangkat_id IS NULL AND shift_id = ? AND tanggal_shift = ?", [sid, j.shift_id, j.tanggal])) {
      if (!(await satu(k, "SELECT 1 FROM pos_tim_anggota mm JOIN absensi aa ON aa.id = mm.absensi_id WHERE mm.sesi_id = ? AND mm.pengguna_id = ? AND mm.keluar_at IS NULL AND aa.pulang_at IS NULL", [sid, uid])))
        throw new GalatRpc("Hanya anggota tim aktif boleh mengambil sesi hasil reset");
      if (!(await satu(k, "SELECT 1 FROM matur_internal__pos_reset WHERE sesi_id = ? AND selesai_at IS NULL", [sid]))) throw new GalatRpc("Sesi belum direset admin");
      for (const rr of await q(k, "SELECT * FROM matur_internal__pos_reset WHERE sesi_id = ? AND selesai_at IS NULL AND asal_id IS NOT NULL AND asal_id <> ?", [sid, dev]))
        await k.c.query(`INSERT INTO matur_internal__pos_pindah (id, sesi_id, asal_id, tujuan_id, admin_id, alasan, diminta_at, aman_at, selesai_at, risiko_diakui) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
          [sid, rr.asal_id, dev, rr.admin_id, `Pengambilan sesi setelah reset: ${rr.alasan}`, rr.diminta_at, rr.diminta_at, sekarangMysql(kini)]);
      await k.c.query("UPDATE matur_internal__pos_reset SET tujuan_id = ?, selesai_at = ? WHERE sesi_id = ? AND selesai_at IS NULL", [dev, sekarangMysql(kini), sid]);
      await ubah(k, "sesi_kas", "id = ?", [sid], { perangkat_id: dev });
      await k.c.query("INSERT INTO log_aktivitas (id, pengguna_id, aksi, entitas, entitas_id, nilai_baru) VALUES (UUID(), ?, 'ambil_pos_setelah_reset', 'sesi_kas', ?, ?)", [uid, sid, JSON.stringify({ perangkat: dev })]);
    }
    if (!(await satu(k, "SELECT 1 FROM sesi_kas WHERE id = ? AND pos_tim AND perangkat_id = ? AND shift_id = ? AND tanggal_shift = ?", [sid, dev, j.shift_id, j.tanggal])))
      throw new GalatRpc("POS outlet sudah dibuka pada perangkat/shift lain. Tutup atau serah terima sesi lama dahulu");
    const b = (await satu(k, "SELECT batas_at FROM sesi_kas WHERE id = ?", [sid]))!.batas_at;
    akhir = b == null ? (null as unknown as Date) : new Date(`${String(b).replace(" ", "T")}Z`);
  } else {
    if (kini.getTime() < awal.getTime() - Number(j.pos_awal_menit) * 6e4 || kini > akhir) throw new GalatRpc("Di luar jam shift. Minta SPV mengatur pengecualian");
    if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ? AND peran IN ('kasir', 'spv')", [uid, o]))) throw new GalatRpc("Pembuka shift harus anggota dengan akses kasir (menghitung modal laci)");
    const ang = a.p_anggota;
    if (ang == null || !ang.some((x) => x?.toLowerCase() === uid)) throw new GalatRpc("Konfirmasi pembuka dan anggota tim");
    if (ang.length !== new Set(ang.filter((x) => x != null).map((x) => x.toLowerCase())).size) throw new GalatRpc("Anggota berulang");
    for (const x of ang)
      if (!(await satu(k, "SELECT 1 FROM absensi ab JOIN jadwal_shift js ON js.id = ab.jadwal_id WHERE ab.pengguna_id = ? AND ab.outlet_id = ? AND ab.pulang_at IS NULL AND js.shift_id = ? AND js.tanggal = ? AND js.status = 'terbit'", [x, o, j.shift_id, j.tanggal])))
        throw new GalatRpc("Anggota harus sudah absen pada shift yang sama");
    const s = await sisip(k, "sesi_kas", { outlet_id: o, kasir_id: uid, modal_laci: a.p_modal, dibuka_oleh: k.uid, nama_kasir: `${j.nama} · Tim`, pos_tim: true, perangkat_id: dev, shift_id: j.shift_id, tanggal_shift: j.tanggal, batas_at: akhir });
    sid = s.id as string;
    await k.c.query(`INSERT INTO pos_tim_anggota (sesi_id, pengguna_id, absensi_id, nama) SELECT ?, ab.pengguna_id, ab.id, u.nama FROM absensi ab JOIN jadwal_shift js ON js.id = ab.jadwal_id JOIN pengguna u ON u.id = ab.pengguna_id
      WHERE ab.pengguna_id IN (?) AND ab.outlet_id = ? AND ab.pulang_at IS NULL AND js.shift_id = ? AND js.tanggal = ?`, [sid, ang.map((x) => x.toLowerCase()), o, j.shift_id, j.tanggal]);
  }
  if (akhir != null && kini > akhir) throw new GalatRpc("Jam shift berakhir; POS perlu perpanjangan SPV");
  if (!(await satu(k, "SELECT 1 FROM pos_tim_anggota m JOIN absensi ab ON ab.id = m.absensi_id WHERE m.sesi_id = ? AND m.pengguna_id = ? AND m.keluar_at IS NULL AND ab.pulang_at IS NULL", [sid, uid])))
    throw new GalatRpc("Hanya anggota tim yang masih bertugas dapat membuka kembali POS");
  const batasOffline = new Date(kini.getTime() + Number(j.pos_offline_menit) * 6e4);
  const sampai = akhir == null ? batasOffline : akhir < batasOffline ? akhir : batasOffline; // least() mengabaikan NULL
  const izin = randomUUID();
  await k.c.query("INSERT INTO matur_internal__pos_izin (id, sesi_id, perangkat_id, diverifikasi_oleh, token_hash, sampai_at, katalog) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [izin, sid, dev, uid, sha256(a.p_token!), sekarangMysql(sampai), JSON.stringify(await katalogPos(k, o))]);
  return { sesi_id: sid, izin_id: izin, batas_at: akhir == null ? null : waktuPgJson(sekarangMysql(akhir)), server_at: waktuPgJson(sekarangMysql(kini)) };
}
