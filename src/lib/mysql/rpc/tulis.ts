// Lapisan tulis: INSERT/UPDATE/DELETE + trigger baris yang di PostgreSQL berjalan otomatis.
// - catat_log / catat_log_sdm (daftar tabel & operasi: database/mysql/akses/trigger-log.json, diekspor dari produksi)
// - trigger BEFORE yang mengubah baris (mis. versi_profil_outlet) didaftarkan di SEBELUM_UBAH.
// Sinyal realtime (siar_perubahan, sinyal_dashboard, sinyal_antrean) BUKAN di sini: dikirim aplikasi setelah COMMIT (M5).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { q, type Konteks } from "./dasar";
import { catatLog, keJsonPg } from "./umum";

type Baris = Record<string, unknown>;
type Pemicu = { fn: string; ins: boolean; del: boolean; upd: boolean };
let LOG: Record<string, Pemicu> | null = null;
const pemicu = (t: string) => {
  LOG ??= JSON.parse(readFileSync(path.join(process.cwd(), "database/mysql/akses/trigger-log.json"), "utf8"));
  return LOG![t];
};

/** Trigger BEFORE UPDATE yang mengubah kolom baris baru. */
const SEBELUM_UBAH: Record<string, (lama: Baris, baru: Baris) => void> = {
  outlet: (lama, baru) => { // gudang_internal.versi_profil_outlet
    if (lama.nama !== baru.nama || lama.alamat !== baru.alamat || lama.telepon !== baru.telepon) baru.profil_versi = Number(lama.profil_versi) + 1;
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
export async function sisip(k: Konteks, tabel: string, baris: Baris, opsi: { tanpaId?: boolean } = {}): Promise<Baris> {
  const b = { ...baris };
  if (!opsi.tanpaId && b.id === undefined) b.id = randomUUID();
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
    SEBELUM_UBAH[tabel]?.(lama, baru);
    const c = Object.keys(baru).filter((x) => baru[x] !== lama[x] || x in perubahan);
    if (c.length) await k.c.query(`UPDATE \`${tabel}\` SET ${c.map((x) => `\`${x}\` = ?`).join(", ")} WHERE \`${kunciPk}\` = ?`, [...c.map((x) => nilai(baru[x])), lama[kunciPk]]);
    const [simpan] = await q(k, `SELECT * FROM \`${tabel}\` WHERE \`${kunciPk}\` = ?`, [lama[kunciPk]]);
    await log(k, tabel, "upd", lama, simpan);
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
