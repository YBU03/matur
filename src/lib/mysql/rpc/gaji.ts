// M2 batch J: simpan_draft_gaji — slip draft per staf + cicilan kasbon otomatis (idempoten per penggajian/staf).
import { randomUUID } from "node:crypto";
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { kunci, urutNama } from "./umum";
import { boolPg, elemen, gabungJsonb, intPg, jenisJsonb, numericPg, teks, uuidPg } from "./cast-pg";

type Json = Record<string, unknown>;

/** simpan_draft_gaji(p_id, p_rows) */
export async function simpanDraftGaji(k: Konteks, a: { p_id: string; p_rows: unknown }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd"]))) throw new GalatRpc("Hanya HRD/Owner");
  const g = await satu(k, "SELECT * FROM penggajian WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!g || g.status !== "draft") throw new GalatRpc("Penggajian tidak ditemukan atau sudah final");
  if (jenisJsonb(a.p_rows ?? null) !== "array" || (a.p_rows as unknown[]).length === 0) throw new GalatRpc("Slip kosong");
  const rows = a.p_rows as Json[];
  const kunciStaf = (x: Json) => (x != null && typeof x === "object" && !Array.isArray(x) ? teks(x.pengguna_id) : null);
  const hitung = new Map<string | null, number>();
  for (const x of rows) hitung.set(kunciStaf(x), (hitung.get(kunciStaf(x)) ?? 0) + 1);
  if ([...hitung.values()].some((n) => n > 1)) throw new GalatRpc("Staf berulang");
  const periode = String(g.periode);
  const akhir = (() => { const d = new Date(`${periode}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); })();
  const urut = [...rows].sort((x, y) => { const p = kunciStaf(x), r = kunciStaf(y); return p == null ? (r == null ? 0 : 1) : r == null ? -1 : urutNama(p, r); });
  for (const x of urut) {
    const uid = uuidPg(kunciStaf(x));
    await kunci(k, `gaji:${uid}`);
    if (await satu(k, "SELECT 1 FROM slip_gaji s JOIN penggajian p ON p.id = s.penggajian_id WHERE s.pengguna_id = ? AND p.periode = ? AND p.mode = ? AND p.id <> ?", [uid, g.periode, g.mode, a.p_id]))
      throw new GalatRpc("Staf sudah memiliki slip bulan ini di outlet lain");
    if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id <=> ?", [uid, g.outlet_id]))) throw new GalatRpc("Staf tidak terdaftar di outlet");
    const pp = x.pendapatan ?? [], pq = x.potongan ?? [];
    const semua = elemen(gabungJsonb(pp, pq)) as Json[];
    const f = (z: Json, kk: string) => (z != null && typeof z === "object" && !Array.isArray(z) ? z[kk] : undefined);
    if (semua.some((z) => boolPg(f(z, "kasbon")) ?? false)) throw new GalatRpc("Cicilan kasbon dihitung otomatis");
    if (jenisJsonb(pp) !== "array" || jenisJsonb(pq) !== "array") throw new GalatRpc("Baris gaji tidak valid");
    for (const z of semua) {
      const j = numericPg(f(z, "jumlah"));
      if ((j ?? -1) < 0 || (j != null && j !== Math.trunc(j)) || (teks(f(z, "nama")) ?? "").length === 0) throw new GalatRpc("Nominal/nama komponen tidak valid");
    }
    const jumlahArr = (arr: Json[]) => arr.reduce((s, z) => s + Number(teks(f(z, "jumlah")) ?? 0), 0);
    let budget = Math.max(0, jumlahArr(pp as Json[]) - jumlahArr(pq as Json[]));
    const nilai = {
      nama: teks(x.nama), jabatan: teks(x.jabatan), hadir: intPg(x.hadir) ?? 0, telat: intPg(x.telat) ?? 0, menit_telat: intPg(x.menit_telat) ?? 0,
      tidak_absen: intPg(x.tidak_absen) ?? 0, izin: intPg(x.izin) ?? 0, menit_kerja: intPg(x.menit_kerja) ?? 0,
      pendapatan: JSON.stringify(pp), potongan: JSON.stringify(pq), total: budget, rekening: teks(x.rekening), hitungan_jam: JSON.stringify(x.hitungan_jam ?? {}),
    };
    const ada = await satu(k, "SELECT id FROM slip_gaji WHERE penggajian_id = ? AND pengguna_id = ? FOR UPDATE", [a.p_id, uid]);
    let sid: string;
    if (ada) {
      sid = ada.id as string;
      await k.c.query(`UPDATE slip_gaji SET ${Object.keys(nilai).map((c) => `\`${c}\` = ?`).join(", ")}, jam_disetujui = FALSE, jam_disetujui_oleh = NULL, jam_disetujui_at = NULL WHERE id = ?`, [...Object.values(nilai), sid]);
    } else {
      sid = randomUUID();
      await k.c.query(`INSERT INTO slip_gaji (id, penggajian_id, pengguna_id, ${Object.keys(nilai).join(", ")}, jam_disetujui) VALUES (?, ?, ?, ${Object.keys(nilai).map(() => "?").join(", ")}, FALSE)`, [sid, a.p_id, uid, ...Object.values(nilai)]);
    }
    await k.c.query("DELETE FROM kasbon_potongan WHERE slip_id = ?", [sid]);
    const deduksi: Json[] = [];
    for (const kb of await q(k, "SELECT * FROM kasbon_staf WHERE pengguna_id = ? AND tanggal < ? ORDER BY tanggal, id FOR UPDATE", [uid, akhir])) {
      const terpotong = Number((await satu(k, "SELECT COALESCE(SUM(jumlah), 0) n FROM kasbon_potongan WHERE kasbon_id = ?", [kb.id]))!.n);
      const sisa = Number(kb.jumlah) - terpotong;
      const cicil = Math.min(Math.max(sisa, 0), Number(kb.cicilan), budget);
      if (cicil > 0) {
        await k.c.query("INSERT INTO kasbon_potongan (kasbon_id, slip_id, jumlah) VALUES (?, ?, ?)", [kb.id, sid, cicil]);
        deduksi.push({ nama: `Cicilan kasbon ${String(kb.tanggal)}`, jumlah: cicil, kasbon: true });
        budget -= cicil;
      }
    }
    await k.c.query("UPDATE slip_gaji SET potongan = ?, total = ? WHERE id = ?", [JSON.stringify(gabungJsonb(pq, deduksi)), budget, sid]);
  }
  // Slip draft staf yang tidak lagi dikirim (misal keluar outlet) dihapus; penggajian final tidak tersentuh.
  const ids = new Set(rows.map((x) => kunciStaf(x)));
  for (const s of await q(k, "SELECT id, pengguna_id FROM slip_gaji WHERE penggajian_id = ?", [a.p_id]))
    if (!ids.has(String(s.pengguna_id))) await k.c.query("DELETE FROM slip_gaji WHERE id = ?", [s.id]);
  return null;
}
