// Lapisan tulis: INSERT/UPDATE/DELETE + trigger baris yang di PostgreSQL berjalan otomatis.
// - catat_log / catat_log_sdm (daftar tabel & operasi: database/mysql/akses/trigger-log.json, diekspor dari produksi)
// - trigger BEFORE yang mengubah baris (mis. versi_profil_outlet) didaftarkan di SEBELUM_UBAH.
// Sinyal realtime (siar_perubahan, sinyal_dashboard, sinyal_antrean) BUKAN di sini: dikirim aplikasi setelah COMMIT (M5).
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
};
const pemicu = (t: string) => {
  LOG ??= { ...JSON.parse(readFileSync(path.join(process.cwd(), "database/mysql/akses/trigger-log.json"), "utf8")), ...LOG_KHUSUS };
  return LOG![t];
};

/** Trigger BEFORE UPDATE yang mengubah kolom baris baru. */
const SEBELUM_UBAH: Record<string, (k: Konteks, lama: Baris, baru: Baris) => void | Promise<void>> = {
  outlet: (_k, lama, baru) => { // gudang_internal.versi_profil_outlet
    if (lama.nama !== baru.nama || lama.alamat !== baru.alamat || lama.telepon !== baru.telepon) baru.profil_versi = Number(lama.profil_versi) + 1;
  },
  // matur_internal.bersihkan_sandi_pos: sandi outlet tersimpan dibuang bila password diganti/akses dihapus
  matur_internal__pos_outlet_akses: async (k, lama, baru) => {
    if (baru.password_hash !== lama.password_hash || baru.deleted_at != null) { await hapusRahasia(k.c, lama.password_secret_id as string | null); baru.password_secret_id = null; }
  },
  // jadwal_internal.jaga_riwayat: jadwal yang sudah dipakai absensi tidak boleh dipindah; versi selalu naik
  jadwal_shift: async (k, lama, baru) => {
    await kunci(k, `sdm:${lama.outlet_id}`);
    if (["shift_id", "pengguna_id", "tanggal", "outlet_id"].some((c) => String(baru[c]) !== String(lama[c]))
      && (await q(k, "SELECT 1 FROM absensi WHERE jadwal_id = ? OR (outlet_id = ? AND pengguna_id = ? AND tanggal = ?) LIMIT 1", [lama.id, lama.outlet_id, lama.pengguna_id, lama.tanggal])).length)
      throw new GalatRpc("Jadwal sudah memiliki absensi. Riwayat tidak diubah; gunakan koreksi absensi melalui HRD.");
    baru.versi = Number(lama.versi) + 1;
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
const SESUDAH_UBAH: Record<string, (k: Konteks, lama: Baris, baru: Baris) => Promise<void>> = {
  transaksi: async (k, lama, baru) => {
    // rekonsiliasi_internal.batalkan_verifikasi: verifikasi harian batal bila baris transaksi berubah
    if (JSON.stringify(lama) !== JSON.stringify(baru)) await k.c.query("UPDATE rekonsiliasi_internal__verifikasi_transaksi SET batal_at = UTC_TIMESTAMP(6) WHERE transaksi_id = ? AND batal_at IS NULL", [lama.id]);
    // promo_internal.status_transaksi: void/hapus melepas kuota promo
    if (lama.status !== baru.status) {
      const r = (await q(k, "SELECT * FROM promo_internal__pesanan WHERE transaksi_id = ?", [baru.id]))[0];
      if (!r) return;
      await k.c.query("SELECT id FROM promo_internal__promo WHERE id = ? FOR UPDATE", [r.promo_id]);
      if (baru.status === "void" || baru.status === "dihapus") await k.c.query("UPDATE promo_internal__pesanan SET status = 'lepas' WHERE id = ? AND status = 'pakai'", [r.id]);
      else if (baru.status === "lunas" && (lama.status === "void" || lama.status === "dihapus")) throw new Error("Pemulihan transaksi berpromo (cek_kuota) belum diport ke MySQL");
    }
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
  // public.isi_nama_draft + default dibuat_oleh = auth.uid()
  pesanan_draft: async (k, baru) => {
    if (baru.dibuat_oleh === undefined) baru.dibuat_oleh = k.uid;
    baru.nama_pembuat = k.uid ? ((await q(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))[0]?.nama ?? null) : null;
  },
};

export async function sisip(k: Konteks, tabel: string, baris: Baris, opsi: { tanpaId?: boolean } = {}): Promise<Baris> {
  const b = { ...baris };
  if (!opsi.tanpaId && b.id === undefined) b.id = randomUUID();
  await SEBELUM_SISIP[tabel]?.(k, b);
  const c = kolom(b);
  await k.c.query(`INSERT INTO \`${tabel}\` (${c.map((x) => `\`${x}\``).join(", ")}) VALUES (${c.map(() => "?").join(", ")})`, c.map((x) => nilai(b[x])));
  const pk = b.id !== undefined ? ["id"] : c;
  const [simpan] = await q(k, `SELECT * FROM \`${tabel}\` WHERE ${pk.map((x) => `\`${x}\` <=> ?`).join(" AND ")} LIMIT 1`, pk.map((x) => nilai(b[x])));
  await log(k, tabel, "ins", null, simpan);
  return simpan;
}

/**
 * UPDATE baris yang cocok `where` (SQL dengan placeholder `?`). `set` boleh objek nilai atau fungsi (lama → perubahan).
 * Kembalikan baris sesudah ubah (urutan kunci). Trigger log dijalankan per baris seperti PostgreSQL.
 */
export async function ubah(k: Konteks, tabel: string, where: string, params: unknown[], set: Baris | ((lama: Baris) => Baris), kunciPk = "id"): Promise<Baris[]> {
  const lamaRows = await q(k, `SELECT * FROM \`${tabel}\` WHERE ${where} ORDER BY \`${kunciPk}\` FOR UPDATE`, params);
  const hasil: Baris[] = [];
  for (const lama of lamaRows) {
    const perubahan = typeof set === "function" ? set(lama) : set;
    const baru = { ...lama, ...perubahan };
    await SEBELUM_UBAH[tabel]?.(k, lama, baru);
    const c = Object.keys(baru).filter((x) => baru[x] !== lama[x] || x in perubahan);
    if (c.length) await k.c.query(`UPDATE \`${tabel}\` SET ${c.map((x) => `\`${x}\` = ?`).join(", ")} WHERE \`${kunciPk}\` = ?`, [...c.map((x) => nilai(baru[x])), lama[kunciPk]]);
    const [simpan] = await q(k, `SELECT * FROM \`${tabel}\` WHERE \`${kunciPk}\` = ?`, [lama[kunciPk]]);
    await log(k, tabel, "upd", lama, simpan);
    await SESUDAH_UBAH[tabel]?.(k, lama, simpan);
    hasil.push(simpan);
  }
  return hasil;
}

/** DELETE baris yang cocok `where`; kembalikan baris yang terhapus. */
export async function hapus(k: Konteks, tabel: string, where: string, params: unknown[], kunciPk = "id"): Promise<Baris[]> {
  const rows = await q(k, `SELECT * FROM \`${tabel}\` WHERE ${where} ORDER BY \`${kunciPk}\` FOR UPDATE`, params);
  for (const r of rows) {
    await k.c.query(`DELETE FROM \`${tabel}\` WHERE \`${kunciPk}\` = ?`, [r[kunciPk]]);
    await log(k, tabel, "del", r, null);
  }
  return rows;
}
