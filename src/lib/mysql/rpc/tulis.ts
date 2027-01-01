// Lapisan tulis: INSERT/UPDATE/DELETE + trigger baris yang di PostgreSQL berjalan otomatis.
// - catat_log / catat_log_sdm (daftar tabel & operasi: database/mysql/akses/trigger-log.json, diekspor dari produksi)
// - trigger BEFORE yang mengubah baris (mis. versi_profil_outlet) didaftarkan di SEBELUM_UBAH.
// Sinyal realtime (siar_perubahan, sinyal_dashboard, sinyal_antrean) BUKAN di sini: dikirim aplikasi setelah COMMIT (M5).
import { catatUbah } from "../siaran";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { GalatRpc, q, type Konteks } from "./dasar";
import { catatLog, keJsonPg, kunci } from "./umum";
import { hapusRahasia } from "../rahasia";

type Baris = Record<string, unknown>;
type Pemicu = { fn: string; ins: boolean; del: boolean; upd: boolean };
let LOG: Record<string, Pemicu> | null = null;
/** Trigger log khusus di luar catat_log/catat_log_sdm (aksi create/update/purge, nilai lama/baru penuh). */
const LOG_KHUSUS: Record<string, Pemicu> = {
  belanja_proyek: { fn: "proyek_internal.log_belanja", ins: true, del: true, upd: true },
  belanja_proyek_bayar: { fn: "proyek_internal.log_belanja", ins: true, del: true, upd: true },
  belanja_proyek_item: { fn: "proyek_internal.log_belanja", ins: true, del: true, upd: true },
};
const pemicu = (t: string) => {
  LOG ??= { ...JSON.parse(readFileSync(path.join(process.cwd(), "database/mysql/akses/trigger-log.json"), "utf8")), ...LOG_KHUSUS };
  return LOG![t];
};

/** Trigger BEFORE UPDATE yang mengubah kolom baris baru. */

// ---- pemicu biaya_outlet: jaga_belanja (BEFORE UPDATE/DELETE), tempel_sesi_biaya (BEFORE INSERT/UPDATE), zz_jaga_biaya_tutup (BEFORE semua) ----
const beda = (x: unknown, y: unknown) => String(x ?? "\u0000") !== String(y ?? "\u0000");
async function jagaBelanja(k: Konteks, lama: Baris, baru: Baris | null) {
  if ((await q(k, "SELECT 1 FROM belanja_bahan_outlet WHERE biaya_id = ? LIMIT 1", [lama.id])).length
    && (!baru || ["jumlah", "kategori_id", "outlet_id", "tanggal", "deleted_at", "mode"].some((c) => beda(baru[c], lama[c]))))
    throw new GalatRpc("Pembelian terkait penerimaan: nominal, kategori, tanggal dan penghapusannya dilindungi. Gunakan koreksi terpisah agar riwayat stok tetap cocok.");
}
async function tempelSesiBiaya(k: Konteks, lama: Baris | null, b: Baris) {
  if (k.biayaFinal) return;
  if (b.sumber === "pusat") { b.sesi_kas_id = null; return; }
  if (lama && (beda(b.tanggal, lama.tanggal) || beda(b.sumber, lama.sumber)) && !beda(b.sesi_kas_id, lama.sesi_kas_id)) b.sesi_kas_id = null;
  const { cocokSesi } = await import("./rekonsiliasi");
  if (b.mode === undefined) b.mode = "asli"; // default kolom (NEW di pemicu PG sudah berisi default)
  const tgl = b.tanggal == null ? null : String(b.tanggal instanceof Date ? (b.tanggal as Date).toISOString() : b.tanggal).slice(0, 10);
  if (b.sesi_kas_id != null) {
    const s = (await q(k, "SELECT id FROM sesi_kas s WHERE s.id = ? AND s.outlet_id = ? AND s.mode = ?", [b.sesi_kas_id, b.outlet_id, b.mode]))[0];
    if (!s || !(await cocokSesi(k, String(s.id), tgl))) throw new GalatRpc("Pilih shift yang sesuai tanggal pengeluaran");
  }
  if (b.sesi_kas_id == null) {
    const pilihan: string[] = [];
    for (const s of await q(k, "SELECT id FROM sesi_kas s WHERE s.outlet_id = ? AND s.mode = ? AND s.ditutup_at IS NULL", [b.outlet_id, b.mode])) if (await cocokSesi(k, String(s.id), tgl)) pilihan.push(String(s.id));
    if (pilihan.length === 1) b.sesi_kas_id = pilihan[0];
  }
  if (b.sesi_kas_id == null && (!lama || beda(b.tanggal, lama.tanggal) || beda(b.sumber, lama.sumber) || beda(b.sesi_kas_id, lama.sesi_kas_id)))
    throw new GalatRpc("Pilih shift untuk pengeluaran laci; gunakan Akunting untuk tanggal lama");
}
async function jagaBiayaTutup(k: Konteks, op: "INSERT" | "UPDATE" | "DELETE", lama: Baris | null, baru: Baris | null) {
  if (k.biayaFinal) return;
  if (op === "UPDATE" && lama!.sesi_kas_id != null) {
    const s = (await q(k, "SELECT pos_tim, ditutup_at FROM sesi_kas WHERE id = ? FOR UPDATE", [lama!.sesi_kas_id]))[0];
    if (s && Number(s.pos_tim) === 1 && s.ditutup_at != null) throw new GalatRpc("Pengeluaran sesi kas final tidak dapat diubah");
  }
  const sid = op === "DELETE" ? lama!.sesi_kas_id : baru!.sesi_kas_id;
  if (sid == null) return;
  const s = (await q(k, "SELECT outlet_id, mode, pos_tim, ditutup_at FROM sesi_kas WHERE id = ? FOR UPDATE", [sid]))[0];
  if (op !== "DELETE" && (beda(s?.outlet_id, baru!.outlet_id) || beda(s?.mode, baru!.mode))) throw new GalatRpc("Sesi pengeluaran tidak sesuai outlet");
  if (s && Number(s.pos_tim) === 1 && s.ditutup_at != null) throw new GalatRpc("Pengeluaran sesi kas final tidak dapat diubah; minta pemeriksaan Akunting");
}

const SEBELUM_UBAH: Record<string, (k: Konteks, lama: Baris, baru: Baris, set: Baris) => void | Promise<void>> = {
  // trigger BEFORE UPDATE menu (urutan nama trigger PG): isi_nama_produsen, menu_outlet_ids_ikut_induk, usaha_menu_guard
  menu: async (k, lama, baru, set) => {
    if ("produsen_id" in set) await namaProdusen(k, baru, lama);
    if (("induk_id" in set || "outlet_ids" in set) && baru.induk_id != null) baru.outlet_ids = (await q(k, "SELECT outlet_ids FROM menu WHERE id = ?", [baru.induk_id]))[0]?.outlet_ids ?? null;
    if (String(baru.outlet_id) !== String(lama.outlet_id)) throw new GalatRpc("Pindah outlet tidak diperbolehkan; salin menu melalui pengaturan usaha");
    await jagaIndukMenu(k, baru);
  },
  // public.isi_nama_manual (BEFORE INSERT OR UPDATE)
  penjualan_manual: (_k, _lama, baru) => { baru.updated_at = kiniMysql(); },
  outlet: (_k, lama, baru) => { // gudang_internal.versi_profil_outlet
    if (lama.nama !== baru.nama || lama.alamat !== baru.alamat || lama.telepon !== baru.telepon) baru.profil_versi = Number(lama.profil_versi) + 1;
  },
  // matur_internal.bersihkan_sandi_pos: sandi outlet tersimpan dibuang bila password diganti/akses dihapus
  matur_internal__pos_outlet_akses: async (k, lama, baru) => {
    if (baru.password_hash !== lama.password_hash || baru.deleted_at != null) { await hapusRahasia(k.c, lama.password_secret_id as string | null); baru.password_secret_id = null; }
  },
  // jadwal_internal.jaga_riwayat: jadwal yang sudah dipakai absensi tidak boleh dipindah; versi selalu naik
  biaya_outlet: async (k, lama, baru) => { await jagaBelanja(k, lama, baru); await tempelSesiBiaya(k, lama, baru); await jagaBiayaTutup(k, "UPDATE", lama, baru); },
  jadwal_shift: async (k, lama, baru) => {
    await kunci(k, `sdm:${lama.outlet_id}`);
    if (["shift_id", "pengguna_id", "tanggal", "outlet_id"].some((c) => String(baru[c]) !== String(lama[c]))
      && (await q(k, "SELECT 1 FROM absensi WHERE jadwal_id = ? OR (outlet_id = ? AND pengguna_id = ? AND tanggal = ?) LIMIT 1", [lama.id, lama.outlet_id, lama.pengguna_id, lama.tanggal])).length)
      throw new GalatRpc("Jadwal sudah memiliki absensi. Riwayat tidak diubah; gunakan koreksi absensi melalui HRD.");
    baru.versi = Number(lama.versi) + 1;
  },
  // jadwal_internal.jaga_jam: jam template yang sudah dipakai absensi tidak boleh diubah
  shift_outlet: async (k, lama, baru) => {
    await kunci(k, `sdm:${lama.outlet_id}`);
    if ((String(baru.jam_mulai) !== String(lama.jam_mulai) || String(baru.jam_selesai) !== String(lama.jam_selesai))
      && (await q(k, "SELECT 1 FROM jadwal_shift j JOIN absensi a ON a.jadwal_id = j.id WHERE j.shift_id = ? LIMIT 1", [lama.id])).length)
      throw new GalatRpc("Jam ini sudah digunakan pada absensi. Tambahkan template shift baru atau gunakan jam khusus tanggal untuk jadwal yang belum absen.");
  },
  // public.isi_nama_draft: nama penutup saat draft selesai/dibatalkan
  pesanan_draft: async (k, lama, baru) => {
    if (baru.status !== "draft" && lama.status === "draft") baru.nama_penutup = k.uid ? ((await q(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))[0]?.nama ?? null) : null;
  },
  // pos_kas_internal.lupakan_pin_lama: PIN alur shift tersimpan dibuang bila PIN diganti
  pos_kas_internal__aturan_shift: async (k, lama, baru) => {
    if (baru.pin_hash !== lama.pin_hash && lama.pin_secret_id != null) { await hapusRahasia(k.c, lama.pin_secret_id as string); baru.pin_secret_id = null; }
  },
};

/** Trigger AFTER UPDATE selain log (dijalankan per baris yang berubah). */
const SESUDAH_UBAH: Record<string, (k: Konteks, lama: Baris, baru: Baris, set: Baris) => Promise<void>> = {
  // AFTER UPDATE menu: menu_outlet_ids_ke_anak, sinkron_kemasan (kemasan anak ikut induk)
  menu: async (k, lama, baru, set) => {
    if ("outlet_ids" in set && baru.induk_id == null && JSON.stringify(jsonV(lama.outlet_ids)) !== JSON.stringify(jsonV(baru.outlet_ids)))
      {
      // jsonb IS DISTINCT FROM (MariaDB: JSON_EQUALS = kesamaan nilai JSON, bukan teks)
      const j = baru.outlet_ids == null ? null : JSON.stringify(jsonV(baru.outlet_ids));
      const beda = j == null ? "outlet_ids IS NOT NULL" : "(outlet_ids IS NULL OR NOT JSON_EQUALS(outlet_ids, ?))";
      await ubah(k, "menu", `induk_id = ? AND ${beda}`, j == null ? [baru.id] : [baru.id, j], { outlet_ids: jsonV(baru.outlet_ids) });
    }
    if (baru.induk_id != null) return;
    if (["nama", "kategori_id", "foto_url", "urutan"].some((c) => String(lama[c]) !== String(baru[c])))
      await ubah(k, "menu", "induk_id = ? AND deleted_at IS NULL", [baru.id], (a) => ({ nama: `${baru.nama} (${a.kemasan})`, kategori_id: baru.kategori_id, foto_url: baru.foto_url, urutan: baru.urutan }));
    if (baru.deleted_at != null && lama.deleted_at == null) await ubah(k, "menu", "induk_id = ? AND deleted_at IS NULL", [baru.id], { deleted_at: baru.deleted_at });
    else if (baru.deleted_at == null && lama.deleted_at != null) await ubah(k, "menu", "induk_id = ? AND deleted_at = ?", [baru.id, lama.deleted_at], { deleted_at: null });
  },
  transaksi: async (k, lama, baru) => {
    // rekonsiliasi_internal.batalkan_verifikasi: verifikasi harian batal bila baris transaksi berubah
    if (JSON.stringify(lama) !== JSON.stringify(baru)) await k.c.query("UPDATE rekonsiliasi_internal__verifikasi_transaksi SET batal_at = UTC_TIMESTAMP(6) WHERE transaksi_id = ? AND batal_at IS NULL", [lama.id]);
    // promo_internal.status_transaksi: void/hapus melepas kuota promo; pulih ke lunas memeriksa kuota lagi
    if (lama.status !== baru.status) {
      const r = (await q(k, "SELECT * FROM promo_internal__pesanan WHERE transaksi_id = ?", [baru.id]))[0];
      if (!r) return;
      const x = (await q(k, "SELECT * FROM promo_internal__promo WHERE id = ? FOR UPDATE", [r.promo_id]))[0];
      if (baru.status === "void" || baru.status === "dihapus") await ubah(k, "promo_internal__pesanan", "id = ? AND status = 'pakai'", [r.id], { status: "lepas" });
      else if (baru.status === "lunas" && (lama.status === "void" || lama.status === "dihapus")) {
        const { cekKuota, muatPromo } = await import("./promo-baca");
        await cekKuota(k, muatPromo(x), r.outlet_id as string, String(r.tanggal), (typeof r.rincian === "string" ? JSON.parse(r.rincian) : r.rincian) as Baris, r.id as string);
        await ubah(k, "promo_internal__pesanan", "id = ?", [r.id], { status: "pakai" });
      }
    }
  },
  promo_internal__pesanan: async (k, lama, baru) => { if (lama.status !== baru.status) await catatanReservasi(k, lama, baru); },
  pengajuan_izin: (k, lama, baru) => notifIzin(k, lama, baru),
  tukar_shift: (k, lama, baru) => notifTukar(k, lama, baru),
  belanja_proyek_item: (k, lama, baru) => statusRabItem(k, lama, baru),
  belanja_proyek: (k, lama, baru) => statusRabNota(k, lama, baru),
  // proyek_internal.status_rab_manual: ubah status langsung (pg_trigger_depth()=1) melepas tanda otomatis
  item_rab: async (k, lama, baru) => {
    if (!k.dalamPemicu && String(lama.status) !== String(baru.status)) await k.c.query("DELETE FROM proyek_internal__status_rab_otomatis WHERE item_rab_id = ?", [baru.id]);
  },
  // matur_internal.keluar_tim
  absensi: async (k, lama, baru) => {
    if (baru.pulang_at != null && String(lama.pulang_at) !== String(baru.pulang_at))
      await k.c.query("UPDATE pos_tim_anggota SET keluar_at = ? WHERE absensi_id = ? AND keluar_at IS NULL", [baru.pulang_at, baru.id]);
  },
};

const jsonV = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v ?? null);
const kiniMysql = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
/** public.isi_nama_produsen */
async function namaProdusen(k: Konteks, baru: Baris, lama: Baris | null) {
  if (baru.produsen_id != null) baru.produsen = (await q(k, "SELECT nama FROM produsen_titipan WHERE id = ?", [baru.produsen_id]))[0]?.nama ?? null;
  else if (lama && lama.produsen_id != null) baru.produsen = null;
}
/** usaha_internal.jaga_menu: kemasan satu katalog dengan induk */
async function jagaIndukMenu(k: Konteks, b: Baris) {
  if (b.induk_id != null && !(await q(k, "SELECT 1 FROM menu WHERE id = ? AND outlet_id <=> ?", [b.induk_id, b.outlet_id])).length)
    throw new GalatRpc("Kemasan harus satu katalog dengan menu induk");
}

/** promo_internal.catatan_reservasi (AFTER INSERT OR UPDATE OF status). */
async function catatanReservasi(k: Konteks, lama: Baris | null, baru: Baris) {
  const nama = (await q(k, "SELECT nama FROM promo_internal__promo WHERE id = ?", [baru.promo_id]))[0]?.nama ?? null;
  await catatLog(k, "reservasi_promo", "promo_reservasi", String(baru.id), lama ? { status: lama.status } : {}, {
    nama, status: baru.status, promo_id: baru.promo_id, outlet_id: baru.outlet_id, transaksi_id: baru.transaksi_id ?? null,
    subtotal: Number(baru.subtotal), diskon: Number(baru.diskon),
    alasan: baru.status === "lepas" ? (k.alasanLepas || "Pelepasan sistem / klien lama") : null,
  });
}
const SESUDAH_SISIP: Record<string, (k: Konteks, baru: Baris) => Promise<void>> = {
  promo_internal__pesanan: (k, baru) => catatanReservasi(k, null, baru),
  pengajuan_izin: (k, baru) => notifIzin(k, null, baru),
  tukar_shift: (k, baru) => notifTukar(k, null, baru),
  belanja_proyek_item: (k, baru) => statusRabItem(k, null, baru),
  belanja_proyek: (k, baru) => statusRabNota(k, null, baru),
};

/** public.notif_tukar (AFTER INSERT OR UPDATE tukar_shift) */
async function notifTukar(k: Konteks, lama: Baris | null, b: Baris) {
  const nama = async (id: unknown) => (await q(k, "SELECT nama FROM pengguna WHERE id = ?", [id]))[0]?.nama as string | null ?? null;
  const a = await nama(b.pengaju_id), r = await nama(b.rekan_id);
  const kirim = async (u: unknown, judul: string, isi: string | null, tautan: string) => { if (u != null) await sisip(k, "notifikasi", { pengguna_id: u, judul, isi, tautan }); };
  if (!lama) { await kirim(b.rekan_id, "Permintaan tukar shift", a == null ? null : `${a} ingin bertukar shift dengan Anda.`, "/karyawan/izin"); return; }
  if (lama.status === b.status) return;
  if (b.status === "menunggu_atasan") await kirim(b.pengaju_id, "Rekan menerima tukar shift", r == null ? null : `${r} menerima. Menunggu persetujuan HRD/SPV.`, "/karyawan/izin");
  else if (b.status === "disetujui") {
    await kirim(b.pengaju_id, "Tukar shift disetujui", r == null ? null : `Jadwal Anda dan ${r} sudah ditukar.`, "/karyawan/jadwal");
    await kirim(b.rekan_id, "Tukar shift disetujui", a == null ? null : `Jadwal Anda dan ${a} sudah ditukar.`, "/karyawan/jadwal");
  } else if (b.status === "ditolak") await kirim(b.pengaju_id, "Tukar shift ditolak", (b.alasan_tolak as string | null) ?? "Permintaan tukar shift ditolak.", "/karyawan/izin");
}

/** public.notif_izin (AFTER INSERT OR UPDATE pengajuan_izin) → kirim_notifikasi */
async function notifIzin(k: Konteks, lama: Baris | null, b: Baris) {
  if (!["disetujui", "ditolak"].includes(String(b.status)) || (lama && lama.status === b.status) || b.pengguna_id === b.diputus_oleh || b.pengguna_id == null) return;
  const jenis = b.jenis === "izin" ? "Izin" : b.jenis === "sakit" ? "Sakit" : "Libur";
  const t = String(b.tanggal).slice(0, 10);
  await sisip(k, "notifikasi", { pengguna_id: b.pengguna_id, judul: `${jenis}${b.status === "disetujui" ? " disetujui" : " ditolak"}`,
    isi: `${jenis} tanggal ${t.slice(8, 10)}-${t.slice(5, 7)}-${t.slice(0, 4)}${b.status === "ditolak" && b.alasan_tolak != null ? `. Alasan: ${b.alasan_tolak}` : ""}`, tautan: "/karyawan/izin" });
}


/** proyek_internal.sinkron_status_rab(item) */
async function sinkronStatusRab(k: Konteks, item: unknown) {
  const pr = (await q(k, "SELECT proyek_id FROM item_rab WHERE id = ?", [item]))[0]?.proyek_id;
  if (pr == null) return;
  await kunci(k, `rab:${pr}`);
  const r = (await q(k, "SELECT status, deleted_at FROM item_rab WHERE id = ? FOR UPDATE", [item]))[0];
  if (!r) return;
  if (r.deleted_at != null || !["rencana", "dibeli"].includes(String(r.status))) { await k.c.query("DELETE FROM proyek_internal__status_rab_otomatis WHERE item_rab_id = ?", [item]); return; }
  const ada = (await q(k, `SELECT 1 FROM belanja_proyek_item i JOIN belanja_proyek b ON b.id = i.belanja_id WHERE i.item_rab_id = ? AND i.qty > 0 AND b.batal_at IS NULL AND b.proyek_id = ? LIMIT 1`, [item, pr])).length > 0;
  if (ada && r.status === "rencana") {
    await ubah({ ...k, dalamPemicu: true }, "item_rab", "id = ?", [item], { status: "dibeli" });
    await k.c.query("INSERT IGNORE INTO proyek_internal__status_rab_otomatis (item_rab_id) VALUES (?)", [item]);
  } else if (!ada && r.status === "dibeli" && (await q(k, "SELECT 1 FROM proyek_internal__status_rab_otomatis WHERE item_rab_id = ?", [item])).length) {
    await ubah({ ...k, dalamPemicu: true }, "item_rab", "id = ?", [item], { status: "rencana" });
    await k.c.query("DELETE FROM proyek_internal__status_rab_otomatis WHERE item_rab_id = ?", [item]);
  }
}
/** proyek_internal.status_rab_dari_realisasi (AFTER INSERT/UPDATE/DELETE belanja_proyek_item & belanja_proyek) */
// Pemicu CONSTRAINT ... DEFERRABLE INITIALLY DEFERRED → antre di k.tunda, dijalankan saat akhir RPC.
const tundaRab = (k: Konteks, item: string) => { (k.tunda ??= new Map()).set(`rab:${item}`, (kk: Konteks) => sinkronStatusRab(kk, item)); };
async function statusRabItem(k: Konteks, lama: Baris | null, baru: Baris | null) {
  for (const i of [...new Set([lama?.item_rab_id, baru?.item_rab_id].filter((x) => x != null).map(String))].sort()) tundaRab(k, i);
}
async function statusRabNota(k: Konteks, lama: Baris | null, baru: Baris | null) {
  if (lama && baru && String(lama.batal_at) === String(baru.batal_at) && lama.proyek_id === baru.proyek_id) return;
  const ids = [lama?.id, baru?.id].filter((x) => x != null).map(String);
  (k.tunda ??= new Map()).set(`nota:${ids.join(",")}`, async (kk: Konteks) => {
    for (const r of await q(kk, "SELECT DISTINCT item_rab_id FROM belanja_proyek_item WHERE belanja_id IN (?) AND item_rab_id IS NOT NULL ORDER BY item_rab_id", [ids])) await sinkronStatusRab(kk, r.item_rab_id);
  });
}
/** Jalankan semua pemicu tertunda (setara SET CONSTRAINTS ALL IMMEDIATE / COMMIT di PG). */
export async function jalankanTunda(k: Konteks) {
  while (k.tunda?.size) {
    const antre = [...k.tunda.values()];
    k.tunda.clear();
    for (const f of antre) await f(k);
  }
}
const SESUDAH_HAPUS: Record<string, (k: Konteks, lama: Baris) => Promise<void>> = {
  belanja_proyek_item: (k, lama) => statusRabItem(k, lama, null),
  belanja_proyek: (k, lama) => statusRabNota(k, lama, null),
};

/** Trigger BEFORE DELETE. */
const SEBELUM_HAPUS: Record<string, (k: Konteks, lama: Baris) => Promise<void>> = {
  biaya_outlet: async (k, lama) => { await jagaBelanja(k, lama, null); await jagaBiayaTutup(k, "DELETE", lama, null); },
  // jadwal_internal.jaga_riwayat (DELETE)
  jadwal_shift: async (k, lama) => {
    await kunci(k, `sdm:${lama.outlet_id}`);
    if ((await q(k, "SELECT 1 FROM absensi WHERE jadwal_id = ? OR (outlet_id = ? AND pengguna_id = ? AND tanggal = ?) LIMIT 1", [lama.id, lama.outlet_id, lama.pengguna_id, lama.tanggal])).length)
      throw new GalatRpc("Jadwal sudah memiliki absensi. Riwayat tidak diubah; gunakan koreksi absensi melalui HRD.");
  },
};

async function log(k: Konteks, tabel: string, op: "ins" | "del" | "upd", lama: Baris | null, baru: Baris | null) {
  const p = pemicu(tabel);
  if (!p || !p[op]) return;
  const l = lama ? keJsonPg(tabel, lama) : null, b = baru ? keJsonPg(tabel, baru) : null;
  let aksi = op === "ins" ? "create" : op === "del" ? "purge" : "update";
  if (op === "upd" && p.fn === "catat_log") {
    if (l?.deleted_at == null && b?.deleted_at != null && "deleted_at" in (b ?? {})) aksi = "delete";
    else if (l?.deleted_at != null && b?.deleted_at == null && "deleted_at" in (b ?? {})) aksi = "restore";
  }
  const id = (b?.id ?? l?.id) == null ? null : String(b?.id ?? l?.id);
  await catatLog(k, aksi, tabel.replace(/^.*__/, ""), id, l, b);
}

const kolom = (o: Baris) => Object.keys(o).filter((c) => o[c] !== undefined);
const nilai = (v: unknown) => (v !== null && typeof v === "object" && !(v instanceof Date) ? JSON.stringify(v) : v);

/** INSERT satu baris (id UUID dibuat bila tabel punya kolom id dan belum diisi). Kembalikan baris tersimpan. */
/** Trigger BEFORE INSERT + default kolom `auth.uid()` (MySQL tidak punya fungsi pengguna sesi sebagai DEFAULT). */
const SEBELUM_SISIP: Record<string, (k: Konteks, baru: Baris) => void | Promise<void>> = {
  // trigger BEFORE INSERT menu: isi_nama_produsen, menu_outlet_ids_ikut_induk, metadata_kemasan, usaha_menu_guard
  menu: async (k, b) => {
    await namaProdusen(k, b, null);
    const induk = b.induk_id != null ? (await q(k, "SELECT * FROM menu WHERE id = ?", [b.induk_id]))[0] : undefined;
    if (b.induk_id != null) b.outlet_ids = induk?.outlet_ids ?? null;
    if (b.induk_id != null) {
      const km = String(b.kemasan ?? "").trim().toLowerCase();
      b.penyajian ??= km === "ice" ? "ice" : km === "hot" ? "hot" : induk?.penyajian ?? null;
      b.jenis_kemasan ??= km === "ice" || km === "hot" ? "Cup" : b.kemasan ?? induk?.jenis_kemasan ?? null;
      if (b.outlet_id == null) b.outlet_id = induk?.outlet_id ?? null;
    }
    await jagaIndukMenu(k, b);
  },
  // matur_internal.cek_titipan + public.isi_nama_titipan
  titipan_masuk: async (k, b) => {
    const { cekTitipanMasuk } = await import("./titipan-tulis");
    await cekTitipanMasuk(k, b);
    b.nama_pembuat = k.uid ? ((await q(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))[0]?.nama ?? null) : null;
  },
  // gudang_internal.pembuat + public.nomor_kiriman
  kiriman: async (k, b) => {
    b.pembuat_nama = k.uid ? ((await q(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))[0]?.nama ?? null) : null;
    if (b.nomor == null) {
      const t = String(b.tanggal ?? new Date().toISOString().slice(0, 10));
      const pfx = `KRM-${t.slice(2, 4)}${t.slice(5, 7)}-`;
      await k.c.query("SELECT slot FROM kunci_aplikasi WHERE slot = CRC32('nomor_kiriman') % 4096 FOR UPDATE");
      const [r] = await q(k, "SELECT COALESCE(MAX(CAST(SUBSTRING(nomor, CHAR_LENGTH(?) + 1) AS SIGNED)), 0) + 1 n FROM kiriman WHERE nomor LIKE CONCAT(?, '%')", [pfx, pfx]);
      b.nomor = pfx + String(r.n).padStart(3, "0");
    }
  },
  // jadwal_internal.isi_posisi: posisi terakhir staf di outlet
  biaya_outlet: async (k, b) => { await tempelSesiBiaya(k, null, b); await jagaBiayaTutup(k, "INSERT", null, b); },
  // jadwal_internal.jaga_absen
  absensi: async (k, b) => {
    await kunci(k, `sdm:${b.outlet_id}`);
    if (b.jadwal_id != null && !(await q(k, "SELECT 1 FROM jadwal_shift WHERE id = ? AND outlet_id = ? AND pengguna_id = ? AND tanggal = ? AND status = 'terbit'", [b.jadwal_id, b.outlet_id, b.pengguna_id, b.tanggal])).length)
      throw new GalatRpc("Jadwal berubah saat absensi diproses. Muat ulang dan coba lagi.");
  },
  jadwal_shift: async (k, b) => {
    if (b.posisi == null) b.posisi = (await q(k, "SELECT posisi FROM jadwal_shift j WHERE j.outlet_id = ? AND j.pengguna_id = ? AND j.posisi IS NOT NULL ORDER BY j.tanggal DESC, j.created_at DESC LIMIT 1", [b.outlet_id, b.pengguna_id]))[0]?.posisi ?? null;
  },
  // public.isi_nama_manual
  penjualan_manual: async (k, b) => {
    b.nama_pembuat = k.uid ? ((await q(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))[0]?.nama ?? null) : null;
    b.updated_at = kiniMysql();
  },
  // public.isi_nama_draft + default dibuat_oleh = auth.uid()
  pesanan_draft: async (k, baru) => {
    if (baru.dibuat_oleh === undefined) baru.dibuat_oleh = k.uid;
    baru.nama_pembuat = k.uid ? ((await q(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))[0]?.nama ?? null) : null;
  },
};

/** Kolom DEFAULT auth.uid() di PostgreSQL (katalog produksi). */
const DEFAULT_UID: Record<string, string> = {
  biaya_outlet: "dibuat_oleh", desain_proyek: "diunggah_oleh", dokumen_proyek: "diunggah_oleh", draft_opname_outlet: "pengguna_id", foto_progres: "diunggah_oleh",
  kiriman: "dibuat_oleh", komentar_proyek: "pengguna_id", mutasi_stok: "dibuat_oleh", opname: "dibuat_oleh", otorisasi: "oleh", pembelian: "dibuat_oleh",
  penggajian: "dibuat_oleh", penjualan_manual: "dibuat_oleh", pesanan_draft: "dibuat_oleh", produk_keluar: "dibuat_oleh", push_langganan: "pengguna_id",
  titipan_masuk: "dibuat_oleh", transaksi: "dibuat_oleh", transfer_stok: "oleh", usulan_tanggal: "diusulkan_oleh",
};

const KOLOM_ID = new Map<string, boolean>();
const PK_TABEL = new Map<string, string[]>();
/** Kunci default "id"; tabel tanpa kolom id memakai PRIMARY KEY-nya (komposit) agar pembaruan per baris tepat. */
async function kunciTabel(k: Konteks, tabel: string, diminta: string | string[]) {
  if (diminta !== "id" || (await punyaKolomId(k, tabel))) return Array.isArray(diminta) ? diminta : [diminta];
  if (!PK_TABEL.has(tabel)) PK_TABEL.set(tabel, (await q(k, "SELECT column_name c FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = 'PRIMARY' ORDER BY seq_in_index", [tabel])).map((r) => String(r.c)));
  return PK_TABEL.get(tabel)!;
}
/** Tabel dengan PK komposit/tanpa kolom `id` (mis. setelan_stok_outlet) tidak boleh diberi id acak. */
async function punyaKolomId(k: Konteks, tabel: string) {
  if (!KOLOM_ID.has(tabel)) KOLOM_ID.set(tabel, (await q(k, "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = 'id'", [tabel])).length > 0);
  return KOLOM_ID.get(tabel)!;
}

export async function sisip(k: Konteks, tabel: string, baris: Baris, opsi: { tanpaId?: boolean } = {}): Promise<Baris> {
  const b = { ...baris };
  const kolUid = DEFAULT_UID[tabel];
  if (kolUid && b[kolUid] === undefined) b[kolUid] = k.uid;
  if (!opsi.tanpaId && b.id === undefined && (await punyaKolomId(k, tabel))) b.id = randomUUID();
  await SEBELUM_SISIP[tabel]?.(k, b);
  const c = kolom(b);
  await k.c.query(`INSERT INTO \`${tabel}\` (${c.map((x) => `\`${x}\``).join(", ")}) VALUES (${c.map(() => "?").join(", ")})`, c.map((x) => nilai(b[x])));
  const pk = b.id !== undefined ? ["id"] : c;
  const [simpan] = await q(k, `SELECT * FROM \`${tabel}\` WHERE ${pk.map((x) => `\`${x}\` <=> ?`).join(" AND ")} LIMIT 1`, pk.map((x) => nilai(b[x])));
  await log(k, tabel, "ins", null, simpan);
  await catatUbah(k, tabel, null, simpan);
  await SESUDAH_SISIP[tabel]?.(k, simpan);
  return simpan;
}

/**
 * UPDATE baris yang cocok `where` (SQL dengan placeholder `?`). `set` boleh objek nilai atau fungsi (lama → perubahan).
 * Kembalikan baris sesudah ubah (urutan kunci). Trigger log dijalankan per baris seperti PostgreSQL.
 */
export async function ubah(k: Konteks, tabel: string, where: string, params: unknown[], set: Baris | ((lama: Baris) => Baris), kunciPk: string | string[] = "id"): Promise<Baris[]> {
  const pk = await kunciTabel(k, tabel, kunciPk);
  const wPk = pk.map((x) => `\`${x}\` = ?`).join(" AND "), nPk = (r: Baris) => pk.map((x) => r[x]);
  const lamaRows = await q(k, `SELECT * FROM \`${tabel}\` WHERE ${where} ORDER BY ${pk.map((x) => `\`${x}\``).join(", ")} FOR UPDATE`, params);
  const hasil: Baris[] = [];
  for (const lama of lamaRows) {
    const perubahan = typeof set === "function" ? set(lama) : set;
    const baru = { ...lama, ...perubahan };
    await SEBELUM_UBAH[tabel]?.(k, lama, baru, perubahan);
    const c = Object.keys(baru).filter((x) => baru[x] !== lama[x] || x in perubahan);
    if (c.length) await k.c.query(`UPDATE \`${tabel}\` SET ${c.map((x) => `\`${x}\` = ?`).join(", ")} WHERE ${wPk}`, [...c.map((x) => nilai(baru[x])), ...nPk(lama)]);
    const [simpan] = await q(k, `SELECT * FROM \`${tabel}\` WHERE ${wPk}`, pk.map((x) => (x in perubahan ? nilai(baru[x]) : lama[x])));
    await log(k, tabel, "upd", lama, simpan);
    await catatUbah(k, tabel, lama, simpan);
    await SESUDAH_UBAH[tabel]?.(k, lama, simpan, perubahan);
    hasil.push(simpan);
  }
  return hasil;
}

/** DELETE baris yang cocok `where`; kembalikan baris yang terhapus. */
export async function hapus(k: Konteks, tabel: string, where: string, params: unknown[], kunciPk: string | string[] = "id"): Promise<Baris[]> {
  const pk = await kunciTabel(k, tabel, kunciPk);
  const rows = await q(k, `SELECT * FROM \`${tabel}\` WHERE ${where} ORDER BY ${pk.map((x) => `\`${x}\``).join(", ")} FOR UPDATE`, params);
  for (const r of rows) {
    await SEBELUM_HAPUS[tabel]?.(k, r);
    await k.c.query(`DELETE FROM \`${tabel}\` WHERE ${pk.map((x) => `\`${x}\` = ?`).join(" AND ")}`, pk.map((x) => r[x]));
    await log(k, tabel, "del", r, null);
    await catatUbah(k, tabel, r, null);
    await SESUDAH_HAPUS[tabel]?.(k, r);
  }
  return rows;
}
